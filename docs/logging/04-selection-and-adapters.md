# 04 · 技术选型与适配器体系设计

> **关联文档**：[设计包总览](README.md) · [总体架构](01-architecture-and-skill-design.md) · [Grafana + Loki + Alloy 参考架构](05-reference-stack-gla.md) · [ADR-0008](../adr/0008-logging-layered-contracts-and-gla-reference-stack.md)

---

## 1. L4 · 采集模式与采集器选型决策矩阵

### 1.1 不同运行环境的推荐采集模式

| 部署形态 | 推荐采集模式 | 关键约束与注意事项 |
| --- | --- | --- |
| **本地开发** | `stdout` 美化终端 / 本地文件 | 无需部署采集器；确保开发美化不绕过脱敏管线 |
| **单机 Docker / Compose（可信主机）** | `stdout/stderr` → Docker `json-file`（配轮转）→ **Docker Socket Proxy + 采集器** | 仅可信主机；严禁直接将未受限 `docker.sock` 暴露给非受信组件；多租户不可信主机禁用 socket 方案 |
| **单机 Docker（高隔离/禁 Docker API）** | 应用写入受限目录文件（配合轮转）或本地 OTLP 接收端 | 避免读取同机其他容器元数据；注意容器内落盘磁盘上限 |
| **Kubernetes 集群** | 应用写 `stdout/stderr` → Kubelet 轮转 `/var/log/pods` → **Node DaemonSet 采集器** | 遵循 Kubernetes 官方推荐架构；仅遗留无法改写 stdout 的应用使用 Sidecar（K8s 1.29+ 原生 Sidecar） |
| **Linux 虚机 / 裸金属** | `systemd/journald` 或受控目录文件 + `logrotate` → 本机轻量采集器 | 必须启用采集位置持久化（checkpoint/positions）与只读用户组权限（如 `systemd-journal`） |
| **Serverless / FaaS / 托管 PaaS** | 平台原生 `stdout` 采集或异步 OTLP 扩展 | 避免在函数热路径同步推日志增加冷启动与尾延迟 |

### 1.2 主流日志采集器对比与选型矩阵

> **硬约束**：**Grafana Promtail 已于 2026-03-02 正式 EOL**，本 Skill 严禁向新项目推荐 Promtail；遇到存量 Promtail 时主动提供 `alloy convert --source-format=promtail` 迁移评估路径。

| 采集器 | 实现语言 | 典型常驻内存 | 背压与缓冲能力 | 核心优势 | 局限与适用建议 |
| --- | --- | --- | --- | --- | --- |
| **Grafana Alloy** | Go | 中（40–70 MB 空闲，重负载 150–300 MB） | 队列重试 + WAL/状态路径；需配置资源上限防 OOM | Grafana 生态官方继任者，原生支持 Docker/K8s/journald、Loki Structured Metadata、OTLP 与多信号 | **Loki 体系默认首选**；极低内存边缘节点慎用 |
| **Fluent Bit** | C | 极低（5–15 MB 空闲，重负载 20–50 MB） | 成熟内存 + 磁盘 Chunk 缓冲，背压极稳 | CNCF 毕业、极省内存、K8s DaemonSet 黄金标准、插件覆盖广 | 复杂结构化变换表达力弱于 Vector/Alloy |
| **Vector** | Rust | 低（20–40 MB 空闲，重负载 50–150 MB） | 端到端确认 + 原生磁盘缓冲，背压最可预测 | 极高吞吐、类型安全 VRL 转换语言、多目标路由强 | 配置学习曲线略高；与 Grafana 生态整合不如 Alloy 原生 |
| **OpenTelemetry Collector** | Go | 中偏高（35–60 MB 空闲，重负载 100–350 MB） | `memory_limiter` + `queued_retry` + `file_storage` 持久队列 | CNCF 厂商中立标准，OTLP 统一网关首选 | 默认队列在内存，生产必须显式配 `memory_limiter` 与持久化扩展 |
| **Elastic Agent / Filebeat** | Go | 中（Filebeat 较轻，Elastic Agent 较重） | 磁盘 spool / 注册表 checkpoint | 已有 Elastic Stack 体系无缝集成、内置模块丰富 | 强绑定 Elastic 生态，非 Elastic 项目不建议新引入 |

---

## 2. L5 · 日志存储与检索选型决策矩阵

### 2.1 存储方案多维对比

| 维度 | 本地文件 / Docker + `jq` | Grafana Loki（单机/对象存储） | Elasticsearch / OpenSearch | ClickHouse | 云托管日志（SLS / CLS / CloudWatch / Cloud Logging） |
| --- | --- | --- | --- | --- | --- |
| **适用日增日志量** | < 500 MB/天 | 500 MB – 数 TB/天 | 1 GB – 数十 TB/天 | 10 GB – 数百 TB/天 | 全区间（按量付费） |
| **索引机制** | 无索引（流式扫描） | 仅索引低基数标签 + 可选 Structured Metadata + 对象存储块压缩 | 全文倒排索引 + Doc Values | 列式存储 + 跳数索引/Bloom Filter | 厂商托管（倒排或混合索引） |
| **全文任意词搜索** | 慢（`grep`/`jq`） | 中（先靠标签缩范围再行过滤） | **极强** | 强（需建合适索引与分区） | 强 |
| **结构化聚合/分析** | 弱 | 中（LogQL 指标查询适合排查与中等聚合） | 强（但聚合吃内存） | **极强**（高压缩 + 秒级 SQL 聚合） | 强 |
| **最小内存门槛** | ~0 MB | **~1–1.5 GB（含 Alloy+Grafana）**，2C4G 单机可稳跑 | **≥ 4–8 GB 起步**（JVM 堆 + 文件系统缓存） | **≥ 4–8 GB 起步** | 0（服务端免运维） |
| **存储压缩比** | 低（gzip 轮转） | **极高**（对象存储低成本） | 低–中（索引膨胀明显，常 1.5–3x） | **极高**（列式压缩常 5–10x） | 按量计费（高频检索/长留存成本上升） |
| **部署与运维复杂度** | 极低 | **低（单进程）→ 中（微服务/S3）** | 高（分片/ILM/堆调优/升级复杂） | 中偏高（表引擎/分区/TTL 建模） | 极低 |
| **多租户与高可用** | 无 | 支持（`auth_enabled: true` + 对象存储 + 分布式模式） | 原生成熟 | 支持（集群 + RBAC） | 原生高可用与 IAM 集成 |

### 2.2 场景化选型决策树

```mermaid
flowchart TD
    Q1{"是否已有稳定的集中日志平台<br/>（ES / OpenSearch / Loki / 云日志）？"}
    Q1 -- "是" --> KEEP["尊重现状：优先复用现有平台，仅补齐应用规范、字段、脱敏与治理（绝不强迁）"]
    Q1 -- "否" --> Q2{"日增日志 < 500 MB 且单机单体/脚本<br/>无需跨发布长留存？"}
    Q2 -- "是" --> LOCAL["采用 M2：NDJSON + Docker/文件轮转 + jq 排查<br/>（零平台运维成本）"]
    Q2 -- "否" --> Q3{"是否无专职运维且预算允许按量云托管？"}
    Q3 -- "是" --> CLOUD["选用对应云厂商托管日志服务<br/>（配预算告警与采样防账单飙升）"]
    Q3 -- "否" --> Q4{"是否重度依赖复杂全文检索 / SIEM 文本分析？"}
    Q4 -- "是" --> ES{"内存 >= 8 GB 且可承担 JVM 集群运维？"}
    ES -- "是" --> USE_ES["OpenSearch / Elasticsearch + Fluent Bit / Vector"]
    ES -- "否" --> USE_GLA["Grafana + Loki + Alloy（标签+JSON 过滤折中，显著省资源）"]
    Q4 -- "否" --> Q5{"是否日增 > 100 GB 且以超大规模 SQL 统计分析为主？"}
    Q5 -- "是" --> CH["ClickHouse + Vector / OTel Collector + Grafana"]
    Q5 -- "否" --> USE_GLA
```

> **典型受限主机决策（如 2 核 4 GB 单机）**：明确排除自建 Elasticsearch/OpenSearch；若宿主机已跑业务应用且余量 < 1.2 GB 内存，优先采用 **M2 本地轮转 + `jq`** 或**外置独立日志服务器 / 云托管**；若稳定可用内存 >= 1.5 GB（含构建峰值余量），推荐部署 **单进程 Grafana + Loki + Alloy + Socket Proxy**（总上限约 1.28 GB，留足余量）。

---

## 3. 四维适配器契约与扩展机制

为保证新增语言、采集器、存储或平台时不修改核心规范，本 Skill 采用与 `frontend-init` 一致的 **声明式注册表（`adapters/registry.json`）+ 标准化适配器文档/模板契约**。

### 3.1 `adapters/registry.json` 结构契约

```json
{
  "schemaVersion": "1.0.0",
  "dimensions": {
    "languages": [
      {
        "id": "nodejs-typescript",
        "displayName": "Node.js / TypeScript",
        "libraries": ["pino", "winston"],
        "defaultLibrary": "pino",
        "contextMechanism": "node:async_hooks AsyncLocalStorage",
        "status": "verified-contract",
        "priority": "P0",
        "doc": "adapters/languages/nodejs-typescript.md"
      },
      {
        "id": "python",
        "displayName": "Python",
        "libraries": ["structlog", "logging", "loguru"],
        "defaultLibrary": "structlog",
        "contextMechanism": "contextvars",
        "status": "planned",
        "priority": "P1"
      }
    ],
    "collectors": [
      {
        "id": "grafana-alloy",
        "displayName": "Grafana Alloy",
        "status": "verified-contract",
        "priority": "P0",
        "replaces": ["promtail"],
        "doc": "adapters/collectors/grafana-alloy.md"
      }
    ],
    "storage": [
      {
        "id": "local-docker-jq",
        "status": "verified-contract",
        "priority": "P0",
        "doc": "adapters/storage/local-and-loki.md"
      },
      {
        "id": "grafana-loki",
        "status": "verified-contract",
        "priority": "P0",
        "doc": "adapters/storage/local-and-loki.md"
      }
    ],
    "platforms": [
      {
        "id": "docker-compose",
        "status": "verified-contract",
        "priority": "P0",
        "optionalIngress": ["nginx", "caddy", "baota"],
        "doc": "adapters/platforms/docker-compose-and-proxy.md"
      }
    ]
  }
}
```

### 3.2 适配器必含契约条款（新增任何适配器必须满足）

| 适配器维度 | 必须实现的契约章节 | 验收底线 |
| --- | --- | --- |
| **语言适配器** (`languages/*.md`) | 1. 探测信号（依赖清单/特征）<br/>2. 统一 Logger 封装与开发/生产切换<br/>3. 请求/异步上下文传播与清理<br/>4. 白名单 + 深度递归 + 自由文本脱敏与安全异常摘要<br/>5. HTTP 单次访问去重与优雅刷新<br/>6. 存量主流库兼容策略（不强制换库）<br/>7. OTel Logs Bridge 对接点 | 示例零硬编码业务字段；通过 `validate-log-sample.mjs` 契约校验 |
| **采集器适配器** (`collectors/*.md`) | 1. 适用场景与资源基线<br/>2. 目标发现与精确范围过滤<br/>3. 多行合并、JSON 校验与低基数标签保留<br/>4. 背压、缓冲、重试与 checkpoint 持久化<br/>5. 最小权限与 TLS 传输配置<br/>6. 常见断流排障检查点 | 零全量原始日志打印至采集器自身日志；明示信任边界 |
| **存储适配器** (`storage/*.md`) | 1. 索引/标签/Schema 设计规范<br/>2. 高基数防护红线<br/>3. 过期清理与容量估算公式<br/>4. 对应查询语言（jq/LogQL/KQL/SQL）标准查询与防误计口径<br/>5. 备份恢复与迁移要点 | 明确区分精确字段匹配与子串过滤；包含解析错误过滤 |
| **平台适配器** (`platforms/*.md`) | 1. 独立部署拓扑与隔离边界<br/>2. 日志轮转与资源限制基线<br/>3. 网络隔离、认证与 HTTPS 入口适配<br/>4. 演练隔离与无损回滚命令 | 严禁默认开放存储管理口；严禁生产使用删卷命令 |

---

## 4. 适配器优先级与首版范围控制

严格遵循 **YAGNI 与零空目录原则**：MVP（v0.1–v0.2）聚焦已验证的 P0 闭环，P1/P2 在 `registry.json` 中诚实标注 `"status": "planned"`，按后续版本迭代交付：

| 优先级 | 目标版本 | 语言适配器 | 采集器适配器 | 存储适配器 | 平台适配器 |
| --- | --- | --- | --- | --- | --- |
| **P0（首版闭环）** | v0.1–v0.2 | **Node.js / TypeScript**（Pino 首选 + Winston 兼容） | **Grafana Alloy**（含 Promtail 迁移指引） | **Local Docker/jq** + **Grafana Loki 3.x** | **Docker Compose**（单机/多项目）+ Nginx/Caddy/宝塔（可选）反代 |
| **P1（多语言与 K8s）** | v0.3 | **Python**（structlog/logging）、**Go**（slog/zap/zerolog）、**Java/Spring**（SLF4J/Logback/Log4j2） | **Fluent Bit**、**OTel Collector** | — | **Kubernetes**（DaemonSet/kubelet/多主机汇聚） |
| **P2（全生态覆盖）** | v0.4–v0.5 | **.NET**（Serilog/MEL）、**PHP**（Monolog）、**Rust**（tracing）、**浏览器前端**（受控异常/事件上报） | **Vector**、**Elastic Agent / Filebeat** | **Elasticsearch / OpenSearch**、**ClickHouse**、**云托管通用契约** | **Linux systemd / journald**、高可用对象存储集群 |

> **遇到 `planned` 适配器时的标准降级策略**：当用户的项目属于尚未交付专项适配器的语言或存储（例如 Rust + ClickHouse），Skill 必须先明确告知当前为通用规范指导模式，严格应用核心标准（L1–L7）与对应官方惯用法给出准确建议，绝不编造未经核实的私有模板或强迫迁移到 Node.js / Loki。
