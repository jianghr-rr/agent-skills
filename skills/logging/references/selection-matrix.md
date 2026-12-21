# 日志采集、存储、平台选型与治理矩阵（L4–L6）

本参考文档提供技术栈无关的采集模式、采集器、存储引擎、受限资源部署、高基数治理、容量估算与查询统计口径决策依据。**首要原则：已有稳定集中日志平台时优先复用，绝不为统一规范强迫迁移。**

---

## 1. L4 · 采集模式与主流采集器选型

### 1.1 按运行环境选择采集模式

| 部署形态 | 首选采集模式 | 关键注意事项 |
| --- | --- | --- |
| 本地开发 | `stdout` 美化终端 / 本地文件 | 无需部署采集器；复用同一脱敏管线 |
| 单机 Docker（可信主机） | `stdout/stderr` → Docker `json-file`（必配 `max-size`/`max-file`）→ **Socket Proxy + 采集器** | `json-file` 默认无轮转；多租户不可信主机禁用 socket |
| 单机 Docker（高隔离） | 受限卷文件日志（配轮转）或本地 OTLP 接收端 | 避免读取同机其他容器元数据 |
| Kubernetes 集群 | `stdout/stderr` → Kubelet 轮转 `/var/log/pods` → **Node DaemonSet 采集器** | 仅无法改写 stdout 的遗留文件日志使用 Sidecar（K8s 1.29+ 原生 Sidecar） |
| Linux 虚机 / 裸金属 | `systemd/journald` 或受控目录文件 + `logrotate` → 本机采集器 | 必须启用读取位置 checkpoint 持久化与最小只读用户组 |
| Serverless / 托管 PaaS | 平台原生 `stdout` 采集或异步 OTLP 扩展 | 避免函数热路径同步推日志增加冷启动与尾延迟 |

### 1.2 五大采集器选型对比

> **硬约束**：**Grafana Promtail 已于 2026-03-02 正式结束生命周期（EOL）**，严禁向新项目默认推荐 Promtail。遇到存量 Promtail 时提示迁移风险，并提供 `alloy convert --source-format=promtail` 作为转换起点（生成结果须人工复核容器标签与过滤规则）。

| 采集器 | 语言 | 典型空闲 / 重载内存 | 背压与缓冲 | 核心优势与适用推荐 |
| --- | --- | --- | --- | --- |
| **Grafana Alloy** | Go | 40–70 MB / 150–300 MB | 队列重试 + 持久 `--storage.path`；需设内存上限 | **Loki 生态默认首选**，原生支持 Docker/K8s/journald、Structured Metadata 与 OTLP；使用 `sys.env()` 与 `keepequal` 精确匹配 |
| **Fluent Bit** | C | 5–15 MB / 20–50 MB | 极稳的内存 + 磁盘 Chunk 缓冲 | **K8s DaemonSet 与极低内存边缘节点首选**，CNCF 毕业，开销极小 |
| **Vector** | Rust | 20–40 MB / 50–150 MB | 端到端确认 + 原生磁盘缓冲（最可预测） | 超高吞吐、复杂 VRL 结构化清洗与多目标路由首选 |
| **OpenTelemetry Collector** | Go | 35–60 MB / 100–350 MB | 必须显式配 `memory_limiter` + `file_storage` 持久队列 | **厂商中立 OTLP 统一网关首选**，适合已有全套 OTel 体系的组织 |
| **Elastic Agent / Filebeat** | Go | 中（Filebeat 较轻） | 磁盘 spool + 注册表 checkpoint | 已有 Elastic Stack 时沿用，非 Elastic 项目不建议新引入 |

---

## 2. L5 · 存储与检索选型矩阵

| 维度 | 本地文件 / Docker + `jq` | Grafana Loki 3.x（TSDB v13） | Elasticsearch / OpenSearch | ClickHouse | 云厂商托管日志（SLS / CLS / CloudWatch / Cloud Logging） |
| --- | --- | --- | --- | --- | --- |
| **适用日增日志量** | < 500 MB/天 | 500 MB – 数 TB/天 | 1 GB – 数十 TB/天 | 10 GB – 数百 TB/天 | 全区间（按量计费） |
| **全文任意词搜索** | 慢（流式扫描） | 中（先按标签缩窗再过滤） | **极强**（倒排索引） | 强（需建跳数/Bloom 索引） | 强 |
| **结构化聚合分析** | 弱 | 中（排查与轻量聚合） | 强（吃内存） | **极强**（列式高压缩 + SQL） | 强 |
| **最小内存门槛** | ~0 MB | **~1–1.5 GB（含 Alloy+Grafana）**，2C4G 可稳跑 | **≥ 4–8 GB 起步** | **≥ 4–8 GB 起步** | 0（免运维） |
| **存储成本与运维** | 极低 / 极简 | **极低（高压缩/对象存储）** / 低–中 | 高（索引膨胀 1.5–3x）/ 高 | 低（高压缩）/ 中偏高 | 按量付费（需预算告警）/ 极简 |
| **多租户与高可用** | 无 | 支持（`auth_enabled: true` + 对象存储 + 分布式） | 原生成熟 | 支持（集群 + RBAC） | 原生高可用与 IAM |

### 场景化决策规则

1. **已有稳定集中平台**（如已用 Elasticsearch / OpenSearch / 云日志）→ **直接复用**，只补应用规范、字段、脱敏、ILM 保留与查询看板，不强推换 Loki。
2. **小型脚本 / 单机单体 / 早期 MVP**（日增 < 500 MB 且无需跨发布长留存）→ 停在 **M2（NDJSON + Docker/文件轮转 + `jq`）**。
3. **2 核 4 GB 单机受限主机**：
   - 严禁自建 Elasticsearch / OpenSearch；
   - 若业务与构建峰值后剩余可用内存 `< 1.2 GB`：维持 M2 本地轮转或改用独立日志机/云托管；
   - 若可用内存 `>= 1.5 GB`：推荐独立部署 **单进程 Grafana + Loki 3.x + Alloy + Socket Proxy**（参考起步内存上限：Socket Proxy `64m` + Alloy `256m` + Loki `512m` + Grafana `448m` 含 Swap `512m` ≈ `1.28 GB` 上限，稳态约 300–500 MB）。
4. **重度全文搜索 / SIEM** 且具备 `>= 8 GB` 内存与运维能力 → **OpenSearch / Elasticsearch**。
5. **超大规模（> 100 GB/天）SQL 统计分析** → **ClickHouse** + Vector / OTel Collector。
6. **无专职运维且预算允许** → 选用对应**云托管日志服务**（配置预算告警与采样防账单失控）。

---

## 3. 索引、高基数治理与磁盘容量预算

### 3.1 低基数标签铁律（尤其针对 Loki 3.x）

- **流标签（Indexed Labels）仅放有限静态维度**：如 `service_name`、`environment`（多集群再加 `cluster`/`namespace`），活跃流数量须保持可预测常量级。
- **严禁建为流标签的高基数字段**：`traceId`、`requestId`、`spanId`、`userId`、容器 ID、客户端 IP、URL 路径、`release`（频繁发布）。
- **Loki 3.x TSDB Schema v13 与 Structured Metadata**：
  - 轻量纯 JSON 模式：`allow_structured_metadata: false`，高基数字段放 JSON 正文，先用文本预过滤再 `| json` 解析；
  - OTLP / 高级检索模式：`allow_structured_metadata: true`（强制要求 `store: tsdb` + `schema: v13`），将 `trace_id`/`span_id`/`service_instance_id`/`release` 放入不建倒排索引的 Structured Metadata。
- **Elasticsearch / OpenSearch 高基数与映射治理**：显式定义 Index Template、限制动态字段膨胀（`index.mapping.total_fields.limit`）、同类字段类型恒定、用 ILM/ISM 按大小与天数滚动切分与自动删除。

### 3.2 磁盘容量估算与保留清理原则

- **单机容量预算公式**：
  `预留可用磁盘 >= 日均日志增量 × 保留天数 × 冗余系数(1.5–2.0) + WAL/压缩临时空间 + 容器本地轮转上限(如 100MB/容器) + 业务镜像构建峰值空间`。
- **先实测、再校准**：上线后记录 24–72 小时实际卷增量再确定最终保留天数（如单机起步 7 天 `168h`）。
- **保留期非硬上限**：Loki Compactor 异步过期清理强依赖 `index.period: 24h`、`compactor.retention_enabled: true`、`delete_request_store` 与 `limits_config.retention_period`，实际磁盘回收需等待 `retention_period + retention_delete_delay + compaction_interval`，**在到期观察前不得宣称清理已验收通过**。

---

## 4. L6 · 查询口径、告警降噪与 Logs vs Metrics 边界

### 4.1 防误计核心统计口径

- **精确匹配 vs 子串预过滤**：先限定短时间窗与流标签，用子串过滤缩小扫描量，再经结构化解析精确比对字段并过滤解析错误（如 LogQL `| json | __error__=""`；`jq` 使用 `fromjson? | objects` 容忍第三方非 JSON 行；使用 `docker logs` 时**不要加 `-t`**，避免前置时间戳破坏 JSON 解析）。
- **请求量与 5xx 仅统计访问事件**：仅计 `event="http_request"`（加 `http_request_failed` 异常项），排除 `/health` 与 `/assets/*`；严禁按 `level >= error` 总行数充当错误请求数。
- **延迟分位数**：对访问事件过滤探活与解析错误后计算 P50/P95/P99（如 `unwrap durationMs | __error__=""`）。
- **无样本 ≠ 零错误**：聚合结果为空（No data）时须先确认采集流是否中断。

### 4.2 Logs vs Metrics 分界与告警降噪

| 适合用日志（Logs） | 应交由专用指标系统（Metrics / Prometheus） |
| --- | --- |
| 按 `traceId` / `release` / `code` 精准排障与错误聚因 | 高频精确计费、30–365 天 SLO/SLA 长期统计 |
| 中小流量（< 200 RPS）轻量错误数、慢请求清单、发布后 15 分钟对比 | 高吞吐（> 500–1,000 RPS）全局 QPS 与高精度直方图 P99 |
| 稀有致命告警（`fatal`、死信、审计写失败、安全拦截突增） | 主机 CPU/内存/磁盘/网络 IO 与 Runtime 指标 |

**告警降噪**：只对可行动的持续性故障告警（如 5xx 持续 3–5 分钟超阈、`fatal`、采集断流、磁盘 > 80%），必须配置持续评估窗（`for`）、分组聚合与断流抑制，避免单次瞬时 4xx 制造告警疲劳。
