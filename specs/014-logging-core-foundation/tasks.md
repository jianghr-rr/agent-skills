---

description: "Executable task list for Feature 014: logging 通用日志工程 Skill 核心基线（v0.1.0）"
---

# Tasks: `logging` 通用日志工程 Skill 核心基线（v0.1.0）

**Input**: Design documents from `/specs/014-logging-core-foundation/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/logging-skill-contract.md`, `quickstart.md`

**Tests**: 本 Feature 明确要求新增隔离三端兼容回归测试（`FR-006`：`tests/logging-skill-compat.test.ts`）与 Tier 3 评估基线（`FR-005`：`evals/logging/evals.json`），相关任务已编入对应 User Story 阶段。

**Organization**: 任务按 User Story（`US1`–`US4`）组织，支持并行编写不同文件并独立核验。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（操作不同文件、无未完成前置依赖）
- **[Story]**: 对应 `spec.md` 中的 User Story 编号（`US1` / `US2` / `US3` / `US4`）
- 每条任务均附确切文件路径与来自 `data-model.md` / `contracts/logging-skill-contract.md` 的硬约束

---

## Phase 1: Setup（初始化 `logging` Skill 零污染骨架）

**Purpose**: 通过仓库标准 CLI 创建 `guidance` 类型骨架并移除冗余默认占位文件

- [X] T001 若 `dist/cli/main.js` 不存在则先执行 `npx tsc -p tsconfig.build.json`，随后运行 `node dist/cli/main.js create logging --kind guidance --description "Cross-project logging engineering skill for structured logging, redaction, request correlation, collector/storage selection, querying, troubleshooting, and platform operations. Use when inspecting, auditing, designing, initializing, enhancing, deploying, verifying, or diagnosing application and centralized logging; not for user authentication/login flows, host metrics stacks, general frontend scaffolding, or unrelated web reverse proxies."` 生成 `skills/logging/` 与 `evals/logging/evals.json` 初始骨架，并删除 CLI 默认生成的 `skills/logging/references/guide.md` 占位文件（保持零空目录与零 `.gitkeep`）

---

## Phase 2: Foundational（公共元数据清单对齐）

**Purpose**: 锁定 `skills/logging/` 的三端清单契约（`package.json`、`CHANGELOG.md`、`agents/openai.yaml`），作为所有后续内容与校验的基础

**⚠️ CRITICAL**: 确保三处版本、名称与调用模式严格对齐且零外部依赖声明

- [X] T002 [P] 更新 `skills/logging/package.json`：设置 `name: "@local-skill/logging"`、`version: "0.1.0"`、`private: true` 及与 `SKILL.md` 完全一致的 `description`，确保不存在非空 `dependencies`、`devDependencies` 或 `peerDependencies`（对齐 `FR-001`）
- [X] T003 [P] 创建 `skills/logging/CHANGELOG.md`：按标准变更日志格式记录 `@local-skill/logging` `0.1.0` 初始核心基线发布内容（核心规范、9 模式工作流、四维适配器注册表与 Node.js/TS P0 适配器）（对齐 `FR-001`）
- [X] T004 [P] 更新 `skills/logging/agents/openai.yaml`：设置 `interface.display_name: "Logging Engineering"` 与对齐的 `interface.short_description`，显式省略 `policy.allow_implicit_invocation: false` 以保持 `model-invoked` 三端一致（对齐 `FR-001`）

**Checkpoint**: 元数据骨架与版本基线（`0.1.0`）就绪，可并行推进各 User Story 文档交付

---

## Phase 3: User Story 1 - 三端可发现的 `logging` Skill 核心入口与路由中枢 (Priority: P1) 🎯 MVP

**Goal**: 交付精简、跨宿主中立且带三层权限硬护栏的 `skills/logging/SKILL.md` 路由入口

**Independent Test**: 核查 `skills/logging/SKILL.md` Frontmatter 通过 Zod 校验、正文 `<= 260` 行、无 `${CLAUDE_SKILL_DIR}` 或单宿主调用符、三层权限红线清晰、全部内部相对链接指向真实存在的文件（待 Phase 4 & 5 落盘后通过 `validate --strict` 闭环验证）

- [X] T005 [US1] 编写 `skills/logging/SKILL.md`：设置完整 YAML Frontmatter（`name: logging`、`license: MIT`、20–1024 字符且无 XML 标签并显式排除 `login`/主机指标/前端脚手架/普通反代的 `description`、`metadata: { version: "0.1.0", kind: "guidance", category: "logging-engineering", status: "active" }`，不设 `disable-model-invocation`）；正文控制在 `<= 260` 行，包含：三层权限硬护栏（Tier A 只读 / Tier B 预览确认改码 / Tier C 授权运维）、9 大工作模式路由表（`inspect`/`audit`/`design`/`diagnose`/`init`/`enhance`/`deploy`/`verify`/`operate`）、不可豁免红线（`LG07`/`LG13`/禁 Promtail/尊重存量平台）、按需加载参考文档与适配器链接（仅链接本 Feature 真实交付的 6 份 `references/*.md`、`adapters/registry.json` 与 `adapters/languages/nodejs-typescript.md`，严禁链接 Feature `015` 尚未创建的资产）、以及诚实证据报告约定（对齐 `FR-001`、`SC-001`）

**Checkpoint**: `SKILL.md` 路由契约与权限护栏完整定稿

---

## Phase 4: User Story 2 - 技术栈无关的日志工程核心规范、安全红线、门禁与工作流体系 (Priority: P1)

**Goal**: 在 `skills/logging/references/` 交付 6 份职责正交、无重叠、零私有信息的权威参考文档，支撑所有只读、设计与交付模式

**Independent Test**: 逐份核对 6 份文档完整覆盖 `contracts/logging-skill-contract.md` §2 规定的全部要素，零跨目录越界链接、零未交付 `015` 断链、零触发仓库密钥扫描器的敏感字面串

- [X] T006 [P] [US2] 编写 `skills/logging/references/core-standards.md`：完整定义 L1 应用日志基础（统一 Logger、Web/CLI `stdout`/`stderr` 分流、NDJSON、UTC 时间、异步非阻塞、异常隔离与 `SIGTERM` 优雅刷新）、L2 日志治理（规范字段表及 OTel 映射、类型稳定性、6 级日志语义、单行体积上限与采样/限流、安全异常摘要、10 类日志边界及“普通应用日志 vs 合规审计日志”专项对比）与 L3 请求关联（W3C `traceparent`/`traceId`/`spanId`/`correlationId` 校验与跨服务/MQ/异步传播、HTTP 单次访问去重生命周期与防重复统计三铁律）（对齐 `FR-002`）
- [X] T007 [P] [US2] 编写 `skills/logging/references/security-privacy.md`：完整定义 L1–L7 全链路威胁模型、应用源头四道脱敏防线（白名单构造、键名归一化递归脱敏含 `totalTokens` 等合法数值计数白名单、自由文本与异常摘要兜底、先脱敏后 UTF-8 截断）、PII 数据分级与开发态例外隔离红线、CRLF 日志注入防护与 AI 读取日志防间接提示注入原则、以及平台凭据/网络隔离/TLS/Docker Socket 信任边界与安全删除规范（全篇严禁包含触发 `SECRET_PATTERNS` 的长字面密钥样例）（对齐 `FR-002`）
- [X] T008 [P] [US2] 编写 `skills/logging/references/maturity-and-gates.md`：完整定义 `M0`–`M5` 六级成熟度模型与项目画像推荐目标矩阵、`LG01`–`LG15` 十五项质量门禁（按成熟度绑定 `MUST`/`SHOULD`/`MAY`/`N/A`，显式声明 `LG07` 与 `LG13` 严禁豁免，每项含检查目标/方法/通过条件/失败条件/证据/修复/阻断性）、五态证据模型（`已实现`/`部分实现`/`未实现`/`不适用`/`无法确认`）与标准审计差距报告模板（对齐 `FR-002`）
- [X] T009 [P] [US2] 编写 `skills/logging/references/selection-matrix.md`：完整定义 L4 采集模式与 5 大采集器对比（明确 Promtail 已于 2026-03-02 EOL 严禁新项目默认选用，提供 `alloy convert` 迁移提示）、L5 存储选型矩阵与决策树（本地/`jq`、Loki 3.x TSDB v13、Elasticsearch/OpenSearch、ClickHouse、云托管及 2C4G 受限主机决策策略）、低基数标签与 Structured Metadata 治理、磁盘容量估算原则、Logs vs Metrics 边界及基础查询/告警防误计口径（对齐 `FR-002`）
- [X] T010 [P] [US2] 编写 `skills/logging/references/workflows-readonly.md`：完整定义 Tier A 严格只读 4 模式（`inspect`、`audit`、`design`、`diagnose`）的触发条件、必要输入、上下文识别、执行步骤、交付物、停止条件与“应用 → 容器/文件 → 采集器 → 存储 → UI”逐跳故障排查决策表，强化只读禁写与脱敏摘要输出红线（对齐 `FR-002`）
- [X] T011 [P] [US2] 编写 `skills/logging/references/workflows-delivery.md`：完整定义 Tier B（`init`、`enhance`）与 Tier C（`deploy`、`verify`、`operate`）5 模式的触发条件、前置核查、写入前方案预览与确认机制、尊重既有技术栈约束、隔离演练原则、分窗口端到端验收（首次对照 / 真实换版 / 24–72h 容量 / 保留期到期回收，未届满标 `无法确认`）与无损回滚铁律（生产严禁 `down -v`）（对齐 `FR-002`）

**Checkpoint**: 6 份技术栈无关核心参考文档全部就位，与 `SKILL.md` 导航 100% 对齐

---

## Phase 5: User Story 3 - 四维适配器注册表与首个 Node.js / TypeScript P0 适配器 (Priority: P2)

**Goal**: 建立声明式扩展注册表 `adapters/registry.json` 并交付首个经契约验证的 Node.js / TypeScript 语言适配器，同时对未实现适配器实施诚实降级声明

**Independent Test**: 解析 `skills/logging/adapters/registry.json` 验证 schema 与 `doc` 文件存在性，核对零空目录，核查 `nodejs-typescript.md` 满足 7 项语言适配器契约且零业务私有信息

- [X] T012 [P] [US3] 创建 `skills/logging/adapters/registry.json`：按 `data-model.md` §2 声明 `schemaVersion: "1.0.0"`、`fallbackPolicy` 及 `languages`/`collectors`/`storage`/`platforms` 四维清单；仅将 `nodejs-typescript` 标为 `status: "verified-contract"` 且 `doc: "adapters/languages/nodejs-typescript.md"`，将 `grafana-alloy`（含 `replaces: ["promtail"]`）、`local-docker-jq`、`grafana-loki`、`docker-compose` 标为 `status: "planned"`（`plannedFeature: "015"`），将 P1/P2 生态项按 `016`/`017` 标为 `planned`（严禁创建未实现维度的空目录）（对齐 `FR-003`、`SC-003`）
- [X] T013 [P] [US3] 创建 `skills/logging/adapters/languages/nodejs-typescript.md`：按 `contracts/logging-skill-contract.md` §3 完整实现 7 项契约（项目探测信号、统一 Logger 工厂与开发/生产切换、Pino 首选与 Winston 存量兼容、`node:async_hooks` `AsyncLocalStorage` 上下文与受保护字段防覆写、四道防线脱敏含 `totalTokens` 数值白名单与安全异常摘要、HTTP 单次访问去重与只读 `Response` 安全克隆保留多 `Set-Cookie` 及无正文状态码、CLI `stderr` 分流与 `SIGTERM` 有界 `flush()`、W3C `traceparent` 与 OTel 桥接指引），零业务私有标识与零敏感长字面串（对齐 `FR-004`）

**Checkpoint**: 核心规范 + 四维注册表 + 首版 P0 语言适配器闭环完成

---

## Phase 6: User Story 4 - Tier 3 评估基线、隔离兼容回归测试与文档治理同步 (Priority: P2)

**Goal**: 建立与运行时包隔离的评估集、自动化隔离回归测试，并完成 ADR-0007/0008 转正与仓库索引文档同步

**Independent Test**: 运行 `npx vitest run`、`node dist/cli/main.js validate --strict`、`node dist/cli/main.js version-sync --check` 与 `node scripts/check-repo-integrity.mjs` 全部退出码为 `0`

- [X] T014 [P] [US4] 更新 `evals/logging/evals.json`：设置 `skill: "logging"`、`version: "0.1.0"`，编写至少 16 条用例（`>= 8` 条 `positive` 覆盖盘点/查日志/审计/2C4G 选型/Node.js 初始化/补全站 `traceId`/脱敏排查/Docker 有日志 Grafana 无数据/已有 ES 增量改造/K8s 采集；`>= 4` 条 `negative` 覆盖 `login` 认证、Prometheus 主机指标、React+Vite 初始化、宝塔 WordPress 反代；`>= 4` 条 `boundary` 覆盖只读设计拒写、`LG07` 脱敏不可豁免、未满保留期拒绝虚报通过、`planned` 适配器如 Rust+ClickHouse 诚实降级）（对齐 `FR-005`、`SC-004`）
- [X] T015 [P] [US4] 新建 `tests/logging-skill-compat.test.ts`：编写隔离环境 Vitest 回归测试，覆盖 `skills:list`（确认 `logging`、`version: "0.1.0"`、`kind: "guidance"`、`invocation: "model-invoked"`）、`validate --strict`、`version-sync --check`、`SKILL.md` 正文 `<= 260` 行、`skills/logging/` 零 `.gitkeep` 与零空目录、`adapters/registry.json` 合法性与 `verified-contract` 文档存在性、`evals/logging/evals.json` 用例分布统计，以及在 `os.tmpdir()` 隔离 `HOME` 与临时 `projectDir` 中对 `codex`/`claude`/`antigravity` 执行全局与项目级去重安装/卸载（对齐 `FR-006`、`SC-001`、`SC-003`、`SC-004`）
- [X] T016 [P] [US4] 更新 `docs/adr/0007-logging-single-skill-and-progressive-architecture.md` 与 `docs/adr/0008-logging-layered-contracts-and-gla-reference-stack.md`：将两份 ADR 的状态由“拟议（Proposed）”转正为“已采纳（2026-12-21）”（对齐 `FR-007`、`SC-005`）
- [X] T017 [P] [US4] 更新 `docs/architecture.md`（ADR 索引表追加 ADR-0007 与 ADR-0008）、`README.md`（Skills 表格新增 `logging` `0.1.0` 条目）与 `docs/roadmap.md`（新增 `logging` 通用 Skill 演进路线节并登记 Feature `014`–`017` 及 `docs/logging/` 导航链接）（对齐 `FR-007`、`SC-005`）

**Checkpoint**: 评估基线、自动化测试与全仓治理文档全部同步完成

---

## Phase 7: Polish & Final Verification（全量确定性验收）

**Purpose**: 按 `quickstart.md` 运行全仓确定性质量门禁并确保零回归、零断链、零警告

- [X] T018 依次执行 `specs/014-logging-core-foundation/quickstart.md` 全部验证命令：`npx biome check .`、`npx tsc --noEmit`、`npx tsc -p tsconfig.build.json`、`npx vitest run`、`node dist/cli/main.js list`、`node dist/cli/main.js validate --strict`、`node dist/cli/main.js version-sync --check`、`node scripts/check-repo-integrity.mjs` 与 `./specifyw integration status`，确认全部退出码为 `0` 且 `git status` 未触碰 `src/`、`skills/frontend-init/` 或 `.specify/memory/constitution.md`（对齐 `SC-001`–`SC-005`）

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1（Setup：T001）**：无前置依赖，最先执行以初始化 `skills/logging/` 目录。
- **Phase 2（Foundational：T002–T004）**：依赖 T001 完成；T002/T003/T004 互不冲突，可并行执行。
- **Phase 3–5（US1 T005、US2 T006–T011、US3 T012–T013）**：均依赖 Phase 2 完成；其中 T005 与 T006–T013 均操作不同文件，可高并发编写；`validate --strict` 链接存在性检查需待 T005–T013 全部完成后统一核验。
- **Phase 6（US4：T014–T017）**：T014、T016、T017 可与 Phase 3–5 并行；T015（回归测试）可并行编写并在 T005–T014 完成后运行通过。
- **Phase 7（Final Verification：T018）**：依赖 T001–T017 全部完成。

### Parallel Execution Examples

```text
# Phase 2 并行批次：
T002 (skills/logging/package.json) || T003 (skills/logging/CHANGELOG.md) || T004 (skills/logging/agents/openai.yaml)

# Phase 3–5 核心内容并行批次：
T005 (SKILL.md) || T006 (core-standards.md) || T007 (security-privacy.md) || T008 (maturity-and-gates.md)
T009 (selection-matrix.md) || T010 (workflows-readonly.md) || T011 (workflows-delivery.md) || T012 (registry.json) || T013 (nodejs-typescript.md)

# Phase 6 评估、测试与文档并行批次：
T014 (evals.json) || T015 (logging-skill-compat.test.ts) || T016 (ADR 0007/0008 转正) || T017 (architecture/README/roadmap 同步)
```

### Implementation Strategy

- **MVP-First（Feature `014` 整体即 v0.1.0 最小可用核心）**：完成 T001–T018 后，`skills/logging/` 即可在 Codex、Claude Code、Google Antigravity 独立安装使用，承担全部只读盘点/审计/设计/选型/排障以及 Node.js/TS 应用日志初始化与增量改造；
- **严格范围边界**：不提前实现 Feature `015`（GLA 部署资产、反代模板、3 个 `.mjs` 脚本），确保 `014` 保持纯净、轻量且 100% 通过严格静态校验。
