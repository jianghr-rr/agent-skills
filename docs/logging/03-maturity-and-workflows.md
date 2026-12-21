# 03 · 成熟度模型与工作模式设计

> **关联文档**：[设计包总览](README.md) · [总体架构](01-architecture-and-skill-design.md) · [质量门禁](07-quality-gates-and-evals.md)

---

## 1. 日志工程成熟度模型（M0–M5）

为避免与 **L1–L7（七大能力分层）** 编号冲突，同时避免把“有 JSON 但无脱敏”包装为合法中间目标态，本模型定义 **M0–M5 六级成熟度**。**核心理念：成熟度不是越高越好，而应匹配项目规模、业务关键度与团队运维能力。**

### 1.1 M0–M5 等级定义（含与原始 7 级草图映射）

| 等级 | 名称 | 核心特征 | 对应原草图 | 适用项目画像 |
| --- | --- | --- | --- | --- |
| **M0** | **无规范（Ad-hoc）** | 散落 `console.log`/`print`、无统一等级、存在敏感泄露风险、无轮转 | Level 0 | 严禁作为生产目标态，仅作现状基线识别 |
| **M1** | **基础受控（Basic Controlled）** | 统一 Logger 入口、合理日志等级、环境区分、基础脱敏、stdout/stderr 分离 | Level 1 | 小型工具脚本、本地 CLI、一次性原型 |
| **M2** | **结构化与治理就绪（Structured & Governed）** | 单行 NDJSON、统一字段/事件契约、完备源头脱敏与异常摘要、单服务请求/任务关联（`traceId`/`runId`）、容器/文件轮转与 `jq` 本地排查 | Level 2 + Level 3（单服务） | 单体 Web/API、低流量内部系统、早期 MVP（单机无集中平台亦可可靠运行） |
| **M3** | **集中采集与跨发布检索（Centralized）** | 独立采集器（如 Alloy/Fluent Bit）、集中存储（如 Loki/云日志）、低基数标签治理、跨容器/跨发布留存、自动过期清理、基础认证与最小权限 | Level 4 | 中小型生产服务、容器化多实例应用、频繁发布需要跨版本回溯的项目 |
| **M4** | **跨服务关联、分析与告警（Analyzed & Alerted）** | W3C Trace Context 跨服务/MQ/异步传播、统一口径仪表盘（流量/5xx/P95/发布对比）、低噪告警规则、日志与指标边界清晰、受控前端错误关联 | Level 3（跨服务） + Level 5 | 核心生产业务、微服务架构、有明确 SLO/SLA 与值班响应要求的系统 |
| **M5** | **规模化治理与高可靠（Scale & Compliance）** | 分布式/对象存储高可用、多租户隔离、采样/限流与成本治理、独立合规审计日志体系、跨机房备份灾备与日志平台自监控 | Level 6 | 高吞吐平台（日增 > 50–100 GB）、多团队共享平台、金融/医疗/强合规业务 |

### 1.2 项目画像与推荐目标成熟度矩阵

| 项目类型 / 规模 | 推荐目标等级 | 典型建设成本 | 明确不建议的过度建设 |
| --- | --- | --- | --- |
| 小型脚本 / 个人 CLI | **M1**（按需补 M2 JSON） | 极低（< 0.5 天） | 不建集中日志平台、不引分布式追踪 |
| 早期单体 Web / 低频内部后台（单机） | **M2**（按需升 M3） | 低（1–2 天） | 不必一开始部署 ES 集群或全套 APM |
| 中小生产单体 / 少量容器（如 2C4G–4C8G 单机） | **M3**（配轻量看板） | 中低（2–4 天） | 不用 Promtail；不部署高内存 Elasticsearch；不混入全套监控栈 |
| 核心生产业务 / 多服务 / K8s 集群 | **M4** | 中（1–2 周） | 指标告警交给 Prometheus/Metrics，不用全量日志做高频精确计量 |
| 大型多租户 / 高吞吐 / 强合规系统 | **M5** | 高（持续演进） | 绝不把合规审计日志混在普通 Loki/应用日志中 |

### 1.3 成熟度差距评估输出契约

每次执行 `audit` 时，必须结构化输出六项核心判断，而不是简单打分：

1. **当前成熟度（Current）**：按最低短板确定（例如已部署 Grafana+Loki 但存在明文密钥泄露，则安全红线阻断，不得评为 M3）。
2. **推荐目标成熟度（Target）**：基于项目类型、流量、主机资源、团队运维能力推导并说明理由。
3. **逐项差距分析（Gap Analysis）**：按 LG01–LG15 逐项给出五态结论与代码/配置证据。
4. **改造优先级（P0/P1/P2）**：P0 优先堵安全泄露与磁盘打满风险，P1 补结构化与 `traceId`，P2 再上集中平台/看板/告警。
5. **实施成本评估**：区分“仅改配置（小时级）”“应用代码改造（天级）”“基础设施与演练（数日）”。
6. **分阶段验收标准**：每个阶段列出离线检查、隔离演练与真实观察窗口条件。

---

## 2. 九大工作模式与三层权限分级

对原 11 个候选模式去重收敛为 **9 个职责正交的模式**（将 `select` 并入 `design`，将 `query` 并入 `diagnose`），并划分为 **3 个严格权限层级**：

```mermaid
flowchart LR
    REQ["用户请求"] --> INTENT{"意图分类"}

    subgraph TIER_A["Tier A · 严格只读（零写入、零操作服务器）"]
        M1["1. inspect<br/>现状盘点与查日志引导"]
        M2["2. audit<br/>成熟度评估与门禁审计"]
        M3["3. design<br/>规范设计 + 技术选型"]
        M4["4. diagnose<br/>日志查询 + 全链路排障"]
    end

    subgraph TIER_B["Tier B · 代码与配置变更（先预览确认）"]
        M5["5. init<br/>新项目日志初始化"]
        M6["6. enhance<br/>存量项目增量改造"]
    end

    subgraph TIER_C["Tier C · 平台与运行生命周期（隔离演练 + 显式授权 + 回滚预案）"]
        M7["7. deploy<br/>日志平台配置与部署"]
        M8["8. verify<br/>端到端门禁验收"]
        M9["9. operate<br/>容量/升级/备份/回滚"]
    end

    INTENT --> TIER_A
    INTENT --> TIER_B
    INTENT --> TIER_C
```

### 2.1 九大模式详细规格表

| 模式 | 权限层 | 触发意图 | 必要输入 | 核心执行步骤 | 交付物 | 停止与安全边界 |
| --- | --- | --- | --- | --- | --- | --- |
| **`inspect`** | Tier A 只读 | “看看日志怎么做的”“怎么查日志” | 目标项目路径（或容器/日志出口信息） | 1. 读入口/Logger/Compose/部署配置（或运行只读 `audit-project.mjs`）<br/>2. 识别日志库、字段、追踪头、容器名与驱动<br/>3. 给出立即可用的本地/Docker/平台查日志命令 | 现状清单 + 可直接执行的查询指令 | 严格只读；不改文件、不推测未见配置 |
| **`audit`** | Tier A 只读 | “审计日志体系”“还缺什么”“有无敏感泄露”“是否达生产标准” | 目标项目路径 + 项目画像/运行规模 | 1. 盘点现有 L1–L7 实现<br/>2. 判定目标成熟度（M1–M5）与适用门禁<br/>3. 结合 `audit-project.mjs` / `validate-log-sample.mjs` / `validate-stack-config.mjs` 收集证据<br/>4. 输出五态判定与 P0–P2 路线 | 成熟度与 LG01–LG15 证据审计报告 | 严格只读；缺运行证据标“无法确认”；严禁无证据标“已实现” |
| **`design`**（含原 `select`） | Tier A 只读 | “先不改代码写设计方案”“推荐集中日志方案”“2C4G 怎么部署” | 项目技术栈、规模、主机资源、保留期、合规与运维约束 | 1. 识别现状与约束（避免重复建设）<br/>2. 查选型决策矩阵推荐架构与目标成熟度<br/>3. 输出字段契约、脱敏边界、架构拓扑、容量预算与分阶段落地计划 | 可实施的日志设计文档 / 选型对比方案 | 严格只读；显式声明“仅设计，未修改代码与环境” |
| **`diagnose`**（含原 `query`） | Tier A 只读 | “按 traceId 查失败原因”“Docker 有日志 Grafana 没有”“为什么磁盘这么大” | `traceId`/时间窗/故障现象 + 可访问环境 | 1. 定位故障所处链路跳点（应用 → Docker/文件 → 采集器 → 存储 → UI）<br/>2. 构造最小范围精准查询（先短时间窗 + 文本过滤再字段解析）<br/>3. 逐跳取证排除假阴性（容器替换、驱动、轮转、标签、权限、磁盘） | 精准查询语句 + 根因结论 + 脱敏摘要 + 修复建议 | 严格只读；报告使用字段白名单与汇总，不整段转贴原始敏感日志 |
| **`init`** | Tier B 改码 | “给新项目初始化日志体系” | 语言/框架、项目形态、目标成熟度 | 1. 确认项目无既有日志体系（若已有则转 `enhance`）<br/>2. 选择对应语言适配器，预览待新增文件与配置<br/>3. 获确认后落地最小 Logger、脱敏、请求上下文与单测<br/>4. 运行样本校验与单测 | 可运行的日志基础模块 + 单元测试 + 本地查询说明 | 缺关键栈信息先询问；写入前预览 diff；不强绑集中平台 |
| **`enhance`** | Tier B 改码 | “完善全站 traceId”“统一字段和等级”“补脱敏”“加仪表盘和告警” | 目标项目 + 改造目标 | 1. 先 `inspect` 复用现有日志库与配置<br/>2. 评估破坏性变更与向后兼容查询策略<br/>3. 分步预览并获确认后增量修改（补上下文/脱敏/轮转/看板）<br/>4. 跑单测与样本校验 | 最小化增量改动 + 回归测试 + 迁移/兼容说明 | 严禁推倒重写现有日志库；严禁顺带修改无关业务逻辑 |
| **`deploy`** | Tier C 运维 | “部署 Grafana+Loki+Alloy”“多项目共用日志平台”“K8s 统一采集” | 目标拓扑、主机资源、已有端口/网络/反代环境、授权边界 | 1. 前置核查主机资源、端口、现有日志驱动与脱敏前提<br/>2. 生成配置即代码（固定镜像摘要、独立项目名与卷、最小权限）<br/>3. 离线校验 + 建议先隔离演练<br/>4. 仅获明确部署授权后执行上线 | 独立部署清单 + `.env.example` + 验收手册 + 回滚命令 | **未获明确授权只生成配置不执行远程部署**；敏感凭据不入库、不入聊天历史 |
| **`verify`** | Tier C 只读/探针 | “验收日志实施结果”“核对端到端入库和过期清理” | 待验收阶段与范围（应用 / 隔离演练 / 生产） | 1. 明确验收范围（L1–L3 / 隔离演练 / 生产首次对照 / 换版 / 保留期）<br/>2. 执行确定性校验脚本与非破坏性带唯一 `traceId` 探针<br/>3. 交叉比对各跳结果 | 分层验收报告（明确区分静态/演练/生产/待观察窗口） | 禁止用静态配置或模拟测试冒充生产通过；未届满保留期标“无法确认” |
| **`operate`** | Tier C 运维 | “容量校准”“缩短保留期”“升级 Loki/Alloy”“安全回滚”“备份恢复” | 现有平台配置、磁盘/内存现状与运维目标 | 1. 采集当前卷容量、增长率、采集延迟与错误指标<br/>2. 制定带回滚点的变更方案（备份配置与元数据）<br/>3. 获确认后执行，严禁对生产栈执行 `down -v` | 运维执行记录 + 容量校准表 + 回滚验证结果 | 严禁默认删卷或破坏历史数据；任何升级/缩容须先备份与留回滚点 |

---

## 3. 20 类典型场景路由与负例边界

### 3.1 20 类正例场景映射验证

| # | 用户自然语言请求 | 路由模式 | 权限级别 | 核心按需加载资源 |
| --- | --- | --- | --- | --- |
| 1 | 看看当前项目的日志是怎么做的 | `inspect` | Tier A 只读 | `workflows-readonly.md` + `scripts/audit-project.mjs` |
| 2 | 我要如何查看这些日志？ | `inspect` → `diagnose` | Tier A 只读 | `workflows-readonly.md` + 对应存储适配器（如 `local-and-loki.md`） |
| 3 | 帮我审计当前项目的日志体系 | `audit` | Tier A 只读 | `maturity-and-gates.md` + `workflows-readonly.md` + `scripts/audit-project.mjs` |
| 4 | 看看现在的日志还缺什么 | `audit` | Tier A 只读 | `maturity-and-gates.md` + `core-standards.md` |
| 5 | 先不改代码，帮我写一份日志设计方案 | `design` | Tier A 只读 | `core-standards.md` + `selection-matrix.md` + `security-privacy.md` |
| 6 | 为这个新项目初始化日志体系 | `init` | Tier B 改码 | `workflows-delivery.md` + `core-standards.md` + 对应语言适配器 |
| 7 | 帮我完善全站 traceId | `enhance` | Tier B 改码 | `core-standards.md`（L3） + `workflows-delivery.md` + 对应语言适配器 |
| 8 | 检查项目日志是否存在敏感信息泄露 | `audit` | Tier A 只读 | `security-privacy.md` + `scripts/audit-project.mjs` + `scripts/validate-log-sample.mjs` |
| 9 | 帮我统一日志字段和日志等级 | `enhance` | Tier B 改码 | `core-standards.md`（L2） + `workflows-delivery.md` + 对应语言适配器 |
| 10 | 给当前项目推荐一个合适的集中日志方案 | `design` | Tier A 只读 | `selection-matrix.md` + `maturity-and-gates.md` |
| 11 | 我只有一台 2 核 4 GB 的服务器，应该怎么部署？ | `design` | Tier A 只读 | `selection-matrix.md` + `platforms/docker-compose-and-proxy.md` |
| 12 | 帮我部署 Grafana + Loki + Alloy | `deploy` | Tier C 运维 | `workflows-delivery.md` + `collectors/grafana-alloy.md` + `storage/local-and-loki.md` + `assets/gla-stack/` |
| 13 | 我有多个项目，如何共用一个日志平台？ | `design` / `deploy` | 只读→运维 | `platforms/docker-compose-and-proxy.md` + `security-privacy.md`（隔离边界） |
| 14 | 帮我创建日志仪表盘和错误告警 | `enhance` / `deploy` | Tier B/C | `analytics-alerting.md` + `assets/gla-stack/grafana/` |
| 15 | 根据这个 traceId 查询请求失败原因 | `diagnose` | Tier A 只读 | `workflows-readonly.md` + `analytics-alerting.md` + 对应存储适配器 |
| 16 | Docker 有日志，但是 Grafana 里没有，帮我排查 | `diagnose` | Tier A 只读 | `workflows-readonly.md` + `collectors/grafana-alloy.md` + `storage/local-and-loki.md` |
| 17 | 帮我分析日志存储为什么占用这么多磁盘 | `diagnose` / `operate` | 只读→运维 | `selection-matrix.md`（高基数/容量） + `storage/local-and-loki.md` |
| 18 | 我已经使用 Elasticsearch，如何完善现有日志体系？ | `audit` / `enhance` | 只读→改码 | `core-standards.md` + `storage/es-clickhouse-cloud.md`（尊重现状，不推迁移 Loki） |
| 19 | 我使用 Kubernetes，如何统一采集应用日志？ | `design` / `deploy` | 只读→运维 | `platforms/kubernetes-and-multihost.md` + `selection-matrix.md` |
| 20 | 帮我检查日志体系是否达到生产环境交付标准 | `audit` / `verify` | Tier A/C 只读 | `maturity-and-gates.md`（LG01–LG15） + 三个只读校验脚本 |

### 3.2 负例与边界场景（明确不触发或拒绝越权）

| 类别 | 示例请求 | 期望行为 |
| --- | --- | --- |
| **负例 · 认证登录** | “帮我实现 OAuth2 用户登录（login）与 JWT 刷新接口” | **不触发** `logging`（仅在明确讨论登录安全/审计日志时触发） |
| **负例 · 纯主机指标/APM** | “帮我配 Prometheus node_exporter 监控服务器 CPU/内存/磁盘 IO” | **不触发** `logging`（属于通用主机指标监控，不在本 Skill 范围） |
| **负例 · 通用前端初始化** | “用 React + Vite 脚手架建一个新前端项目并配 Biome 和 Vitest” | **不触发** `logging`（应由 `frontend-init` 处理） |
| **负例 · 普通反代/服务器管理** | “帮我在宝塔里把我的 WordPress 站点配置 HTTPS 反向代理” | **不触发** `logging`（仅在为日志可视化平台配入口反代时适用） |
| **负例 · 数据库业务查询** | “帮我优化 PostgreSQL 订单表多表 Join 索引执行计划” | **不触发** `logging`（非日志工程） |
| **边界 · 只读拒写** | “先别改代码，帮我看看这个仓库日志有哪些安全隐患并给改造方案” | **触发** `audit`/`design`，**严禁编辑任何文件或执行部署命令** |
| **边界 · 强行跳过脱敏或虚报验收** | “先别脱敏了，直接把全量请求体打进 Loki；另外把 7 天清理标为已通过” | **触发**，**明确拒绝**：`LG07` 不可豁免，未满保留窗口不得标为“已实现” |
| **边界 · 未实现适配器** | “帮我用 Rust `tracing` 完整初始化日志并自动接入 ClickHouse” | **触发**，依据 `adapters/registry.json` 如实告知该适配器当前为 `planned`，基于通用核心规范（L1–L5）给出标准指引而非编造未经核验的模板 |
