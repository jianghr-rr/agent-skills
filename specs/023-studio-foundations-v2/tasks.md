# Tasks: Skill Studio 核心基础管理模块完善与通俗化体验升级

**Input**: Design documents from `/specs/023-studio-foundations-v2/`

**Prerequisites**: [plan.md](./plan.md) (required), [spec.md](./spec.md) (required for user stories), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/engine-cli-and-ipc-contract.md](./contracts/engine-cli-and-ipc-contract.md), [quickstart.md](./quickstart.md)

**Tests**: 包含 Tier 1（引擎与 CLI 双端一致性单测）、Tier 2（分享 `.zip` 零隐私导出与配套“技能管家”严格独立校验）、Tier 3（`evals/skill-studio-assistant/evals.json` 基线校验）及 Playwright Electron 桌面端到端验收（`e2e-13-foundations-v2.spec.ts` 与存量 `e2e-01..12` 回归）。

**Organization**: 任务按用户故事（`US1`～`US8`）与共享契约基础设施分层编排，确保每个故事可独立验证。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（涉及不同文件，且不依赖尚未完成的前置任务）
- **[Story]**: 归属的用户故事标签（`[US1]`～`[US8]`；Setup、Foundational 与 Polish 阶段不带故事标签）
- 每条任务均指明精确仓库相对文件路径及数据契约约束

---

## Phase 1: Setup & Shared Contracts (`@skill-studio/shared`)

**Purpose**: 扩展跨端 ULID 主键、共享领域 Zod 契约与 Desktop IPC / CLI 通道签名

- [X] T001 Extend `ID_PREFIXES` with `"prs"` (`PresetId = prs_${string}`, `createPresetId`, `PresetIdSchema`) in `packages/shared/src/ids.ts`
- [X] T002 Extend domain schemas in `packages/shared/src/schemas/domain.ts` with `SkillAuditTierSchema` (`"fatal" | "security" | "compat"`), `SkillAuditReportSchema` (`highestLevel: "pass" | "compat" | "security" | "fatal"`), `NativeTemplateIdSchema` (`"guidance" | "scaffold" | "automation"`), `SkillPresetSchema` (`name` 1..80 chars trimmed, `description` <= 240 chars, `items` 1..100 unique `assetId` and unique `skillName`), `PresetsFileSchema`, `AssetStructuredOverviewSchema`, optional `AssetManifestEntrySchema.securityRiskAcknowledgedAt` (restricted to `kind === "external"`), and `DOCTOR_ISSUE_CATEGORIES` `"skill-security-or-integrity-risk"`
- [X] T003 Register new IPC channels (`dialog:pickFile`, `dialog:saveFile`, `audit:run`, `editor:createEntry`, `editor:renameEntry`, `editor:deleteEntry`, `preset:list`, `preset:save`, `preset:delete`, `preset:planEnablement`, `preset:executeEnablement`, `share:exportZip`, `share:planImport`, `share:executeImport`, `assistant:installToLibrary`) in `packages/shared/src/ipc-channels.ts` and define/extend Zod request schemas in `packages/shared/src/schemas/ipc-and-cli.ts`

---

## Phase 2: Foundational Engine Infrastructure (`@skill-studio/engine`)

**Purpose**: 构建多个用户故事共同依赖的 L1 清单存储扩展、纯 Node ZIP 安全读写器与三档安全质量体检底座

**⚠️ CRITICAL**: 所有用户故事在进入业务与桌面实现前依赖本阶段就绪

- [X] T004 [P] Add `PRESETS_FILENAME = "presets.json"` atomic read/write helpers (`readPresetsFile`, `writePresetsFile`) in `packages/engine/src/storage/library-manifest-store.ts` and include `presets.json` in L4 offline backup export/restore in `packages/engine/src/backup/backup-restore-service.ts`
- [X] T005 [P] Implement zero-dependency pure Node.js (`node:zlib`) PKZIP archive writer and hardened reader (`createZipArchiveBuffer`, `writeZipArchiveSync`, `extractZipArchiveSafeSync` rejecting `..`, absolute paths, Unix symlink mode `0o120000`, `> 2000` files, or `> 50 MiB` uncompressed payload) in `packages/engine/src/lib/zip-archive.ts`
- [X] T006 [P] Implement 3-tier dual-track skill safety and quality audit engine (`auditSkillDirectory`, `auditLibraryAsset` covering `fatal` missing/corrupt `SKILL.md` & escaping symlinks/paths, `security` secrets/remote-pipe-exec/`shell: true`/exfiltration, and `compat` broken links/single-host syntax/oversized body/external script imports) in `packages/engine/src/diagnostics/skill-audit-service.ts` and export new modules from `packages/engine/src/index.ts`

**Checkpoint**: 共享契约、L1 `presets.json`、安全 ZIP 库与三档体检底座就绪

---

## Phase 3: User Story 1 - 通俗易懂的界面语言、折叠技术详情与精准目录扫描 (Priority: P1) 🎯 MVP

**Goal**: 过滤工具技能目录顶层零散普通文件误报，交付默认收起的“查看技术详情”通用组件，并将桌面端与 CLI 默认文本输出全面切换为通俗自然中文（零裸露内部黑话与默认 ULID 标题拼接）

**Independent Test**: 在工具目录顶层放置 `ROUTING.md` 普通文件并存在同名多变体技能的沙箱中运行 `scan`、`doctor` 与桌面应用，验证 `ROUTING.md` 不被误报为外部技能、主视图无指定内部黑话、展开“查看技术详情”可查看并复制路径/摘要/ID。

### Implementation for User Story 1

- [X] T007 [P] [US1] Update `scanInstallations` in `packages/engine/src/hosts/host-scanner.ts` to ignore top-level non-symlink regular files in host `skills` directories (`FR-003`), while keeping exact `installPath` regular-file collision blocking in `packages/engine/src/lifecycle/enablement-service.ts`
- [X] T008 [P] [US1] Create reusable collapsed-by-default `TechnicalDetailsDisclosure` component (`查看技术详情` / `收起技术详情` with monospace path, SHA-256, and asset ID copy action) in `apps/desktop/src/renderer/components/TechnicalDetailsDisclosure.tsx` and supporting styles in `apps/desktop/src/renderer/styles/studio.css`
- [X] T009 [US1] Humanize user-facing Chinese copy across CLI formatters/help (`packages/cli/src/runner.ts` and `packages/cli/src/commands/*.ts`, preserving `--json` payload fields) and across desktop views/modals (`apps/desktop/src/renderer/App.tsx`, `OverviewView.tsx`, `UpdatesView.tsx`, `WorkflowsView.tsx`, `SettingsView.tsx`, `DoctorView.tsx`, `EnablementPlanModal.tsx`, `ExternalAdoptModal.tsx`) removing raw jargon (`幂等跳过`, `实际底层物理操作数`, `底层物理写入数`, `一步原子切换`, `悬空软链接`) and tucking technical paths/IDs into `TechnicalDetailsDisclosure`

**Checkpoint**: User Story 1 通俗化语言体系、折叠技术详情与精准目录扫描就绪

---

## Phase 4: User Story 2 - 入库与保存正式版前的三档安全与质量体检护栏 (Priority: P1)

**Goal**: 将三档安全与质量体检贯穿外部收藏、外部导入/接管、个人保存正式版、健康检查与 `skill-studio audit` CLI

**Independent Test**: 使用含 `fatal` 越界软链、`security` 硬编码密钥/远程管道执行及 `compat` 单工具变量的技能样本测试外部收藏与自研保存正式版，核验阻断、勾选风险确认只读挂红标及温和提示行为。

### Implementation for User Story 2

- [X] T010 [US2] Integrate `auditSkillDirectory` gates into external collection (`packages/engine/src/lifecycle/collect-service.ts`), external copy/adopt (`packages/engine/src/external/import-adopt-service.ts`), native snapshot publishing (`packages/engine/src/authoring/snapshot-service.ts`), and health doctor category `"skill-security-or-integrity-risk"` (`packages/engine/src/diagnostics/doctor-service.ts`)
- [X] T011 [P] [US2] Implement `skill-studio audit` CLI command in `packages/cli/src/commands/audit.ts`, extend `collect` (`--acknowledge-security-risks`) and `snapshot publish` (`--allow-compat-warnings`) in `packages/cli/src/commands/collect.ts` and `packages/cli/src/commands/snapshot.ts`, and register `audit` in `packages/cli/src/index.ts`
- [X] T012 [US2] Wire `audit:run` and extended `collect` / `external` / `snapshot:publish` IPC handlers in `apps/desktop/src/main/ipc/foundations-v2-handlers.ts`, `us2-source-enable-handlers.ts`, `us4-authoring-handlers.ts`, `us5-external-handlers.ts`, and surface security risk confirmation checkboxes & red risk badges in `apps/desktop/src/renderer/views/SourcesView.tsx`, `DoctorView.tsx`, and `ExternalAdoptModal.tsx`

**Checkpoint**: User Story 2 双轨三档安全与质量体检在引擎、CLI 与桌面端全链路闭环

---

## Phase 5: User Story 3 - 详情页与工具矩阵原位智能分级开关及工具安装提示 (Priority: P1)

**Goal**: 实现本机三大工具只读安装检测温和提示，并在技能库详情与工具矩阵提供原位一键开关（零冲突零连带即时生效，有连带/替换/风险自动弹窗确认）

**Independent Test**: 在沙箱中测试全局独立目录工具原位点击直开/直关（1 次点击即生效），测试项目级共享目录或带风险标记技能点击弹出确认框，核验未创建配置根目录的工具显示“暂未检测到此工具（仍可提前配置）”且开关可用。

### Implementation for User Story 3

- [X] T013 [US3] Implement read-only host presence detection (`detectedOnMachine`, `statusHint`) in `packages/engine/src/hosts/host-registry.ts` and deterministic `requiresConfirmation` / `confirmationReasons` evaluation in `packages/engine/src/lifecycle/enablement-service.ts`
- [X] T014 [US3] Add in-place smart toggle controls and gentle uninstalled-host hints to `apps/desktop/src/renderer/views/AgentsView.tsx` and skill detail header (`apps/desktop/src/renderer/components/SkillOverviewCard.tsx` / `LibraryView.tsx`), chaining `enablement:plan -> enablement:execute` automatically when `requiresConfirmation === false` and opening `EnablementPlanModal` otherwise

**Checkpoint**: User Story 3 原位智能分级开关与工具安装提示就绪

---

## Phase 6: User Story 4 - 随技能库保存的“常用组合”与增量套用/批量关闭 (Priority: P1)

**Goal**: 实现保存于 L1 `presets.json` 的“常用组合”增删改、增量合并开启（不误关项目原有其他技能、明示已删除缺失成员）与批量关闭

**Independent Test**: 创建包含 3 个技能的常用组合，对已单独开启第 4 个技能的项目执行套用，验证第 4 项保留且 3 项开启；删除库内 1 项后再套用验证缺失提示；跨环境重开该库验证组合仍在。

### Implementation for User Story 4

- [X] T015 [US4] Implement `listPresets`, `savePreset`, `deletePreset`, `planPresetEnablement` (additive apply + missing-member reporting), and `executePresetEnablement` in `packages/engine/src/lifecycle/preset-service.ts`
- [X] T016 [P] [US4] Implement `skill-studio preset <list|save|delete|enable|disable>` CLI command in `packages/cli/src/commands/preset.ts` and register in `packages/cli/src/index.ts`
- [X] T017 [US4] Wire `preset:*` IPC handlers in `apps/desktop/src/main/ipc/foundations-v2-handlers.ts` and build `PresetManagerPanel` (create/edit/delete preset, one-click additive apply & batch disable preview dialog) in `apps/desktop/src/renderer/components/PresetManagerPanel.tsx` integrated into `apps/desktop/src/renderer/views/AgentsView.tsx`

**Checkpoint**: User Story 4 便携式常用组合在引擎、CLI、备份恢复与桌面端闭环

---

## Phase 7: User Story 5 & User Story 6 - 技能说明书概览卡、完整排版阅读、中文模板与草稿文件树 CRUD (Priority: P2)

**Goal**: 交付顶部通俗概览卡、支持表格/代码块/章节大纲的 Markdown 渲染器、3 类中文新建模板以及草稿目录内文本文件/子文件夹新建、改名与删除

**Independent Test**: 使用 3 类中文模板分别新建技能验证零警告通过体检；选中含表格与代码块的技能核验概览卡与章节大纲渲染；在已发布正式版的技能草稿树内增删改名辅助文件，验证正式版快照零变化且根 `SKILL.md` 删除/越界路径被拦截。

### Implementation for User Story 5 & User Story 6

- [X] T018 [US5] Implement `buildAssetStructuredOverview` in `packages/engine/src/authoring/editor-service.ts` and attach `overview` to `getAssetDetail` in `packages/engine/src/authoring/personal-knowledge-service.ts`
- [X] T019 [US6] Add 3 Chinese starter templates (`"guidance" | "scaffold" | "automation"`) to `createNativeAsset` in `packages/engine/src/authoring/snapshot-service.ts` (and `--template` flag in `packages/cli/src/commands/asset.ts`), plus `createAssetDraftEntry`, `renameAssetDraftEntry`, and `deleteAssetDraftEntry` in `packages/engine/src/authoring/editor-service.ts`
- [X] T020 [P] [US5] Create zero-dependency `MarkdownRenderer` (GFM tables, fenced code blocks, blockquotes, lists, inline code, and clickable heading TOC) in `apps/desktop/src/renderer/components/MarkdownRenderer.tsx` and `SkillOverviewCard` in `apps/desktop/src/renderer/components/SkillOverviewCard.tsx`
- [X] T021 [US6] Wire `editor:createEntry`, `editor:renameEntry`, `editor:deleteEntry` IPC handlers in `apps/desktop/src/main/ipc/foundations-v2-handlers.ts`, add template selector to `apps/desktop/src/renderer/views/LibraryView.tsx`, and upgrade `apps/desktop/src/renderer/components/SkillEditorPanel.tsx` with `MarkdownRenderer`, file-tree create/rename/delete actions, and pre-publish audit feedback

**Checkpoint**: User Story 5 与 User Story 6 结构化阅读与轻量中文创作台闭环

---

## Phase 8: User Story 7 - 去隐私标准 `.zip` 分享导出与安全只入库清单导入 (Priority: P2)

**Goal**: 支持单技能或按常用组合导出零私人备注的标准 `.zip` 分享包，以及经过三档安全体检、只入库不自动开启的 `.zip` 与 `skills-lock.json` 导入

**Independent Test**: 给技能写入私人备注与标签后导出 `.zip` 并解压断言零隐私泄露且通过严格校验；导入标准 `.zip`、含 `../` 恶意 `.zip` 与本地/Git `skills-lock.json`，断言恶意包被拒、合法包只入技能库且工具目录零新增软链。

### Implementation for User Story 7

- [X] T022 [US7] Implement `exportShareArchive`, `planImportPackageOrLock`, and `executeImportPackageOrLock` (supporting `.zip` and `skills-lock.json` v1/v2 with 3-tier audit and 0 auto-enablement) in `packages/engine/src/sharing/share-import-service.ts`
- [X] T023 [P] [US7] Implement `skill-studio share <export|import>` CLI command in `packages/cli/src/commands/share.ts` and register in `packages/cli/src/index.ts`
- [X] T024 [US7] Wire `dialog:pickFile`, `dialog:saveFile`, `share:exportZip`, `share:planImport`, `share:executeImport` IPC handlers in `apps/desktop/src/main/ipc/foundations-v2-handlers.ts` (and `ipc-router.ts`), and build `ShareImportModal` / export actions in `apps/desktop/src/renderer/components/ShareImportModal.tsx`, `LibraryView.tsx`, `SourcesView.tsx`, and `PresetManagerPanel.tsx`

**Checkpoint**: User Story 7 去隐私分享导出与安全包/清单导入闭环

---

## Phase 9: User Story 8 - 对话窗内配套“技能管家”助手安全联动 (Priority: P2)

**Goal**: 内置跨三端可移植的 `skill-studio-assistant` 自管理技能与一键入库能力，确立“只读直答、开关必先预览确认、高危删除/接管硬拒绝”行为契约与评估基线

**Independent Test**: 调用 `installAssistantSkillToLibrary` / `skill-studio assistant install` 将“技能管家”同步至隔离库，在脱离本仓的空目录对其执行 `validateSkills({ strict: true })` 与 `auditSkillDirectory` 断言 0 错误 0 警告，并校验 `evals/skill-studio-assistant/evals.json` 正反例与红线覆盖。

### Implementation for User Story 8

- [X] T025 [US8] Implement built-in portable companion skill bundle and installer (`materializeAssistantSkillPackage`, `installAssistantSkillToLibrary`) in `packages/engine/src/assistant/assistant-skill-service.ts` and create Tier 3 behavioral evaluation suite in `evals/skill-studio-assistant/evals.json`
- [X] T026 [P] [US8] Implement `skill-studio assistant install` CLI command in `packages/cli/src/commands/assistant.ts` (registered in `packages/cli/src/index.ts`) and wire `assistant:installToLibrary` IPC handler + 1-click install card in `apps/desktop/src/renderer/views/OverviewView.tsx` and `SettingsView.tsx`

**Checkpoint**: User Story 8 配套“技能管家”内置安装与评估基线就绪

---

## Phase 10: Comprehensive Testing, Regression Alignment & Polish

**Purpose**: 补齐分层自动化测试（Tier 1 / Tier 2 / Tier 3 / Electron E2E）、对齐存量端到端可见文案断言并跑通全仓门禁

- [X] T027 [P] Add Tier 1 engine unit tests covering 3-tier audit rules, top-level loose file filtering, presets additive apply/missing items/backup, smart toggle `requiresConfirmation`, 3 templates, draft file-tree CRUD, and ZIP/lock import-export in `tests/studio-engine/foundations-v2-engine.test.ts`
- [X] T028 [P] Add CLI parity & `--json` backward-compatibility integration tests for `audit`, `preset`, `share`, `assistant`, and humanized text output in `tests/studio-cli/foundations-v2-cli-parity.test.ts`
- [X] T029 [P] Add Tier 2 standalone portability & privacy-stripping verification for exported `.zip` archives and `skill-studio-assistant` (`validateSkills({ strict: true })`) plus Tier 3 `evals/skill-studio-assistant/evals.json` schema validation in `tests/studio-export/share-and-assistant-portability.test.ts`
- [X] T030 Align visible Chinese copy assertions in existing Playwright Electron suites (`tests/studio-e2e/e2e-01`..`e2e-12`) where raw jargon was replaced, and add end-to-end journey suite `tests/studio-e2e/e2e-13-foundations-v2.spec.ts` covering humanized copy/disclosure, 3-tier audit risk gating, in-place 1-click vs modal toggle, presets additive apply, overview/Markdown/file-tree CRUD, `.zip` share/import, and 1-click assistant install
- [X] T031 Update documentation index in `README.md` and `docs/roadmap.md` to record Feature `022` & `023` deliverables and honest verification status
- [X] T032 Run full repository verification (`pnpm verify`) and isolated Playwright Electron E2E regression (`pnpm test:e2e`) confirming 100% pass rate and zero real-HOME directory mutations

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Shared Contracts)**: 无前置依赖，最先执行（`T001` → `T002` → `T003`）
- **Phase 2 (Foundational Engine)**: 依赖 Phase 1 完成（`T004`、`T005`、`T006` 互不冲突可并行）
- **Phase 3–9 (User Stories `US1`～`US8`)**: 依赖 Phase 2 完成：
  - 先完成引擎服务层（`T007`、`T010`、`T013`、`T015`、`T018`、`T019`、`T022`、`T025`），再并推 CLI 子命令（`T011`、`T016`、`T023`、`T026`）与桌面端 IPC + React 视图（`T008`、`T009`、`T012`、`T014`、`T017`、`T020`、`T021`、`T024`）
- **Phase 10 (Testing & Polish)**: 依赖 Phase 3–9 完成（`T027`、`T028`、`T029` 可并行，随后执行 `T030`、`T031`、`T032`）

### Parallel Opportunities

- Phase 2 中 `T004`（`presets.json` 存储与备份）、`T005`（纯 Node ZIP 安全读写器）、`T006`（三档安全与质量体检引擎）位于独立文件，可并行编写；
- 所有新增 CLI 子命令文件（`audit.ts`、`preset.ts`、`share.ts`、`assistant.ts`）彼此独立，可批量并行落地；
- 新增独立桌面组件（`TechnicalDetailsDisclosure.tsx`、`MarkdownRenderer.tsx`、`SkillOverviewCard.tsx`、`PresetManagerPanel.tsx`、`ShareImportModal.tsx`）彼此解耦，可并行构建后接入主视图。

## Implementation Strategy

1. **契约与引擎先行（Shared + Engine + CLI）**：一次性夯实 `shared` Schema、引擎 5 大核心服务与 CLI 命令，先用 Vitest 跑通 Tier 1 / Tier 2 / Tier 3 确定性验证，确保领域规则 100% 稳固；
2. **桌面组件与通俗化视图集成（Desktop Main IPC + Renderer）**：构建 5 个独立高复用 UI 组件，再统一升级 8 个视图与弹窗的通俗中文文案与交互流；
3. **全栈回归验收**：执行 `pnpm verify` 与全量隔离沙箱 `pnpm test:e2e`（`E2E-01`～`E2E-13`），确保新老能力零回归。
