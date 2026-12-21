# 01 · 总体架构与 Skill 设计

> **关联文档**：[设计包总览](README.md) · [日志工程核心标准](02-logging-standards.md) · [成熟度与工作模式](03-maturity-and-workflows.md) · [ADR-0007](../adr/0007-logging-single-skill-and-progressive-architecture.md)

---

## 1. Skill 定位、命名与核心职责

### 1.1 推荐名称：`logging`

| 候选名称 | 优点 | 缺点 | 评估结论 |
| --- | --- | --- | --- |
| **`logging`** | 简洁直观；与本仓 `docs/new-skill-playbook.md` 既有规划命名（`logging` / `database` / `deployment` / `observability`）一致；斜杠命令与自然语言记忆成本最低 | 与 `login`（认证登录）拼写接近，需通过 `description` 负例边界隔离 | **推荐采纳** |
| `logging-engineering` | 语义更显式，避免 `login` 歧义 | 长度偏长，与同级规划 Skill 命名风格不统一 | 备选 |
| `structured-logging` | 聚焦应用侧结构化 | 无法涵盖采集、存储、查询、告警与平台运维（L4–L7） | 否决 |
| `docker-log-stack` | 贴合早期单机原型 | 强绑定 Docker 与特定技术栈，违背通用性原则 | 否决（由 `logging` 取代） |

- **显示名称**（`agents/openai.yaml`）：`Logging Engineering`
- **建议 `metadata` 声明**：
  ```yaml
  metadata:
    version: "0.1.0"
    kind: guidance
    category: logging-engineering
    status: active
  ```

### 1.2 核心职责与严格范围边界

`logging` 面向研发与运维全生命周期，综合承担**日志架构师、应用开发工程师与日志平台运维工程师**三类视角，独立完成：调研盘点、质量审计、规范设计、技术选型、新项目初始化、存量增量改造、平台配置与部署、查询与故障排查、仪表盘与告警设计、以及安全/容量/日常运维。

| 属于本 Skill 范围（In Scope） | 明确排除（Out of Scope） | 集成接口边界（Integration Only） |
| --- | --- | --- |
| 应用结构化日志、字段/等级/事件契约 | 完整 APM / 分布式链路追踪平台建设（Tempo/Jaeger 全套运维） | 对齐 W3C Trace Context、OTel Logs Data Model，透传 `trace_id`/`span_id` |
| 敏感信息脱敏、PII 保护、日志注入防护 | 通用指标监控栈（Prometheus/Mimir 完整部署） | 明确日志指标 vs 专用 Metrics 的口径边界，避免用日志替代高精度监控 |
| 请求/任务上下文关联、普通日志 vs 合规审计边界 | 通用性能剖析（Pyroscope/eBPF Profiling） | 允许在日志中保留关联标识供跳转外部系统 |
| 日志采集、存储选型、索引/标签/高基数与保留治理 | 通用服务器管理面板运维、通用 CI/CD 流水线改造 | 仅在日志平台入口反代（Nginx/Caddy/宝塔可选）与镜像 `release` 注入处提供最小对接指南 |
| 日志查询、故障定位、看板与低噪日志告警 | 通用前端工程初始化（交 `frontend-init`）、通用数据库调优 | 仅覆盖前端受控日志/异常上报边界与数据库慢/审计日志接入边界 |
| 日志平台独立部署、容量规划、升级、备份与回滚 | 业务认证登录（`login`）、业务功能开发 | 绝不无依据修改业务逻辑或业务数据结构 |

---

## 2. 单 Skill vs 多 Skill 深度评估

针对是否拆分为 `logging`、`logging-platform`、`logging-diagnosis` 三个独立 Skill，基于本仓约束与真实使用体验对比如下：

| 评估维度 | 单一综合 Skill（`logging`） | 拆分为多 Skill（3 个） | 结论偏向 |
| --- | --- | --- | --- |
| **触发准确性** | 跨层诉求（如“Docker 有日志但 Grafana 看不到”“全栈审计日志是否达标”）唯一命中，无竞争冲突 | 跨层排障与全链路审计会同时触发 2–3 个 Skill 或错误落入局部视角 | 单 Skill 明显占优 |
| **L1 常驻上下文成本** | 仅占用 1 份 `name + description`（约 150 tokens） | 占用 3 份常驻元数据，且需额外写互斥边界说明 | 单 Skill 占优 |
| **运行时按需 Token 成本** | `SKILL.md`（≤ 260 行）作为路由器，按模式仅读取 1–2 个 `references/` 与 1 个 `adapters/`，单次加载轻量 | 单个 Skill 虽小，但跨层问题触发多个 Skill 反而导致上下文翻倍 | 单 Skill 占优 |
| **维护成本与 DRY** | 公共字段、脱敏红线、高基数原则、统计口径**唯一权威维护** | 本仓校验器 `portability-escape` 禁止跨 Skill 引用文件，拆分必然导致核心规范多处拷贝漂移 | 单 Skill 决定性占优 |
| **权限与安全边界** | 通过内部“三层权限分级 + 显式确认护栏”按模式管控，兼顾自然语言触发与运维安全 | 若把 `logging-platform` 单独设 `user-invoked`，用户自然语言提问“2C4G 怎么部署 Loki”无法自动触发 | 单 Skill 更符合实际体验 |

**架构决策**（详见 [ADR-0007](../adr/0007-logging-single-skill-and-progressive-architecture.md)）：采用**单一综合 `logging` Skill + 内部模块化五层渐进加载**。仅当未来扩展完整 Metrics/Traces/Profiles 统一可观测性平台时，另建独立 `observability` Skill，而非肢解日志工程自身。

---

## 3. “七纵两横”能力架构模型

对原七层能力进行审视后，保留与日志数据流一致的 **L1–L7 纵向能力层**，并显式提升 **两项横切支柱**，防止安全与验证沦为附注：

```mermaid
flowchart TB
    subgraph VERTICAL["七大纵向能力层（Logging Lifecycle）"]
        direction LR
        L1["L1 · 应用日志基础<br/>Logger/NDJSON/流分离/刷新"]
        L2["L2 · 日志治理<br/>Schema/等级/脱敏/分类/限流"]
        L3["L3 · 请求关联与上下文<br/>traceId/W3C/异步与MQ传播"]
        L4["L4 · 采集与传输<br/>Stdout/文件/K8s/缓冲与背压"]
        L5["L5 · 存储与检索<br/>选型矩阵/索引/高基数/保留"]
        L6["L6 · 分析与告警<br/>查询语言/统一口径/看板/告警"]
        L7["L7 · 部署与运维<br/>拓扑/反代/容量/升级/回滚"]
        L1 --> L2 --> L3 --> L4 --> L5 --> L6 --> L7
    end

    PA["横切支柱 A · 全链路安全、隐私与合规（贯穿 L1–L7）<br/>源头白名单脱敏 · 日志注入防护 · 最小权限采集 · TLS 传输 · 租户隔离 · RBAC/HTTPS · 合规审计分离"]
    PB["横切支柱 B · 契约、统计口径与基于证据的验收（贯穿 L1–L7）<br/>LG01–LG15 门禁 · 五态结论 · 单次访问计数 · 静态/演练/生产/观察窗口分层取证"]

    PA -.-> VERTICAL
    PB -.-> VERTICAL
```

### 各层与横切支柱职责澄清

- **L2（治理） vs L5（存储） vs L7（运维）的清晰切分**：
  - **L2** 定义**策略与数据契约**（必填字段、事件命名、日志类型边界、脱敏/采样/保留需求）；
  - **L5** 负责**存储侧技术落地**（索引/标签建模、高基数治理、Compactor/ILM 过期清理、磁盘预算）；
  - **L7** 负责**运行态与平台运维**（独立部署拓扑、入口反代、权限认证、升级备份、回滚与自监控）。

---

## 4. 总体技术架构：核心规范与适配器分离

```mermaid
flowchart TD
    USER["用户自然语言请求（Codex / Claude Code / Antigravity）"]
    ROUTER["L2 · SKILL.md 意图路由与权限护栏<br/>识别模式（9选1）· 判定权限级别（只读/改码/运维）· 评估目标成熟度（M1–M5）"]

    subgraph CORE["核心规范层（技术栈无关 · references/）"]
        STD["standards/<br/>L1-L3规范 · 字段/事件 · 分类"]
        SEC["security/<br/>脱敏 · 隐私 · 注入 · 平台安全"]
        WF["workflows/<br/>9大模式标准执行剧本"]
        ARCH["architecture/<br/>选型矩阵 · 采集/存储/高基数"]
        OPS["operations/<br/>查询 · 告警 · 排障 · 容量/回滚"]
        GATES["quality-gates/<br/>M0-M5成熟度 · LG01-LG15 · 证据模型"]
    end

    subgraph ADAPT["可插拔适配器层（按需加载 · adapters/）"]
        REG["adapters/registry.json<br/>状态声明：verified / planned"]
        LANG["languages/<br/>MVP: nodejs-ts<br/>后续: py/go/java/..."]
        COLL["collectors/<br/>MVP: grafana-alloy<br/>后续: fluent-bit/otel/..."]
        STOR["storage/<br/>MVP: local-jq + loki<br/>后续: es/ch/cloud"]
        PLAT["platforms/<br/>MVP: docker-compose<br/>后续: k8s/systemd"]
    end

    subgraph EXEC["确定性工具与静态资产（scripts/ & assets/）"]
        SCR["scripts/*.mjs（纯 node:* 自包含）<br/>audit-project / validate-log-sample / validate-stack-config"]
        AST["assets/<br/>GLA Compose栈 · Dashboard · 反代模板 · 查询样例"]
    end

    USER --> ROUTER
    ROUTER --> CORE
    ROUTER --> REG
    REG --> LANG
    REG --> COLL
    REG --> STOR
    REG --> PLAT
    CORE -.按需调用.-> SCR
    ADAPT -.按需引用.-> AST
```

---

## 5. 五层渐进式目录与资源组织

严格遵循 [Skill 编写规范](../skill-authoring.md) 与 [ADR-0001/0002/0004](../architecture.md#8-架构决策索引adr)：**绝不创建空目录、绝不放 `.gitkeep`、绝不把 `evals/` 放进运行时包**。以下为分阶段落地后的目标结构（标注 `[MVP]` 为 v0.1–v0.2 首批创建，`[v0.3+]` 为后续增量扩展）：

```text
skills/logging/
├── package.json                                  # [MVP] 极简版本清单（零 dependencies / devDependencies）
├── CHANGELOG.md                                  # [MVP] Changesets 维护的独立变更日志
├── SKILL.md                                      # [MVP] ≤ 260 行：Frontmatter + 意图路由 + 权限护栏 + 按需索引
├── agents/
│   └── openai.yaml                               # [MVP] Codex 展示名与简述（model-invoked，不禁隐式调用）
├── references/                                   # [MVP] 核心规范与工作流（按需加载，每文件建议 150–350 行）
│   ├── core-standards.md                         # [MVP] L1–L3：应用日志基线、字段/事件契约、10 类日志与审计边界、请求关联
│   ├── security-privacy.md                       # [MVP] L1–L7 全链路安全、白名单脱敏、PII/注入防护、权限与反代加固
│   ├── maturity-and-gates.md                     # [MVP] M0–M5 成熟度模型、LG01–LG15 门禁表与五态证据报告模板
│   ├── selection-matrix.md                       # [MVP] 采集器/存储/平台选型矩阵、容量估算与高基数治理
│   ├── workflows-readonly.md                     # [MVP] inspect / audit / design / diagnose 标准剧本与排障决策树
│   ├── workflows-delivery.md                     # [MVP] init / enhance / deploy / verify / operate 执行、回滚与验收剧本
│   └── analytics-alerting.md                     # [v0.2] 查询口径（jq/LogQL）、仪表盘原则、低噪告警与 Logs vs Metrics 边界
├── adapters/                                     # [MVP] 适配器注册表 + 仅放置已实现适配器（零空目录）
│   ├── registry.json                             # [MVP] 声明四维适配器能力、版本基线与 verified/planned 状态
│   ├── languages/
│   │   ├── nodejs-typescript.md                  # [MVP] Pino（首选）+ Winston 兼容 + AsyncLocalStorage + HTTP/CLI 适配
│   │   ├── python.md                             # [v0.3] structlog / logging + contextvars
│   │   ├── go.md                                 # [v0.3] log/slog / zap / zerolog + context.Context
│   │   └── java-spring.md                        # [v0.3] SLF4J + Logback/Log4j2 + MDC / OTel bridge
│   ├── collectors/
│   │   ├── grafana-alloy.md                      # [MVP] Alloy Docker/File/Journald 采集、过滤、checkpoint 与 Promtail 迁移
│   │   └── fluent-bit-and-otel.md                # [v0.3] Fluent Bit 与 OTel Collector 适配
│   ├── storage/
│   │   ├── local-and-loki.md                     # [MVP] Docker/jq 本地排查 + Loki 3.x TSDB v13/保留/Structured Metadata
│   │   └── es-clickhouse-cloud.md                # [v0.4] ES/OpenSearch、ClickHouse 与云托管日志适配
│   └── platforms/
│       ├── docker-compose-and-proxy.md           # [MVP] 单机/多项目 Compose、Socket Proxy、Nginx/Caddy/宝塔可选反代
│       └── kubernetes-and-multihost.md           # [v0.3] K8s DaemonSet/kubelet 轮转与多主机集中采集
├── assets/                                       # [v0.2] 通用中性可复制模板（零业务私有字段、零明文密钥）
│   ├── gla-stack/                                # [v0.2] Grafana + Loki + Alloy + Socket Proxy 独立部署完整目录
│   │   ├── compose.yaml
│   │   ├── .env.example
│   │   ├── config.alloy
│   │   ├── loki.yaml
│   │   └── grafana/
│   │       ├── provisioning/datasources/loki.yaml
│   │       ├── provisioning/dashboards/dashboards.yaml
│   │       └── dashboards/app-logs-overview.json
│   ├── proxy/                                    # [v0.2] Nginx / Caddy / 宝塔（可选）HTTPS + WebSocket 反代模板
│   │   ├── nginx-grafana.conf
│   │   ├── caddy-grafana.Caddyfile
│   │   └── baota-grafana.conf
│   └── queries/                                  # [v0.2] jq 与 LogQL 标准查询片段库
│       ├── docker-jq-recipes.sh
│       └── loki-logql-recipes.logql
└── scripts/                                      # [v0.2] 纯 Node >= 22.13 自包含 ESM 工具（零外依赖、零 shell: true）
    ├── audit-project.mjs                         # 只读扫描项目日志栈、raw console 热点、轮转缺失与常见泄露风险
    ├── validate-log-sample.mjs                   # 校验 NDJSON 样本字段契约、脱敏红线、体积上限与高基数
    └── validate-stack-config.mjs                 # 离线校验 GLA Compose / Alloy / Loki 安全与保留配置契约

evals/logging/                                    # [MVP] 位于仓库根，不随 Skill 运行时分发（ADR-0004）
├── evals.json                                    # 正例（覆盖 20 类场景核心）/ 负例 / 边界与只读护栏用例
└── reports/                                      # 三端真实宿主 Tier 3 实测报告归档
```

### 上下文 Token 控制设计

| 加载层级 | 内容 | 预算上限 | 加载策略 |
| --- | --- | --- | --- |
| **L1 · Metadata** | `SKILL.md` Frontmatter（`name` + `description` ≤ 1024 字符） | ~160 tokens | 常驻宿主启动上下文 |
| **L2 · Router** | `SKILL.md` 正文（模式路由表 + 权限红线 + 适配器/脚本触发条件） | ≤ 260 行（远低于 500 行上限） | Skill 激活时加载 |
| **L3 · Core References** | 仅读取当前模式所需的 1–2 个 `references/*.md` | 单次 1,500–3,000 tokens | 按 `SKILL.md` 路由表条件加载 |
| **L4 · Adapters & Assets** | 仅读取目标项目命中的语言/采集/存储/平台适配器与模板 | 按需读取 | 绝不一次性通读全部适配器 |
| **L5 · Deterministic Scripts** | 运行 `scripts/*.mjs` 输出紧凑 JSON 证据 | 仅消费结构化摘要 | 避免将大量原始源码/日志塞入模型上下文 |

---

## 6. 三端宿主兼容性约束

严格满足 [多宿主兼容性矩阵](../host-compatibility.md)：

1. **语法中立**：`SKILL.md` 与 `references/` 正文禁止出现 `${CLAUDE_SKILL_DIR}`、`$logging`、`/logging` 等单宿主硬编码语法；脚本执行统一表述为“相对本 Skill 安装目录（`SKILL.md` 所在目录）执行 `node scripts/<name>.mjs`”。
2. **调用模式一致**：`logging` 采用 `model-invoked`（不设置 `disable-model-invocation`，`agents/openai.yaml` 不设 `allow_implicit_invocation: false`），确保 20 类自然语言场景在 Codex、Claude Code、Google Antigravity 均可自动触发；有副作用的 `init`/`enhance`/`deploy`/`operate` 模式在 `SKILL.md` 顶部和对应工作流中施加**显式人工确认与只读优先护栏**。
3. **独立可移植**：所有模板不含绝对路径与默认弱口令；所有脚本仅使用 `node:fs` / `node:path` / `node:readline` / `node:url` 等内置模块，脱离 `agent-skills` 仓库仍可直接运行。
