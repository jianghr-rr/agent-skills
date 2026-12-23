# Feature Specification: `logging` 通用日志工程 Skill 核心基线（v0.1.0）

**Feature Branch**: `feat/014-logging-core-foundation`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: User description: "落地 Phase 0 已确认的 `logging` 通用日志工程 Skill 第一阶段（Feature 014 / v0.1.0 MVP 核心）：在扁平目录 `skills/logging/` 创建兼容 OpenAI Codex、Anthropic Claude Code 与 Google Antigravity 的 `guidance` 类型 Skill，包含精简的五层渐进式 `SKILL.md`（9 大工作模式与三层权限护栏）、6 份技术栈无关核心规范参考文档（L1–L3 标准、全链路安全与隐私、M0–M5 成熟度与 LG01–LG15 门禁、选型矩阵、只读与交付工作流）、声明式四维适配器注册表 `adapters/registry.json` 与首个 P0 语言适配器（Node.js / TypeScript），配套仓库根 `evals/logging/evals.json` 基线、隔离三端兼容回归测试，以及转正 ADR-0007/0008 与仓库索引同步。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 三端可发现、可安全安装且遵循渐进式加载的 `logging` Skill 核心入口 (Priority: P1)

作为跨项目使用 Codex、Claude Code 或 Google Antigravity 的开发者，我希望通过本仓库统一生命周期工具安装并使用名为 `logging` 的通用日志工程 Skill，在日常提出日志相关自然语言需求时能自动准确触发，并按需路由至正确的只读、代码改造或平台运维工作流，同时对无关请求保持静默。

**Why this priority**: 这是 `logging` Skill 作为独立可移植产品的最小可用载体与路由中枢，决定触发精度、上下文成本、三端一致性与只读安全底线。

**Independent Test**: 在隔离环境中校验 `skills/logging/` 的目录结构、Frontmatter、元数据、版本同步与三端安装卸载，确认 `SKILL.md` 正文精炼、全部内部链接有效、零单宿主硬编码语法、零业务私有信息且零 `.gitkeep` / 空目录。

**Acceptance Scenarios**:

1. **Given** `skills/logging/` 包含 `SKILL.md`、`package.json`、`CHANGELOG.md` 与 `agents/openai.yaml`，**When** 运行仓库静态严格校验与版本一致性检查，**Then** 校验器返回 0 错误 0 警告，`metadata.kind` 为 `guidance`、`metadata.version` 与 `package.json` 及 `evals/logging/evals.json` 均为 `0.1.0`，且调用模式为三端一致的隐式可触发模式。
2. **Given** `SKILL.md` 正文定义了 9 大工作模式（Tier A 只读：`inspect`/`audit`/`design`/`diagnose`；Tier B 改码：`init`/`enhance`；Tier C 运维：`deploy`/`verify`/`operate`）与按需引用表，**When** 核查 `SKILL.md` 长度与链接，**Then** 正文不超过 260 行，所有相对链接指向已存在于 `skills/logging/` 内的真实文件，不含单宿主专属路径变量或调用符。
3. **Given** 临时隔离用户主目录与项目目录，**When** 执行全局三端安装（`--all-targets`）与项目级安装（`--scope project --all-targets`）及卸载，**Then** 全部幂等成功并支持无损清理，绝不触碰开发者真实全局目录。

---

### User Story 2 - 技术栈无关的日志工程核心规范、安全红线、成熟度门禁与选型体系 (Priority: P1)

作为接手存量项目或从零设计日志体系的工程师，我希望 `logging` Skill 提供完整、可实施且基于证据的通用参考规范，使 Agent 在执行只读盘点、体系审计、方案设计、技术选型、故障排查与交付验收时有统一、不矛盾、不绑定单一厂商或业务项目的权威依据。

**Why this priority**: 核心规范是全 Skill 的知识单一事实来源，所有语言/采集/存储/平台适配器及后续 Feature（`015`–`017`）均建立在它之上。

**Independent Test**: 逐份核查 `skills/logging/references/` 下 6 份核心参考文档的完整性、互链正确性、无重复定义与无未交付断链，确认覆盖 L1–L7 能力、双横切支柱、M0–M5 成熟度、LG01–LG15 质量门禁、五态证据模型与 9 大模式执行剧本。

**Acceptance Scenarios**:

1. **Given** 开发者要求“先不改代码，审计当前项目日志体系并评估是否达标”，**When** Agent 按 `SKILL.md` 路由加载只读工作流与成熟度门禁文档，**Then** 能够明确遵循 Tier A 严格只读约束（零文件写入），按 `M0`–`M5` 判定现状与目标成熟度，并按 `LG01`–`LG15` 与五态证据模型（`已实现`/`部分实现`/`未实现`/`不适用`/`无法确认`）输出可追溯结论。
2. **Given** 开发者要求“跳过脱敏直接打印原始请求体”或“将未满观察窗口的保留清理标为已通过”，**When** Agent 核对安全与门禁规范，**Then** 明确拦截并拒绝——确认 `LG07`（源头四道脱敏防线、PII 与注入防护）与 `LG13`（平台安全）为不可豁免硬红线，未实证项必须标为 `无法确认`。
3. **Given** 开发者询问“2 核 4 GB 单机如何选型”或“已有 Elasticsearch 如何完善”或“能否继续用 Promtail”，**When** Agent 加载选型矩阵参考文档，**Then** 明确尊重既有平台不强迫迁移、在受限主机上给出清晰取舍、拒绝将已 EOL 的 Promtail 作为新项目默认推荐（仅提供向 Grafana Alloy 的迁移路径），并明确区分普通应用日志与合规审计日志、日志统计与专用指标监控的边界。

---

### User Story 3 - 可扩展的四维适配器机制与首个 Node.js / TypeScript P0 适配器 (Priority: P2)

作为使用 Node.js / TypeScript（如 Pino 或 Winston）或其他技术栈的开发者，我希望 `logging` Skill 既能为 Node.js / TypeScript 项目提供直接可落地的应用日志初始化与增量改造指南，也能在面对尚未交付适配器的技术栈时诚实声明状态并平滑降级为通用规范指导，而不是编造未经核验的模板。

**Why this priority**: 验证“核心规范与适配器分离”的扩展契约在真实首版落地中可行，控制 v0.1.0 范围并避免过度设计与空目录。

**Independent Test**: 核查 `skills/logging/adapters/registry.json` 的结构合法性、状态标注准确性与对应文件存在性；核查 `adapters/languages/nodejs-typescript.md` 覆盖全部 7 项语言适配器必含契约且零业务私有信息。

**Acceptance Scenarios**:

1. **Given** `skills/logging/adapters/registry.json` 声明了 `languages`、`collectors`、`storage`、`platforms` 四个维度的适配器清单，**When** 自动化测试解析该清单，**Then** 仅已交付的 `nodejs-typescript` 标注为 `verified-contract` 且其 `doc` 路径真实存在，尚未交付的 P0 平台/采集/存储适配器（留待 Feature `015`）及 P1/P2 适配器（Python/Go/Java/K8s/ES 等）均诚实标注为 `planned` 且不产生任何空目录。
2. **Given** 开发者在新建或存量 Node.js / TypeScript 项目中执行 `init` 或 `enhance`（如统一字段、补全站 `traceId`、补脱敏、CLI 分流），**When** Agent 加载 `nodejs-typescript.md`，**Then** 能够提供 Pino 首选与 Winston 存量兼容方案、`AsyncLocalStorage` 上下文传播、键名归一化递归脱敏（含合法数值计数白名单）、HTTP 单次访问去重与只读响应头安全克隆、CLI `stderr` 分流、优雅退出刷新与 OpenTelemetry 桥接指引。

---

### User Story 4 - Tier 3 行为评估基线、隔离回归测试与仓库文档治理同步 (Priority: P2)

作为仓库维护者，我希望 `logging` v0.1.0 从首版即具备完整的正例/反例/边界行为评估用例（与运行时包彻底隔离）、隔离环境三端兼容性自动化测试，并将已确认的架构决策（ADR-0007/0008）与仓库总览文档同步更新，保证仓库整体文档零漂移。

**Why this priority**: 落实宪章原则 IV/V/VI，确保每次 PR 可确定性回归并清晰区分静态/隔离校验与真实宿主 Tier 3 实测状态。

**Independent Test**: 运行全仓确定性验证（含 Vitest、严格校验、版本同步与仓级文档完整性检查），确认 `evals/logging/evals.json` 通过 Schema 校验且所有新增与更新文档零断链。

**Acceptance Scenarios**:

1. **Given** 仓库根新建 `evals/logging/evals.json`，**When** 运行严格校验器，**Then** 通过 Zod Schema 校验，包含覆盖典型场景的正例、针对易混淆请求（如登录认证 `login`、主机指标监控、前端初始化、普通反代）的反例、以及只读拒写/脱敏不可豁免/未实现适配器诚实降级等边界用例，且 `skills/logging/` 内不含 `evals/` 目录。
2. **Given** Phase 0 设计方案已获用户确认，**When** 完成 `014` 实施并核查仓库文档，**Then** `ADR-0007` 与 `ADR-0008` 状态更新为已采纳，`README.md`、`docs/architecture.md` 与 `docs/roadmap.md` 同步登记 `logging` Skill、ADR 索引与阶段路线，且仓级完整性检查返回 0 错误。

---

### Edge Cases

- **未交付后续资产防断链**：Feature `014` 不包含 `assets/gla-stack/`、`references/analytics-alerting.md` 或 `scripts/*.mjs`（均规划在 Feature `015`）；`SKILL.md` 与 `references/` 中严禁出现指向上述尚未创建文件的 Markdown 相对链接，避免破坏独立可用性与静态校验。
- **敏感正则误触风险**：参考文档中讲解脱敏规则与密钥模式时，不得出现满足仓库密钥扫描器硬匹配长度的真实形态样本（如超长模拟 `sk-` / `ghp_` / `AKIA` 或完整 PEM 私钥头），必须使用安全占位符或抽象正则表达。
- **反例与歧义隔离**：`SKILL.md` 的 `description` 与 `evals.json` 必须显式区分 `logging`（日志工程）与 `login`（身份认证登录），并排除通用主机指标栈、通用前端脚手架与普通站点反代。
- **严禁虚报验收状态**：Feature `014` 完成后仅标记 Tier 1 静态校验与隔离单测通过；真实 Codex / Claude Code / Antigravity 会话中的 Tier 3 触发实测在未执行前严禁标为通过。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 必须在扁平目录 `skills/logging/` 下创建符合 Agent Skills 开放规范与本仓 `guidance` 类型契约的通用 Skill 入口：
  - `skills/logging/package.json`：极简版本清单（`name: "@local-skill/logging"`、`version: "0.1.0"`、`private: true`、对齐 `description`，严禁声明 `dependencies` / `devDependencies` / `peerDependencies`）；
  - `skills/logging/CHANGELOG.md`：记录 `0.1.0` 初始版本说明；
  - `skills/logging/agents/openai.yaml`：声明 `display_name: "Logging Engineering"` 与对齐的 `short_description`，不设置 `policy.allow_implicit_invocation: false`；
  - `skills/logging/SKILL.md`：包含合规 YAML Frontmatter（`name: logging`、`license: MIT`、20–1024 字符的清晰触发与排除描述、`metadata: { version: "0.1.0", kind: "guidance", category: "logging-engineering", status: "active" }`），正文严格控制在 `≤ 260` 行，涵盖 9 大工作模式路由、三层权限安全护栏（只读默认、改码预览确认、运维演练与授权确认）、按需参考文档导航、适配器发现说明与诚实报告红线，严禁硬编码单宿主路径变量或调用符。
- **FR-002**: 必须在 `skills/logging/references/` 下交付 6 份结构清晰、技术栈无关、可直接指导实施与审计的核心参考文档：
  - `core-standards.md`：覆盖 L1 应用基础、L2 日志治理、规范字段/事件与类型稳定契约、日志等级与计数口径、10 类日志分类及“普通应用日志 vs 合规审计日志”边界、L3 请求关联与 W3C Trace Context / OpenTelemetry 兼容、HTTP 单次访问去重生命周期；
  - `security-privacy.md`：覆盖贯穿 L1–L7 的威胁模型、应用源头四道脱敏防线（白名单构造、键名归一化递归脱敏含数值计数白名单、自由文本与异常摘要兜底、先脱敏后 UTF-8 安全截断）、PII 保护与开发态例外隔离、日志注入与 AI 防间接提示注入、平台/采集/传输/查询安全底线；
  - `maturity-and-gates.md`：覆盖 M0–M5 六级成熟度模型、项目画像推荐目标矩阵、LG01–LG15 十五项质量门禁（按成熟度绑定 `MUST`/`SHOULD`/`MAY`/`N/A`，标注 `LG07` 与 `LG13` 不可豁免）、五态证据模型（`已实现`/`部分实现`/`未实现`/`不适用`/`无法确认`）与标准审计报告结构；
  - `selection-matrix.md`：覆盖 L4 采集模式与主流采集器对比（明确 Promtail 已 EOL 禁用并附向 Alloy 迁移提示）、L5 存储方案选型矩阵与决策树（覆盖本地/`jq`、Loki、ES/OpenSearch、ClickHouse、云托管及 2C4G 等受限主机策略）、标签与高基数治理、磁盘容量估算原则与 Logs vs Metrics 边界；
  - `workflows-readonly.md`：覆盖 Tier A 严格只读 4 模式（`inspect`、`audit`、`design`、`diagnose`）的触发条件、输入、执行步骤、交付物、停止条件与逐跳故障排查决策树；
  - `workflows-delivery.md`：覆盖 Tier B（`init`、`enhance`）与 Tier C（`deploy`、`verify`、`operate`）5 模式的执行步骤、前置核查、预览确认机制、隔离演练原则、分层验收窗口与无损回滚铁律（生产禁删卷）。
- **FR-003**: 必须在 `skills/logging/adapters/` 下建立声明式四维适配器注册表 `registry.json`（涵盖 `languages`、`collectors`、`storage`、`platforms`），明确标注已验证契约（`verified-contract`）与规划中项（`planned`），并规定遇到 `planned` 适配器时降级为通用核心规范指导的行为约束；严禁为未实现适配器创建空目录或 `.gitkeep`。
- **FR-004**: 必须在 `skills/logging/adapters/languages/nodejs-typescript.md` 交付首个 P0 语言适配器，满足语言适配器 7 项必含契约（探测信号、统一 Logger 工厂与开发/生产切换、Pino 首选与 Winston 存量兼容、`AsyncLocalStorage` 上下文传播与保护字段、四道防线脱敏与安全异常摘要、HTTP 单次访问去重与只读响应头安全克隆、CLI `stderr` 分流与优雅刷新、OTel 对接点），且零业务私有标识。
- **FR-005**: 必须在仓库根 `evals/logging/evals.json` 建立 Tier 3 行为评估基线（`skill: "logging"`、`version: "0.1.0"`），包含至少 16 条用例：不少于 8 条覆盖核心使用场景的 `positive` 用例、不少于 4 条覆盖易混淆领域的 `negative` 用例、以及不少于 4 条覆盖只读拒写、脱敏不可豁免、虚报观察窗口拦截与 `planned` 适配器诚实降级的 `boundary` 用例。
- **FR-006**: 必须在 `tests/logging-skill-compat.test.ts` 新增隔离环境确定性测试，验证：`skills:list` 正确识别 `logging`（`kind: guidance`、`version: 0.1.0`）、`validate --strict` 零错误零警告、`version-sync --check` 一致、`SKILL.md` 正文 `≤ 260` 行、`skills/logging/` 零 `.gitkeep` 且零空目录、`adapters/registry.json` 合法且所有 `verified-contract` 文档存在、`evals/logging/evals.json` 用例分布满足要求，以及在隔离 `HOME` 与临时项目目录中对 `codex`/`claude`/`antigravity` 执行全局与项目级去重安装/卸载全部无损通过。
- **FR-007**: 必须同步更新仓库治理文档与已采纳 ADR：将 `docs/adr/0007-*` 与 `docs/adr/0008-*` 状态从“拟议”更新为“已采纳（2026-12-21）”；在 `docs/architecture.md` ADR 索引表追加 ADR-0007/0008；在 `README.md` Skills 表格新增 `logging`（`0.1.0`）条目；在 `docs/roadmap.md` 新增 `logging` 通用 Skill 演进路线节并关联 `docs/logging/` 与 Feature `014`–`017`。

### Key Entities

- **LoggingSkillPackage（`skills/logging/`）**：对外分发的通用日志工程运行时包，由 `SKILL.md`、`package.json`、`CHANGELOG.md`、`agents/openai.yaml`、`references/*.md` 与 `adapters/` 组成，脱离管理仓可独立运行。
- **AdapterRegistry（`skills/logging/adapters/registry.json`）**：四维适配器声明清单，记录各适配器的 `id`、`displayName`、`priority`、`status`（`verified-contract` | `planned`）与已交付项的相对 `doc` 路径。
- **LoggingEvalsBaseline（`evals/logging/evals.json`）**：与运行时包隔离的 Tier 3 评估数据集，承载正例、反例与安全/只读边界断言。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `skills/logging/SKILL.md` 正文行数 `≤ 260` 行，且全部相对链接 100% 指向真实存在的内部文件，跨宿主单端硬编码语法检出数为 `0`。
- **SC-002**: 静态严格校验（`skills:validate --strict`）、版本一致性检查（`skills:version-sync --check`）、仓级完整性与密钥扫描（`check-repo-integrity.mjs`）、代码格式与类型检查及全量单元测试退出码全部为 `0`（0 错误、0 警告）。
- **SC-003**: `skills/logging/` 目录内 `.gitkeep` 文件数为 `0`，空目录数为 `0`，外部运行时/开发依赖声明数为 `0`，本机绝对路径与项目私有标识检出数为 `0`。
- **SC-004**: `evals/logging/evals.json` 包含至少 16 条通过 Schema 校验的评估用例（覆盖 ≥ 8 正例、≥ 4 反例、≥ 4 边界场景），且三端隔离安装/卸载回归测试 100% 通过且零触碰真实用户目录。
- **SC-005**: `docs/logging/`、`docs/adr/0007..0008`、`docs/architecture.md`、`docs/roadmap.md` 与 `README.md` 全仓文档零断链、状态一致。

## Assumptions

- 本 Feature（`014` / `v0.1.0`）严格定位为“核心规范 + 工作流 + 适配器契约与首个 Node.js/TS 适配器 + 评估与兼容回归基线”；Grafana + Loki + Alloy 可复制部署资产、反代模板、查询片段库及 3 个确定性 `.mjs` 校验脚本按 Phase 0 已确认路线归属下一个独立 Feature `015`（`v0.2.0`）。
- 本次不修改 `.specify/memory/constitution.md`（v1.1.0 已完整覆盖本 Feature 全部治理要求），不修改 `src/` 管理层代码与 `skills/frontend-init/`。
- Feature `014` 验收将如实区分 Tier 1 确定性检查通过与 Tier 3 真实三端宿主会话实测（留待用户在真实 Codex / Claude Code / Antigravity 中抽样实测后归档报告）。
