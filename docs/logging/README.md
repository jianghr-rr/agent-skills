# `logging` 通用日志工程 Skill · Phase 0 设计包

> **状态**：Phase 0 架构设计稿（2026-12-21 · 待用户确认后进入 Phase 1 Spec Kit 规格与分阶段实施）  
> **目标 Skill**：`skills/logging/`（兼容 OpenAI Codex、Anthropic Claude Code 与 Google Antigravity）  
> **治理依据**：[项目宪章 v1.1.0](../../.specify/memory/constitution.md) · [总体架构](../architecture.md) · [Skill 编写规范](../skill-authoring.md) · [多宿主兼容性矩阵](../host-compatibility.md) · [新增 Skill 手册](../new-skill-playbook.md)

---

## 1. 设计目标与文档导航

本设计包为 `agent-skills` 仓库定义首个跨语言、跨部署形态、全生命周期的通用**日志工程 Skill（`logging`）**，覆盖应用日志基础、治理、请求关联、采集传输、存储检索、分析告警与运维可靠性，既支持从零建设，也支持接手存量项目并尊重现有技术栈实施增量演进。

| 序号 | 文档 | 核心内容 |
| --- | --- | --- |
| 01 | [总体架构与 Skill 设计](01-architecture-and-skill-design.md) | 定位与范围边界、命名与单/多 Skill 评估、七层能力 + 双横切支柱模型、目录结构与五层渐进式加载 |
| 02 | [日志工程核心标准（L1–L3）](02-logging-standards.md) | 应用日志基线、日志治理与 10 类日志边界（含普通日志 vs 合规审计）、规范字段/事件契约、请求关联与 OTel/W3C 兼容 |
| 03 | [成熟度模型与工作模式](03-maturity-and-workflows.md) | M0–M5 六级成熟度模型、9 大工作模式与三层权限护栏、20 类典型场景路由与负例边界 |
| 04 | [技术选型与适配器体系](04-selection-and-adapters.md) | 采集器/存储/平台选型决策矩阵、四维适配器契约（语言/采集/存储/平台）与首版范围控制 |
| 05 | [Grafana + Loki + Alloy 参考架构](05-reference-stack-gla.md) | 首套非强制参考实现（L4–L7）：单机/多项目/多主机拓扑、Docker Socket Proxy 最小权限、Loki v13、Grafana 预置与 HTTPS 反代、查询/告警与故障回滚 |
| 06 | [全链路安全与隐私规范](06-security-and-privacy.md) | 贯穿 L1–L7 的威胁模型、源头白名单脱敏、日志注入防护、采集权限与传输加密、存储隔离与删除、查询与反代加固 |
| 07 | [质量门禁与验收评估方案](07-quality-gates-and-evals.md) | LG01–LG15 十五项质量门禁、五态证据模型、3 个确定性自包含脚本契约、Tier 1/2/3 与真实宿主验收方案 |
| 08 | [实施路线与 Spec Kit 规划](08-roadmap-and-speckit-plan.md) | MVP 与 v0.1–v0.5 演进路线、Feature `014`–`017` 划分、与历史分支 `007` 关系及阶段验收标准 |

### 拟议架构决策记录（ADR）

- [ADR-0007：单一综合 `logging` Skill、`guidance` 分级与五层渐进式架构](../adr/0007-logging-single-skill-and-progressive-architecture.md)（状态：拟议）
- [ADR-0008：日志核心规范与适配器解耦及 Grafana + Loki + Alloy 参考架构](../adr/0008-logging-layered-contracts-and-gla-reference-stack.md)（状态：拟议）

---

## 2. Phase 0 调研结论摘要

### 2.1 本仓库工程基线核实

1. **v2 工程底座已就绪**：仓库已完成 M1–M6（Feature `008`–`013`），具备三端安装目标（`codex`/`claude`/`antigravity`/`agents` + `--scope project`）、原子回滚、4 类 `metadata.kind` 模板、`skills:validate --strict`、`pnpm check:repo` 与 `skills:version-sync`。
2. **校验器硬约束**：
   - `skills/<name>/` 严禁存在越出自身目录的相对链接（`portability-escape`）与内部软链接；
   - `skills/<name>/package.json` 严禁声明非空 `devDependencies` 与外部运行时 `dependencies`；
   - `scripts/` 仅允许自包含 Node.js `>= 22.13` ESM `.mjs`，禁 `shell: true`；
   - `SKILL.md` 正文建议 `<= 500` 行，禁硬编码 `${CLAUDE_SKILL_DIR}` 或单宿主调用符；
   - `evals/<name>/evals.json` 存放于仓库根，至少含 1 条 `positive` 与 1 条 `negative` 且与 `package.json` 版本同步。
3. **历史分支核查**：仓库保留有早期实验分支 `codex/007-docker-log-stack`（绑定单一 Docker + Grafana/Loki/Alloy + 宝塔场景）。本设计将其通用工程经验沉淀吸收，并升级为技术栈无关的全生命周期 `logging` Skill（Feature 编号顺延自 `014` 起）。

### 2.2 真实生产实践提炼（去业务化通用经验）

经只读调研已完成端到端落地的生产级容器化 Web + CLI 日志实践，提炼出 8 条直接指导通用设计的关键经验：

1. **源头白名单优先于下游正则脱敏**：采集器解析 JSON 不会修改原始日志行；必须在应用侧“先白名单选字段、再递归键名归一化脱敏、再自由文本兜底、先脱敏后 UTF-8 安全截断”，同时对合法数值计数（如 `totalTokens`）建立显式白名单避免误杀。
2. **单一结束守卫消除重复计数**：HTTP 中间件同时监听 `finish` / `close` 与异常捕获时，必须用单次完成标记（one-shot guard）确保每次请求只输出 1 条互斥访问事件（`http_request` 或 `http_request_failed`）；请求量与 5xx 严格按访问事件统计，避免与内部 `api_error` 诊断行重复计数。
3. **不可变响应头与上下文防覆写**：Web 标准 / SSR 场景下重定向响应头可能只读，追加追踪响应头时须保留全部 `Set-Cookie` 与无正文状态码（`101`/`204`/`205`/`304`）；上下文受保护字段（`traceId`、`release`）应防止被业务日志对象覆写。
4. **Docker Socket 最小权限边界**：`:ro` 挂载无法阻止 Docker HTTP API 写操作；采用 `docker-socket-proxy` 时须开启 `CONTAINERS=1`、`EVENTS=1`、`INFO=1`、`NETWORKS=1`（Alloy `discovery.docker` 依赖 `GET /networks`）并显式关闭全部写/执行/Secrets 接口；但须明示 `CONTAINERS=1` 不构成多租户隔离，不可信多租户宿主机严禁挂载 Docker socket。
5. **现代 Alloy 配置陷阱**：新版 Alloy 需用 `sys.env()`；容器名匹配优先用字面量 `keepequal` 避免正则元字符扩大采集范围；Go RE2 不支持负向前瞻，反向过滤可通过 `stage.template` + `stage.drop` 实现；被丢弃的原始行不得写入 Alloy 自身日志。
6. **低配主机（如 2C4G）资源现实**：Grafana 首次启动加载插件与数据库迁移时 `256 MiB` 上限会触发频繁换页，建议起步预留 `448 MiB`（含 Swap `512 MiB`）；Compose 顶层 `volumes` 严禁硬编码全局 `name:`，避免演练清理 `down -v` 误删生产卷。
7. **反代与 WebSocket 常见故障**：Nginx / 宝塔默认静态资源正则（`js|css|png`）会劫持 Grafana 静态资源导致登录白屏；Grafana Live `/api/live/ws` 需要显式转发 `Upgrade`/`Connection` 与匹配 `GF_SERVER_ROOT_URL`。
8. **诚实的分窗口验收**：首次查到日志不能替代跨发布查询，更不能替代 `retention_period + delete_delay + compaction` 到期后的异步磁盘回收验证，未届满窗口必须标为“无法确认 / 待观察窗口”。

### 2.3 行业标准与官方资料基准（调研日期：2026-12-21）

| 标准 / 产品 | 官方参考 | 关键版本与兼容性要点 |
| --- | --- | --- |
| **OpenTelemetry Logs Data Model & Semantic Conventions** | `https://opentelemetry.io/docs/specs/otel/logs/` | 明确 `Resource Attributes`（`service.name`、`service.version`、`deployment.environment.name`）与顶层 `trace_id`（32 hex）/ `span_id`（16 hex）模型；支持桥接现有日志库而非强迫重写 |
| **W3C Trace Context** | `https://www.w3.org/TR/trace-context/` | `traceparent: 00-<32hex>-<16hex>-<flags>` 与 `tracestate` 为跨服务传播开放标准 |
| **OWASP Logging Cheat Sheet** | `https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html` | 强制安全事件分类、严禁记录凭据/PII/原始请求体、防日志注入（CRLF/控制字符）、集中防篡改与访问控制 |
| **Twelve-Factor App (XI. Logs)** | `https://12factor.net/logs` | 应用将日志视为事件流写入 `stdout`/`stderr`，路由、轮转与归档解耦给运行环境 |
| **Grafana Promtail EOL & Grafana Alloy** | `https://grafana.com/docs/alloy/latest/` | **Promtail 已于 2026-03-02 正式 EOL**，新项目严禁默认选用；**Grafana Alloy v1.x**（当前 1.22+）为官方统一采集器，并提供 `alloy convert --source-format=promtail` 迁移工具 |
| **Grafana Loki 3.x** | `https://grafana.com/docs/loki/latest/` | **TSDB + Schema v13** 为当前基线；支持 Structured Metadata（需 TSDB v13 + `allow_structured_metadata: true`）；Compactor 异步保留清理强依赖 `index.period: 24h` |
| **Docker Logging Drivers** | `https://docs.docker.com/engine/logging/` | 默认 `json-file` **默认无轮转**，生产必须配 `max-size`/`max-file` 或使用默认轮转压缩的 `local` 驱动（注：需与采集器读取方式兼容） |
| **Kubernetes Logging Architecture** | `https://kubernetes.io/docs/concepts/cluster-administration/logging/` | Kubelet 原生轮转（`containerLogMaxSize`、`containerLogMaxFiles`）；集群级优先 Node DaemonSet 采集 `/var/log/pods`，仅遗留文件日志使用 Sidecar（K8s 1.29+ 原生 Sidecar） |
| **语言生态官方文档** | Pino / Node `AsyncLocalStorage`、Go `log/slog`、Python `structlog` + `contextvars`、Java SLF4J/Logback MDC | 四大生态均具备原生或准标准结构化 JSON、异步/线程上下文传播与结构化脱敏机制 |

---

## 3. 对原 Prompt 方案的独立优化建议

经架构权衡，本设计在保持需求完整覆盖的前提下，提出以下 **5 项结构优化**（详见各专题文档与 ADR）：

1. **命名编号去冲突**：将“成熟度等级”定为 **`M0`–`M5`（6 级）**，与“能力分层” **`L1`–`L7`（7 层）** 彻底区分，避免出现“L4 采集层 vs L4 成熟度”的术语混淆；并将结构化与基础治理合并为 `M2` 防止“无脱敏的结构化日志”成为推荐目标态。
2. **能力模型升级为“7 纵 + 2 横”**：在 L1–L7 纵向生命周期之外，显式抽出**横切支柱 A（全链路安全与隐私）**与**横切支柱 B（契约、统计口径与端到端验收）**，避免安全与验收散落孤立。
3. **工作模式从 11 个收敛为 9 个（三层权限分级）**：将 `select` 并入 `design`（架构设计与选型统一为只读咨询），将 `query` 并入 `diagnose`（查询构造与故障排查闭环一体），减少模型路由歧义与 Token 开销；严格按 Read-Only / Code Change / Platform Ops 三层权限护栏隔离。
4. **坚持单 Skill（`logging`）而非拆分多 Skill**：因本仓校验器禁止跨 Skill 相对引用（ADR-0001/0002），且跨层排障（如“Docker 有日志但 Grafana 没数据”）天然跨越 L1–L7，单一 `logging` Skill + 五层渐进式加载在触发精度、DRY 维护与 L1 Token 成本上显著优于拆分。
5. **Skill 类型定为 `guidance`（model-invoked）+ 嵌入式确定性脚本与模式级人工确认护栏**：不将整个 Skill 设为 `user-invoked`（否则会破坏 20 类自然语言自动触发体验），而是通过 `metadata.kind: guidance` + 严格只读默认 + 变更/部署模式强制确认与预检，兼顾触发流畅度与生产安全性。
