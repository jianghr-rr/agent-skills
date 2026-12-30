---

description: "Executable, dependency-ordered task list for Feature 021: Skill Studio — 本地优先的个人 Agent Skill 资产管理平台"
---

# Tasks: Skill Studio — 本地优先的个人 Agent Skill 资产管理平台 (`021-skill-studio`)

**Input**: Design documents from `/specs/021-skill-studio/`  
**Prerequisites**: [plan.md](plan.md) (required), [spec.md](spec.md) (required for user stories), [research.md](research.md), [data-model.md](data-model.md), [contracts/cli-contract.md](contracts/cli-contract.md), [contracts/desktop-ipc-and-ui-contract.md](contracts/desktop-ipc-and-ui-contract.md), [contracts/storage-and-backup-formats.md](contracts/storage-and-backup-formats.md), [quickstart.md](quickstart.md)

**Tests**: 本特性规格（`FR-023`、`SC-001`～`SC-006`）与 PRD 第 8 节明确要求覆盖隔离沙箱确定性规则测试（Tier 1）、导出标准 Skill 独立可用性测试（Tier 2）、跨入口一致性测试以及桌面应用可观察状态与文件系统端到端测试（`E2E-01`～`E2E-11`）；各用户故事阶段均按“先写失败隔离测试 → 再落实现”编排测试任务。

**Organization**: 任务严格按 `Setup` → `Foundational` → **Milestone 1 (`P1`: `US1` → `US2` → `US3`)** → **Milestone 2 (`P2`: `US4` → `US5` → `US6`)** → **Milestone 3 (`P3`: `US7` → `US8`)** → `Polish & Cross-Cutting Concerns` 组织，确保每个用户故事均可独立实现、独立测试、独立演示。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（操作不同文件、无未完成同波次前置依赖）
- **[Story]**: 归属的用户故事标签（`[US1]`～`[US8]`；仅用于 User Story 阶段，Setup / Foundational / Polish 阶段不加此标签）
- 每项任务均包含确切仓库相对文件路径及来自 `data-model.md` / `contracts/` 的逐字字段与状态约束

## Path Conventions

- **共享契约包**: `packages/shared/src/`
- **统一管理引擎**: `packages/engine/src/`
- **命令行入口**: `packages/cli/src/`
- **桌面应用（Electron + React 19）**: `apps/desktop/src/{main,preload,renderer}/`
- **自动化隔离测试**: `tests/{helpers,studio-engine,studio-cli,studio-export,studio-e2e}/`
- **过渡期原样保护**: `skills/*`、`src/*`、`evals/*`（在 `P1/P2` 验收通过并经用户确认迁移清单前保持 `pnpm verify` 零回归，`FR-026`）

---

## Phase 1: Setup（多包物理隔离工作区初始化与配套治理 ADR）

**Purpose**: 建立与存量 `skills/*` 物理隔离的 `packages/*` + `apps/desktop` 工作区骨架、隔离测试沙箱及宪章 `v2.0.0` 要求的配套 ADR

- [X] T001 更新 `pnpm-workspace.yaml`、`package.json`、`tsconfig.json`、`biome.json` 与 `vitest.config.ts`，将 `packages/*` 与 `apps/desktop` 纳入工作区并配置根级构建/测试脚本，同时保留存量 `skills/*` 与 `src/` 的既有 `pnpm verify` 校验链路零改动（对齐 `FR-026`）
- [X] T002 [P] 初始化共享契约包 `packages/shared/package.json`、`packages/shared/tsconfig.json` 与 `packages/shared/src/index.ts`（包名 `@skill-studio/shared`，`"type": "module"`，开启 `strict: true`、`noUncheckedIndexedAccess: true`、`isolatedModules: true`、`verbatimModuleSyntax: true`）
- [X] T003 [P] 初始化核心管理引擎包 `packages/engine/package.json`、`packages/engine/tsconfig.json` 与 `packages/engine/src/index.ts`（包名 `@skill-studio/engine`，限定 `engines.node: ">=22.13"`，依赖 `@skill-studio/shared`、`zod`、`yaml`，零 UI 框架耦合）
- [X] T004 [P] 初始化命令行包 `packages/cli/package.json`、`packages/cli/tsconfig.json` 与可执行入口 `packages/cli/src/bin.ts`（包名 `@skill-studio/cli`，声明 `bin: { "skill-studio": "./dist/bin.js" }`，仅依赖 `@skill-studio/engine` 与 `@skill-studio/shared`）
- [X] T005 [P] 初始化桌面应用包 `apps/desktop/package.json`、`apps/desktop/tsconfig.json`、`apps/desktop/electron.vite.config.ts`、`apps/desktop/electron-builder.yml` 与 Playwright Electron 配置 `playwright.electron.config.ts`（包名 `@skill-studio/desktop`，配置 macOS `.app` / `.dmg` 构建目标，主进程直接依赖 `@skill-studio/engine`；对齐 `FR-001`）
- [X] T006 [P] 新增配套治理决策记录 `docs/adr/0009-library-separation-and-four-layer-storage.md`、`docs/adr/0010-expanded-managed-targets-and-safe-adoption.md`、`docs/adr/0011-shared-node-engine-for-electron-and-cli.md`（保留 `docs/adr/0001-*.md` 至 `0008-*.md` 原文不删改，明确继承与局部替代条款），移除 `.specify/memory/constitution.md` 顶部临时 `Sync Impact Report` HTML 注释并更新 `docs/architecture.md` ADR 索引（对齐 `FR-027`）
- [X] T007 创建隔离沙箱测试夹具 `tests/helpers/studio-sandbox.ts`，封装临时目录生命周期与环境变量强制注入（`SKILL_STUDIO_HOME_DIR`、`SKILL_STUDIO_APPDATA_DIR`、`SKILL_STUDIO_KEYCHAIN_PROVIDER="memory"`），并在启动时断言目标路径绝不位于开发者真实 `os.homedir()` 宿主目录下（对齐 `FR-023`、`SC-006`）

---

## Phase 2: Foundational（跨端契约、四层存储底座、三端宿主适配与 IPC/CLI 基座）

**Purpose**: 完成所有用户故事共同依赖的领域 Schema、安全进程/原子文件原语、L1–L3 存储层、三端宿主路径注册表及 CLI/Electron 基础通信框架

**⚠️ CRITICAL**: 本阶段全部任务完成并通过基础单测前，不得开始任何 User Story 业务实现

- [X] T008 [P] 在 `packages/shared/src/ids.ts` 与 `packages/shared/src/errors.ts` 中实现带前缀 ULID 生成与格式校验器（严格限定 `lib_<ulid>`、`ast_<ulid>`、`src_<ulid>`、`snap_<ulid>`、`lck_<ulid>`）以及结构化领域错误类与 CLI 确定性退出码常量（`0` 成功、`1` 参数/校验错误、`2` 预检冲突/引用阻断、`3` 上游/恢复材料不可达、`4` 健康异常或 Git 合并冲突）
- [X] T009 [P] 在 `packages/shared/src/schemas/domain.ts` 中使用 Zod 实现全量领域数据契约并逐字固化 `data-model.md` 约束：`LibraryManifest`（`schemaVersion: "1.0"`、`libraryId: lib_<ulid>`、`name` 非空 `1–100` 字符、`createdAt` ISO-8601）、`AssetManifestEntry`（`assetId: ast_<ulid>` 独立主键、`skillName` `1–64` 位 `^[a-z0-9]+(?:-[a-z0-9]+)*$`、`kind` 枚举 `"native" | "adapted" | "external" | "composite"`、`authoringMode` 枚举 `"handwritten" | "visual" | "readonly"` 且 `external` 固定为 `"readonly"`、`sourceRef`、`activeStableSnapshotId` 可空、`updatePolicy` 枚举 `"standard" | "cautious" | "locked" | "paused" | "inherit"` 默认 `"inherit"`）、`SourceRecord`（`type` 枚举 `"github" | "local"`、`locator`、`defaultRef` 可选、`rootSubPath` 可选、`followed` 布尔值）、`ExternalCollectionLock`（`lockedCommitSha` 可空 `string | null`、`lockedTreeSha256` 必填 64 位十六进制 SHA-256）、`PersonalMetadata`（`zhName`/`purposeSummary`/`category`/`notesMarkdown` 可选、`tags` 字符串数组、`isArchived` 布尔默认 `false`）、`ReviewRecord`（`lastViewedAt`/`lastUpdatedAt`/`lastReviewedAt`/`lastVerifiedInvokedAt` 可空、`verifiedInvocationState` 枚举 `"verified" | "unknown"` 默认 `"unknown"`）、`HostEnablementEvaluation`（`hostId` 枚举 `"codex" | "claude" | "antigravity" | "agents"`、`scope` 枚举 `"global" | "project"`、`ownership` 枚举 `"managed-active-library" | "managed-other-library" | "external-symlink" | "external-directory" | "stale-managed-symlink" | "broken-external-symlink"`、`installState` `"not-installed" | "installed"`、`enableState` `"enabled" | "disabled" | "conflict"`、`hostLoadState` `"verified-loaded" | "shadowed" | "unknown"`）及 `UpdateCandidate`（`lastCheckStatus` `"up-to-date" | "update-available" | "local-modified" | "check-failed"`、`skippedTreeSha256`/`snoozedUntil` 可空）
- [X] T010 [P] 在 `packages/shared/src/schemas/ipc-and-cli.ts` 中定义 CLI 统一 JSON 输出信封 Schema（`{ ok, command, dryRun, activeLibraryId, data, warnings, errors }`）及桌面端全部 `plan* / execute*`（强制携带 `planDigest` 防现场状态漂移）IPC 通道载荷 Schema（对齐 `contracts/cli-contract.md` 与 `contracts/desktop-ipc-and-ui-contract.md`）
- [X] T011 [P] 在 `packages/engine/src/lib/exec.ts`、`packages/engine/src/lib/fs-atomic.ts` 与 `packages/engine/src/lib/tree-hash.ts` 中实现安全子进程执行器（强制 `execFile` 参数数组、显式 `shell: false`）、防路径穿越（拒绝 `..` 与越出根目录软链接）目录复制器、原子临时文件写入与软链切换器、确定性目录内容 `treeSha256` 计算器及跨进程写操作文件互斥锁
- [X] T012 在 `packages/engine/src/storage/sqlite-store.ts` 中基于 Node 内置 `node:sqlite`（`DatabaseSync`）实现 L3 本地个人数据库管理器与 Schema 初始化迁移（开启 `PRAGMA journal_mode = WAL;`、`PRAGMA foreign_keys = ON;`、`PRAGMA busy_timeout = 5000;`，创建 `registered_libraries` [含 `root_path` 唯一约束及 `WHERE is_active = 1` 全局唯一部分索引]、`registered_projects`、`personal_metadata`、`review_records`、`workflow_bindings`、`update_candidates`、`managed_link_hints`、`operation_logs` 及 `app_settings` 表）
- [X] T013 [P] 在 `packages/engine/src/storage/library-manifest-store.ts` 与 `packages/engine/src/storage/managed-store.ts` 中实现 L1 用户资产库四份纯文本清单（`skill-studio.library.json`、`sources.json`、`library-assets.json`、`collections.lock.json`）确定性键序读写器（首个同名源码路径 `skills/<skillName>`、后续同名变体路径 `variants/<assetId>/<skillName>`），以及 L2 `$SKILL_STUDIO_APPDATA_DIR/managed-store/` 下 `external/<assetId>/{revisions,current}`、`snapshots/<assetId>/{versions,current}` 与 `staging/<opId>` 管理原语
- [X] T014 [P] 在 `packages/engine/src/hosts/host-registry.ts` 中实现三端一等宿主与跨工具目录注册表（`codex` → `~/.codex/skills` & `<project>/.agents/skills`；`claude` → `~/.claude/skills` & `<project>/.claude/skills`；`antigravity` → `~/.gemini/config/skills` & `<project>/.agents/skills`；`agents` → `~/.agents/skills` & `<project>/.agents/skills`），提供同物理路径去重、`sharedHosts` 联动宿主计算及 Antigravity 全局目录遮蔽 `~/.agents/skills` 判定（严禁混同 Gemini CLI）
- [X] T015 在 `packages/engine/src/context.ts`、`packages/cli/src/runner.ts` 与 `packages/cli/src/formatters/output.ts` 中实现 `StudioEngineContext` 装配工厂（统一解析 `--library`、`--dry-run`、`--json` 及沙箱环境变量）、CLI 顶层参数分发与退出码处理器及人类可读表格/`--json` 信封格式化输出器
- [X] T016 在 `apps/desktop/src/main/index.ts`、`apps/desktop/src/main/ipc-router.ts`、`apps/desktop/src/preload/index.ts` 与 `apps/desktop/src/renderer/App.tsx` 中实现安全 Electron 主窗口（强制 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`）、Zod 校验 IPC 路由器、`window.skillStudio` 类型化桥接及八大导航页布局框架（`Overview`、`Library`、`Sources`、`Workflows`、`Updates`、`Agents`、`Doctor`、`Settings`）
- [X] T017 编写 `tests/studio-engine/foundation.test.ts` 验证 ULID/Schema 约束、L3 `is_active = 1` 单活动库唯一索引、L2 `current` 软链原子切换、三端物理目录去重与沙箱真实 `HOME` 零触碰断言

**Checkpoint**: 四层存储、三端宿主适配与 CLI/Desktop 共享引擎通信基座全部就绪

---

## Phase 3: User Story 1 - 资产库初始化、多宿主只读扫描发现与个人知识管理 (Priority: P1) 🎯 MVP

**Goal**: 让用户无需配置 Git、云账户或记忆命令即可通过桌面应用（及 CLI）创建/切换本地资产库，只读扫描全机宿主归属（含识别其他已登记库受管项），并维护不受上游升级覆盖的中文名称、标签、备注、定期回顾与归档（覆盖 `US-01`～`US-05`、`AC-01`～`AC-05`、`E2E-01`、`E2E-07`）

**Independent Test**: 在隔离沙箱预置非 Git 资产库目录及三类宿主安装样本（受管链接、外部链接、外部实体目录），验证初始化、多库切换、只读扫描零文件修改、中文备注搜索与回顾 `unknown` 标注及归档依赖检查

### Tests for User Story 1 ⚠️

- [X] T018 [P] [US1] 编写引擎与 CLI 隔离集成测试 `tests/studio-engine/us1-library-scan-knowledge.test.ts` 与 `tests/studio-cli/us1-cli.test.ts`，覆盖非 Git 目录建库、多登记库切换与 `"managed-other-library"` 识别、只读扫描零 mtime/inode 变更、中文元数据全文检索、无证据调用记录返回 `"unknown"`、归档与受管移除（含 `--disable` 与活跃启用/被引用阻断检查），以及 `1,000` 个合成资产规模下本地检索与宿主只读扫描 `< 500ms` 性能基准断言（验证先失败后实现；对齐 `AC-01`～`AC-05`、`FR-022`）

### Implementation for User Story 1

- [X] T019 [P] [US1] 在 `packages/engine/src/storage/library-service.ts` 中实现资产库初始化（`initLibrary`）、关联已有资产库（`openLibrary`）、已登记资产库列表（`listLibraries`）与唯一当前活动资产库切换（`switchActiveLibrary`），支持非 Git 普通目录与 Git 仓库目录（对齐 `AC-01`、`FR-003`）
- [X] T020 [P] [US1] 在 `packages/engine/src/hosts/host-scanner.ts` 中实现纯只读宿主与已登记项目扫描服务（`scanInstallations`），通过现场 `lstat + readlink + realpath` 精确输出 `"managed-active-library" | "managed-other-library" | "external-symlink" | "external-directory" | "stale-managed-symlink" | "broken-external-symlink"` 及宿主加载状态（无实证时固定为 `"unknown"`，遮蔽时标为 `"shadowed"`；对齐 `AC-02`、`FR-004`、`FR-024`）
- [X] T021 [US1] 在 `packages/engine/src/authoring/personal-knowledge-service.ts` 中实现基于 `assetId` 隔离存储的中文名称、用途、分类、标签、个人备注增删改查与中英文关键词搜索，定期回顾队列计算（默认 30 天可调阈值，区分 `collectedAt`、`lastViewedAt`、`lastUpdatedAt`、`lastReviewedAt` 与 `verifiedInvocationState: "unknown"`），以及归档/取消归档与受管资产移除（`planRemoveAsset` / `executeRemoveAsset`：归档默认保持原启用状态，勾选同时停用或请求移除资产时先执行宿主活跃启用与组合工作流反向引用检查，存在活跃启用或引用时返回退出码 `2` 并列出启用位置/引用方；对齐 `AC-03`～`AC-05`、`AC-21`、`FR-005`、`FR-018`）
- [X] T022 [P] [US1] 在 `packages/cli/src/commands/library.ts`、`packages/cli/src/commands/scan.ts` 与 `packages/cli/src/commands/asset.ts` 中实现 `library init|open|switch|list`、`scan`、`asset list|meta|review|archive|unarchive|remove` 命令及 `--json` / `--dry-run` 输出
- [X] T023 [US1] 在 `apps/desktop/src/main/ipc/us1-library-handlers.ts`、`apps/desktop/src/renderer/views/OverviewView.tsx` 与 `apps/desktop/src/renderer/views/LibraryView.tsx` 中实现首次启动创建/关联资产库引导、顶栏活动资产库切换器、概览统计与定期回顾清单卡片、技能库分类筛选/中文搜索/个人知识抽屉编辑及归档与受控移除（`asset:planRemove` / `asset:executeRemove`）交互
- [X] T024 [US1] 编写 Playwright Electron 端到端测试 `tests/studio-e2e/e2e-01-07-library-knowledge.spec.ts`，在隔离沙箱完整验收 `E2E-01`（首次启动 → 创建非 Git 资产库 → 只读扫描 → 查看归属）与 `E2E-07`（编辑中文备注与标签 → 搜索命中 → 回顾复核 → 归档保留内容）

**Checkpoint**: User Story 1 独立闭环完成，桌面端与 CLI 可作为最小个人资产盘点与知识库 MVP 运行

---

## Phase 4: User Story 2 - 来源关注订阅、按需收藏、同名资产并存与多宿主精细启停 (Priority: P1)

**Goal**: 打通 GitHub/本地来源添加、系统认证与钥匙串零落盘凭据读取、关注新增发现、部分勾选收藏（独立 `assetId` 允许同名并存）以及多宿主/项目级启停预览、共享物理目录联动去重与受管同名一步原子切换（覆盖 `US-06`～`US-10`、`AC-06`～`AC-10`、`E2E-02`）

**Independent Test**: 在隔离沙箱使用多 Skill 本地模拟仓库与模拟 GitHub 源，验证关注发现不自动收藏、部分收藏不改宿主目录、同名双资产入库、项目级 `codex + antigravity` 共享 `.agents/skills` 单次写入与联动提示、受管同名确认后一步原子切换及未接管外部同名冲突阻断

### Tests for User Story 2 ⚠️

- [X] T025 [P] [US2] 编写隔离集成测试 `tests/studio-engine/us2-sources-collect-enable.test.ts` 与 `tests/studio-cli/us2-cli.test.ts`，覆盖无效来源报错、关注新增发现与取关不影响已收藏项、部分收藏宿主零变更、同名资产并存、共享目录单次写入联动、受管同名 `--switch-conflict` 一步原子切换 vs 未接管外部冲突阻断（退出码 `2`）及零令牌落盘检查

### Implementation for User Story 2

- [X] T026 [P] [US2] 在 `packages/engine/src/sources/credential-provider.ts` 中实现零落盘 GitHub 认证凭据解析器（按“操作系统原生安全凭据库 [macOS `/usr/bin/security` / Electron `safeStorage` 或沙箱 `memory` 提供者] → 本机 `gh auth token` → 系统 `git` SSH/Credential Helper → 匿名访问”优先级运行，严禁将任何令牌写入 SQLite、JSON 配置或日志；对齐 `FR-006`）
- [X] T027 [P] [US2] 在 `packages/engine/src/sources/source-service.ts` 中实现 GitHub 仓库与本地目录来源解析、登记（`addSource`）、关注/取消关注（`setSourceFollowed`）与新增未收藏 Skill 发现刷新（`refreshSourceDiscoveries`，拒绝越界软链且绝不执行来源内任何脚本；对齐 `AC-06`、`AC-07`、`FR-006`）
- [X] T028 [US2] 在 `packages/engine/src/lifecycle/collect-service.ts` 中实现按需选择性收藏服务（`planCollect` / `executeCollect`）：为每个选中 Skill 分配独立 `ast_<ulid>`（允许与既有资产同名并存），在隔离 `staging/` 完成边界校验后落盘至 L2 `managed-store/external/<assetId>/revisions/<treeSha256>/<skillName>` 并切换 `current` 指针、更新 L1 `library-assets.json` 与 `collections.lock.json`，未请求启用时所有宿主目录保持 0 写入（对齐 `AC-08`、`AC-10`、`FR-002`、`FR-006`）
- [X] T029 [US2] 在 `packages/engine/src/lifecycle/enablement-service.ts` 中实现多宿主与项目级启停规划器与执行器（`planEnablement` / `executeEnablement` + 项目登记 `registerProject`）：对共享物理目录自动去重并返回 `sharedHosts` 联动影响列表；遇到同名占用时严格分流——若占用方为本平台另一受管同名资产且无活跃工作流精确绑定阻断，支持用户显式确认后一步原子切换软链；若占用方被活跃工作流绑定或属未接管外部资产/其他已登记库资产，阻止直接覆盖并返回冲突详情（对齐 `AC-09`、`AC-10`、`FR-007`）
- [X] T030 [P] [US2] 在 `packages/cli/src/commands/source.ts`、`packages/cli/src/commands/collect.ts` 与 `packages/cli/src/commands/enablement.ts` 中实现 `source add|list|refresh|unfollow`、`collect`、`project list|register|unregister`、`enable`（含 `--switch-conflict`、`--all-targets`、`--scope`、`--project`、`--dry-run`）与 `disable` 命令
- [X] T031 [US2] 在 `apps/desktop/src/main/ipc/us2-source-enable-handlers.ts`、`apps/desktop/src/renderer/views/SourcesView.tsx`、`apps/desktop/src/renderer/views/AgentsView.tsx` 与 `apps/desktop/src/renderer/components/EnablementPlanModal.tsx` 中实现来源添加与新发现列表、按需勾选收藏、宿主与项目启用状态矩阵（显式展示 `unknown` 加载态与其他库受管标签）及带共享目录联动和同名切换影响对比的确认弹窗
- [X] T032 [US2] 编写 Playwright Electron 端到端测试 `tests/studio-e2e/e2e-02-sources-lifecycle.spec.ts` 完整验收 `E2E-02`（添加来源 → 关注与勾选收藏 → 预览共享目录联动并启用 → 同名受管资产确认一步切换 → 停用保留收藏）

**Checkpoint**: User Stories 1 & 2 完成，打通“来源关注 → 收藏 → 多宿主安全启停”完整链路

---

## Phase 5: User Story 3 - 粒度化上游更新检查、四级更新策略、批量安全升级与单资产版本回退 (Priority: P1)

**Goal**: 实现多 Skill 同仓下的单资产子路径变更检测、文件差异对比、全局与单项四级更新策略（标准/谨慎/锁定/暂停 + 跳过版本/稍后处理）、应用运行期非阻塞异步检查（退出零驻留）、带本地修改保护与单项故障隔离的批量更新，以及单资产历史版本精确回退（覆盖 `US-13`～`US-16`、`AC-13`～`AC-16`、`E2E-03`、`E2E-10`）

**Independent Test**: 在隔离沙箱验证同仓无关 Skill 修改零误报、上游断连区分 `check-failed` 与 `up-to-date`、四级策略精确过滤、批量更新遇本地手改自动暂停且升级后个人中文备注 100% 保留、单项拉取失败不影响其余项及保留原可用版、单资产回退历史版本及恢复材料损坏阻断

### Tests for User Story 3 ⚠️

- [X] T033 [P] [US3] 编写隔离集成测试 `tests/studio-engine/us3-updates-rollback.test.ts` 与 `tests/studio-cli/us3-cli.test.ts`，覆盖同仓局部变更零误报、限流/断网 `check-failed` 分类、四级策略矩阵（`standard`/`cautious`/`locked`/`paused` + `inherit`）、本地受管文件篡改暂停、部分失败保留原版（退出码 `3`）、升级后中文备注零丢失及单资产历史回退与缺失材料阻断

### Implementation for User Story 3

- [X] T034 [P] [US3] 在 `packages/engine/src/lifecycle/update-checker.ts` 中实现单资产子路径粒度只读更新检查与文件级 Diff 生成器（比对上游目标 `skillSubPath` 子目录 `treeSha256` 与当前 `lockedTreeSha256`，同时校验本地 L2 受管目录是否发生未授权本地修改以标记 `"local-modified"`，上游不可达或限流时标记 `"check-failed"` 并保留原版本；对齐 `AC-13`、`FR-010`）
- [X] T035 [P] [US3] 在 `packages/engine/src/lifecycle/update-policy-service.ts` 中实现四级更新策略评估器（单项覆盖全局默认：`standard` 定期检查+提醒+批量+单更；`cautious` 排除批量；`locked` 定期检查+不主动提醒+排除批量+需解锁后单更；`paused` 停止检查与提醒+排除批量+手动检查后允许单更）以及跳过指定 `candidateTreeSha256` 与 `snoozedUntil` 延后提醒控制（对齐 `AC-14`、`FR-011`）
- [X] T036 [US3] 在 `packages/engine/src/lifecycle/update-applier.ts` 与 `packages/engine/src/lifecycle/rollback-service.ts` 中实现批量与单项原子升级器（`planUpdate` / `executeUpdate`：在 `staging/` 完成校验后写入 L2 新 `revisions/<treeSha256>` 并原子切换 `current` 指针与 L1 锁清单，保留历史版本目录、原宿主启用范围与 L3 个人中文元数据；本地修改项自动暂停；单项失败回滚该项且不中断其余项；汇总成功/跳过/失败/需人工处理及受影响工作流）和单资产历史版本回退器（`executeRollback`，恢复材料不可用或摘要不符时阻断报错，严禁静默替换为最新版；对齐 `AC-03`、`AC-15`、`AC-16`、`FR-012`、`FR-013`）
- [X] T037 [P] [US3] 在 `packages/cli/src/commands/update.ts` 与 `packages/cli/src/commands/rollback.ts` 中实现 `update check`、`update policy`、`update apply`（含 `--batch`、`--dry-run`）与 `rollback --to` 命令
- [X] T038 [US3] 在 `apps/desktop/src/main/scheduler.ts`、`apps/desktop/src/main/ipc/us3-update-handlers.ts`、`apps/desktop/src/renderer/views/UpdatesView.tsx` 与 `apps/desktop/src/renderer/components/FileDiffViewer.tsx` 中实现仅在应用启动（超期时）及窗口运行期间触发的非阻塞异步检查调度器（应用退出即销毁，零系统守护进程驻留）、更新中心列表、文件级差异对比视图、四级策略切换器、批量更新确认/结果面板与历史版本回退抽屉（对齐 `FR-011`）
- [X] T039 [US3] 编写 Playwright Electron 端到端测试 `tests/studio-e2e/e2e-03-10-updates-recovery.spec.ts` 完整验收 `E2E-03`（检查更新 → 查看文件差异 → 升级并验证中文备注保留 → 单项回退）与 `E2E-10`（模拟上游不可达、本地篡改冲突与中断后的原可用版本保护）

**Checkpoint**: **Milestone 1（`P1` · 核心资产管理闭环 MVP）全部完成并可独立交付验收**

---

## Phase 6: User Story 4 - 自研与改编资产的开发/稳定双态隔离及内置文档编辑维护 (Priority: P2)

**Goal**: 为自研与本地改编 Skill 提供开发源码与稳定快照的独立身份隔离（编辑开发源码不影响已启用稳定宿主，本地发布快照不自动提交 Git），并提供应用内文件树浏览、Markdown 编辑预览、差异对比、唤起外部编辑器及第三方原版只读保护与一键派生改编副本能力（覆盖 `US-17`、`US-22`、`AC-17`、`AC-22`、`E2E-05`）

**Independent Test**: 在隔离沙箱创建自研资产并发布稳定快照 `v0.1.0` 启用到全局宿主，持续修改开发源码验证宿主读取内容零变化且 Git 零自动提交；发布 `v0.2.0` 验证宿主立即生效并可回退 `v0.1.0`；验证第三方原版拒绝直接写入但可一键派生独立 `ast_<ulid>` 的 `adapted` 副本

### Tests for User Story 4 ⚠️

- [X] T040 [P] [US4] 编写隔离集成测试 `tests/studio-engine/us4-snapshots-editor.test.ts` 与 `tests/studio-cli/us4-cli.test.ts`，覆盖开发态编辑期间稳定态 0% 内容漂移、测试项目作用域显式启用 `dev` 模式实时联调、发布稳定快照零 Git 提交、历史稳定快照回退与保留上限保护、第三方 `readonly` 拒写及派生 `adapted` 独立副本

### Implementation for User Story 4

- [X] T041 [P] [US4] 在 `packages/engine/src/authoring/snapshot-service.ts` 中实现自研/改编资产创建、稳定快照冻结发布（`publishStableSnapshot`：复制当前开发源码树至 L2 `snapshots/<assetId>/versions/<snapId>/<skillName>`、校验 `SKILL.md` 结构合法性、原子切换 `snapshots/<assetId>/current` 指针并更新 L1 `activeStableSnapshotId`，绝不调用 `git commit/push`）、历史快照列表与保留策略清理预览（永久保留当前生效与被锁定快照，未引用快照默认保留最近 20 个可调；对齐 `AC-17`、`FR-014`）
- [X] T042 [P] [US4] 在 `packages/engine/src/authoring/editor-service.ts` 中实现按 `authoringMode` 分级的文件树读取、文本/Markdown 读取保存（对 `kind === "external"` 或未接管外部资产强制只读拦截）、开发源码对比当前稳定快照 Diff、通过 `execFile` 安全唤起用户指定外部编辑器，以及基于第三方只读资产一键派生具有新 `ast_<ulid>` 与上游溯源信息的本地改编副本（`forkToAdaptedAsset`，首个同名落盘 `skills/<name>`、重名落盘 `variants/<assetId>/<name>`；对齐 `AC-22`、`FR-015`）
- [X] T043 [P] [US4] 在 `packages/cli/src/commands/snapshot.ts` 中实现 `asset create <skill-name>`、`asset fork <asset-id>`、`snapshot publish` 与 `snapshot list` 命令行入口（对齐 `contracts/cli-contract.md`）
- [X] T044 [US4] 在 `apps/desktop/src/main/ipc/us4-authoring-handlers.ts` 与 `apps/desktop/src/renderer/components/SkillEditorPanel.tsx` 中实现新建自研资产（`asset:createNative`）、资产文件树浏览器、内置 Markdown 编辑器与实时预览、开发态 vs 稳定快照差异视图、外部编辑器唤起按钮、只读原版横幅与“创建本地改编副本”（`asset:forkAdapted`）动作及“发布稳定快照”弹窗
- [X] T045 [US4] 编写 Playwright Electron 端到端测试 `tests/studio-e2e/e2e-05-native-snapshots.spec.ts` 完整验收 `E2E-05`（新建/编辑自研源码 → 验证稳定宿主不受未发布改动影响 → 发布稳定快照生效 → 第三方只读资产派生本地改编副本）

**Checkpoint**: User Story 4 完成，自研与本地改编作者可在不影响日常稳定使用的前提下安全迭代源码

---

## Phase 7: User Story 5 - 存量外部安装的来源可信度核验、无损副本导入与显式安全接管 (Priority: P2)

**Goal**: 让存量用户在不破坏既有环境的前提下查看外部已安装 Skill 的来源证据与三档可信度（仅名称相同绝不视为已确认）、对已核实来源执行只读上游检查，并支持“导入为独立副本（原安装不变）”或“审阅迁移计划后可回滚原地接管（本地修改默认保留为改编资产，受保护或不可安全解除项立即阻断）”（覆盖 `US-11`、`US-12`、`AC-11`、`AC-12`、`E2E-04`）

**Independent Test**: 在隔离沙箱构造四类外部样本（带 Git/锁文件证据目录、仅同名无证据目录、含本地修改目录、`speckit-*` 受保护工具目录），分别验证可信度分级、只读更新检查零副作用、`import` 原现场不变、`adopt` 默认转 `adapted` 并原子替换软链、中途注入故障 100% 还原原目录及 `speckit-*` 硬阻断

### Tests for User Story 5 ⚠️

- [X] T046 [P] [US5] 编写隔离集成测试 `tests/studio-engine/us5-external-import-adopt.test.ts` 与 `tests/studio-cli/us5-cli.test.ts`，覆盖 `"verified" | "probable" | "unverified"` 可信度判定（仅同名固定为 `"unverified"`）、已核实外部项只读更新检查零改动、`import` 独立副本、`adopt` 本地修改默认转 `adapted`、`speckit-*` 与不可解除项 `"blocked-*"` 拒接管（退出码 `2`）及模拟接管异常时的 `staging/adopt-rollback` 100% 现场还原

### Implementation for User Story 5

- [X] T047 [P] [US5] 在 `packages/engine/src/external/provenance-analyzer.ts` 中实现外部安装来源证据提取与三档可信度评估器（输出 `provenanceConfidence`: `"verified" | "probable" | "unverified"` 与 `adoptableStatus`: `"eligible" | "blocked-protected" | "blocked-unmanaged-owner" | "blocked-unknown-origin"`；对 `.agents/skills/speckit-*`、`.claude/skills/speckit-*` 及系统路径强制标记 `"blocked-protected"`；仅名称匹配固定为 `"unverified"`）及用户授权后的只读上游更新检查（对齐 `AC-11`、`FR-008`、`FR-027`）
- [X] T048 [US5] 在 `packages/engine/src/external/import-adopt-service.ts` 中实现无损副本导入（`importExternalCopy`：分配新 `ast_<ulid>` 入库，原宿主外部文件/软链零改动）与两阶段可回滚显式接管（`planAdopt` / `executeAdopt`：校验 `adoptableStatus === "eligible"` 与 `planDigest` → 完整备份原宿主目标至 `staging/adopt-rollback/<opId>` → 检测到本地修改默认落盘为 `adapted` 资产并生成初始稳定快照 → 原子替换原宿主路径为受管软链接并核验 `realpath` → 任一步失败自动从备份完整恢复原宿主目标；对齐 `AC-12`、`FR-009`）
- [X] T049 [P] [US5] 在 `packages/cli/src/commands/external.ts` 中实现 `external inspect [--check-upstream]`、`external import [--dry-run]` 与 `external adopt [--confirm-plan] [--dry-run]` 命令
- [X] T050 [US5] 在 `apps/desktop/src/main/ipc/us5-external-handlers.ts` 与 `apps/desktop/src/renderer/components/ExternalAdoptModal.tsx`（挂载于 `LibraryView.tsx` 外部安装分栏与 `DoctorView.tsx`）中实现来源证据可信度徽标、授权只读检查更新按钮、一键导入独立副本及多步迁移计划预览确认接管弹窗
- [X] T051 [US5] 编写 Playwright Electron 端到端测试 `tests/studio-e2e/e2e-04-external-migration.spec.ts` 完整验收 `E2E-04`（发现外部安装与可信度核验 → 导入独立副本保留原安装 → 审阅迁移计划并显式接管含本地修改资产为改编版）

**Checkpoint**: User Story 5 完成，存量历史安装具备安全无损纳管闭环

---

## Phase 8: User Story 6 - 环境健康诊断、无凭据离线备份恢复与 CLI 跨入口一致性 (Priority: P2)

**Goal**: 提供默认只读的六类环境与依赖健康检查（`Doctor`），支持按版本锁恢复、快照回退及零认证凭据的离线完整/单项备份恢复（换机强制重确认宿主、损坏备份零覆盖），并闭环验证桌面应用与 CLI 跨入口 100% 判定一致与双向状态同步（覆盖 `US-24`、`US-25`、`US-27`、`AC-24`、`AC-25`、`AC-27`、`E2E-08`、`E2E-09`）

**Independent Test**: 在隔离沙箱构造六类健康异常验证只读报告准确性；导出备份包验证 0 凭据并在全新断网沙箱离线恢复全部资产与中文备注（宿主重确认前 0 写入），注入损坏包验证拒写；交叉执行 CLI 变更与桌面刷新验证完全一致

### Tests for User Story 6 ⚠️

- [X] T052 [P] [US6] 编写隔离集成测试 `tests/studio-engine/us6-doctor-backup.test.ts` 与跨入口一致性专项测试 `tests/studio-cli/us6-cross-entry-parity.test.ts`，覆盖六类健康异常只读分类、备份导出 URL 凭据剥离与敏感令牌拦截、断网沙箱全量/单项离线恢复、按锁精确恢复禁升最新版、损坏备份包 SHA-256 失败零覆盖、换机宿主重确认前零写入，以及相同初始状态下 Engine IPC 处理器与 CLI 命令的归属/冲突/依赖输出 100% 一致

### Implementation for User Story 6

- [X] T053 [P] [US6] 在 `packages/engine/src/diagnostics/doctor-service.ts` 中实现默认只读健康检查引擎（`runHealthDoctor`），精确分类报告六类异常：(1) 失效受管链接、(2) 失效外部链接、(3) 外部实体目录与链接冲突、(4) 多宿主间重复物理副本、(5) 已知宿主优先级同名遮蔽（如 `~/.gemini/config/skills` 遮蔽 `~/.agents/skills`）、(6) 缺失依赖与同名依赖冲突；对归属不明对象严禁执行自动清理（对齐 `AC-24`、`FR-019`）
- [X] T054 [US6] 在 `packages/engine/src/backup/backup-restore-service.ts` 中实现无凭据离线备份导出器（`exportOfflineBackup`：打包 L1、L2、L3 个人元数据/回顾/绑定 JSON 与 `previous-enablements.json` 参考提示，自动剥离 URL 内嵌认证段并在归档前执行密钥正则阻断扫描，生成含全文件字节数与 SHA-256 清单的 `backup-manifest.json`）与多模式恢复器（`planRestore` / `executeRestore` / `restoreFromLock`：在 `staging/restore-<opId>` 逐文件核验 SHA-256 与防路径穿越，损坏时 0 覆盖中止；支持断网全量与单资产选择性恢复；换机恢复仅还原资产库与个人数据并提示用户重新确认目标宿主后才建立启用链接；对齐 `AC-25`、`FR-020`）
- [X] T055 [P] [US6] 在 `packages/cli/src/commands/doctor.ts` 与 `packages/cli/src/commands/backup.ts` 中实现 `doctor [--fail-on-issues]`（检出异常时退出码 `4`）、`backup export --out` 与 `backup restore (--from <archive-path> | --from-lock) [--asset <asset-id>...] [--rebind-hosts] [--dry-run]` 命令
- [X] T056 [US6] 在 `apps/desktop/src/main/ipc/us6-doctor-backup-handlers.ts`、`apps/desktop/src/renderer/views/DoctorView.tsx` 与 `apps/desktop/src/renderer/views/SettingsView.tsx` 中实现六类健康异常分组只读面板、系统钥匙串 GitHub 令牌状态配置页（不回显明文）、运行期检查周期/快照保留数/回顾阈值偏好配置，以及离线完整备份导出与分步换机恢复（含宿主重确认）向导
- [X] T057 [US6] 编写 Playwright Electron 端到端测试 `tests/studio-e2e/e2e-08-09-backup-cli-parity.spec.ts` 完整验收 `E2E-08`（完整备份导出零凭据 → 全新隔离断网环境离线恢复资产与中文备注 → 损坏备份拒写保护）与 `E2E-09`（CLI 执行收藏/启停/更新 → 桌面端刷新同步 → 桌面端变更 → CLI `--json` 查询一致）

**Checkpoint**: **Milestone 2（`P2` · 自研快照、存量纳管与离线安全底座）全部完成，具备独立桌面应用打包与存量资产无损迁出技术条件**

---

## Phase 9: User Story 7 - 两层组合工作流可视化编排、双模式创作协同、可移植依赖绑定与变更影响分析 (Priority: P3)

**Goal**: 提供阶段拖拽排序与表单配置的可视化工作流编排器，实现手写模式与可视化模式双权威源协同（外部手改 SHA-256 冲突暂停覆盖），将可移植依赖槽位与本机 `assetId` 显式绑定分离（多候选禁止静默猜测），强制两层组合嵌套上限与有向无环图（DAG），并在启用去重、停用保留底层依赖、被引用删除阻断及底层升级影响报告上形成完整闭环，确保编译导出的标准 Skill 脱离 Skill Studio 独立可用（覆盖 `US-18`～`US-21`、`US-23`、`AC-18`～`AC-21`、`AC-23`、`E2E-06`）

**Independent Test**: 在隔离沙箱创建两层组合工作流，测试多同名候选未显式绑定阻断、第三层嵌套与环路拒绝、外部编辑器手改 `SKILL.md` 冲突差异拦截、启用共享依赖单次写入、移除被引用依赖阻断（退出码 `2`）、底层依赖升级生成受影响工作流报告且不改工作流版本，并将编译产出的工作流目录复制到脱离管理端的独立空目录通过标准 Skill 校验

### Tests for User Story 7 ⚠️

- [X] T058 [P] [US7] 编写引擎单元测试 `tests/studio-engine/us7-workflows-dag.test.ts` 与 Tier 2 / Tier 3 独立导出及评估契约验证测试 `tests/studio-export/workflow-portability.test.ts`，覆盖 `compositeLayer <= 2`（普通 Skill `0` 层不计入）、DFS 环路拦截、多候选 `UNBOUND_AMBIGUOUS` 禁静默绑定、同目标双 `assetId` 同 `skillName` 冲突整批零写入、被引用资产停用/移除/归档停用拦截、底层升级影响报告（工作流自身源码与版本零篡改）、外部手改 `generatedSkillMdSha256` 漂移暂停、导出目录在无 Skill Studio 环境下 100% 通过 `validateSkills({ strict: true })`，以及两层工作流阶段确认与停止条件 Tier 3 `evals` 用例集 Schema 合法性验证（严格区分 `cases-defined / schema-valid` 与真实宿主会话实测）

### Implementation for User Story 7

- [X] T059 [P] [US7] 在 `packages/shared/src/schemas/workflow.ts` 中使用 Zod 实现可视化模式 `WorkflowSpec`（`workflow.spec.json`）、手写模式 `HandwrittenWorkflowManifest`（`skill-workflow.json`，仅含 `schemaVersion: "1.0"` 与 `portableDependencies`）及 `PortableDependencySlot` 校验契约（`schemaVersion: "1.0"`、`slotKey` `1–64` 位 `^[a-z0-9]+(?:-[a-z0-9]+)*$`、`stages` 非空数组 `min(1)`、每阶段含 `stageId`/`order`/`title`/`goal`/`inputs`/`outputs`/`requiresHumanConfirmation` 布尔值/`stopConditions` 非空字符串数组，以及 `generatedSkillMdSha256` 64 位 SHA-256）
- [X] T060 [US7] 在 `packages/engine/src/workflows/dag-and-binding-service.ts` 中实现本机依赖显式绑定（写入 L3 `workflow_bindings` `(libraryId, workflowAssetId, slotKey) -> boundTargetAssetId`，存在 `>= 2` 个同名候选资产时强制要求人工指定，严禁自动猜测绑定）与有向无环图及两层组合嵌套校验器（DFS 环路检测 + `compositeLayer(W) = 1 + max(0, ...compositeDeps)` 强制 `<= 2` + 同一宿主目录展开依赖同 `skillName` 不同 `assetId` 冲突检测；对齐 `AC-19`、`AC-20`、`FR-017`）
- [X] T061 [US7] 在 `packages/engine/src/workflows/workflow-compiler.ts` 与 `packages/engine/src/workflows/workflow-impact-service.ts` 中实现可视化模式确定性编译器（由 `workflow.spec.json` 编译生成含清晰阶段输入输出、人工确认护栏与宿主不支持子调用时停止条件说明的标准中立 `SKILL.md`，写入前比对当前磁盘文件摘要与 `generatedSkillMdSha256`，不一致时暂停覆盖并返回双向差异；手写模式原样保留 `SKILL.md`）及依赖联动钩子（接入 `enablement-service` 去重整批预检与停用保留底层依赖、接入 `disable/archive/remove` 引用者阻断拦截、接入 `update-applier` 输出直接与间接受影响组合工作流清单；对齐 `AC-18`、`AC-21`、`AC-23`、`FR-016`、`FR-018`）
- [X] T062 [P] [US7] 在 `packages/cli/src/commands/workflow.ts` 中实现 `workflow validate`、`workflow compile [--dry-run]`、`workflow bind --slot --target-asset` 与 `workflow impact` 命令
- [X] T063 [US7] 在 `apps/desktop/src/main/ipc/us7-workflow-handlers.ts`、`apps/desktop/src/renderer/views/WorkflowsView.tsx` 与 `apps/desktop/src/renderer/components/WorkflowStageBuilder.tsx` 中实现阶段拖拽排序编排器、阶段目标/输入输出/确认门禁/停止条件配置表单、可移植槽位与本地候选资产显式绑定选择器、标准 `SKILL.md` 实时预览、直接/间接依赖影响树及外部手改冲突差异裁决弹窗
- [X] T064 [US7] 编写 Playwright Electron 端到端测试 `tests/studio-e2e/e2e-06-workflows.spec.ts` 完整验收 `E2E-06`（可视化拖拽创建工作流 → 显式绑定多候选依赖 → 校验超层拦截与整套去重启用 → 升级底层资产查看受影响工作流提醒 → 外部修改冲突暂停）

**Checkpoint**: User Story 7 完成，两层组合工作流编排、绑定保护与标准可移植导出闭环就绪

---

## Phase 10: User Story 8 - 可选受控 Git 同步助手 (Priority: P3)

**Goal**: 在保持非 Git 普通目录完全不受影响的前提下，为使用 Git 管理个人资产库的用户提供应用内与 CLI 的变更文件查看、差异预览、按勾选文件主动提交、拉取与推送能力，确保更新第三方 Skill 绝不自动产生提交，且遇到复杂合并冲突时立即安全停机交由外部工具处理（覆盖 `US-26`、`AC-26`、`E2E-11`）

**Independent Test**: 在隔离沙箱分别使用非 Git 资产库与关联了本地 bare remote 的临时 Git 资产库，验证非 Git 库零报错、更新第三方资产后 Git 历史零新增提交、勾选指定文件提交并推送远端成功、模拟双端并发冲突 pull 时立即停止自动操作并返回退出码 `4` 及外部处理指引

### Tests for User Story 8 ⚠️

- [X] T065 [P] [US8] 编写隔离集成测试 `tests/studio-engine/us8-git-sync-helper.test.ts` 与 `tests/studio-cli/us8-cli.test.ts`，覆盖非 Git 目录优雅降级、变更文件与单文件 Diff 查询、仅暂存勾选文件主动提交（未勾选文件保留工作区）、第三方更新零自动提交、正常 pull/push 与合并冲突立即停机保护（退出码 `4`）

### Implementation for User Story 8

- [X] T066 [US8] 在 `packages/engine/src/git/git-helper-service.ts` 中通过安全 `execFile("git", [...])`（禁用 `shell: true`、复用系统既有 SSH/Credential Helper 环境且不在日志回显远程凭据）实现 Git 仓库探测、工作区变更列表与远端领先/落后状态查询（`getGitStatus`）、单文件差异查询（`getGitFileDiff`）、仅针对用户显式传入文件列表的精确暂存与提交（`commitSelectedFiles`）、受控拉取/推送（`pullLibrary` / `pushLibrary`）以及检测到 `UU`/`AA`/冲突状态时立即中止自动处理并提示外部解决（对齐 `AC-26`、`FR-021`）
- [X] T067 [P] [US8] 在 `packages/cli/src/commands/git.ts` 中实现 `git status`、`git diff [<file>]`、`git commit --files <f...> -m <msg>`、`git pull` 与 `git push` 命令
- [X] T068 [US8] 在 `apps/desktop/src/main/ipc/us8-git-handlers.ts` 与 `apps/desktop/src/renderer/components/GitSyncPanel.tsx`（集成于 `SettingsView.tsx` Git 同步页及状态栏）中实现变更文件复选列表、文件差异预览、提交说明输入与主动提交/拉取/推送按钮及合并冲突停机提示卡片
- [X] T069 [US8] 编写 Playwright Electron 端到端测试 `tests/studio-e2e/e2e-11-git-helper.spec.ts` 完整验收 `E2E-11`（查看 Git 资产库差异 → 勾选部分文件主动提交与推送 → 核验同步状态与合并冲突安全停机）

**Checkpoint**: **Milestone 3（`P3` · 可视化工作流编排与 Git 同步增强）全部完成，`US-01`～`US-27` 全量用户故事闭环**

---

## Phase 11: Polish & Cross-Cutting Concerns（macOS 独立打包、存量迁出预演清单与全仓门禁验收）

**Purpose**: 验证 macOS 桌面应用独立打包可运行性、交付存量 `skills/*` 无损迁出预演工具与迁移方案（满足 `FR-026`）、同步仓库权威文档并执行全套四层质量门禁复核

- [X] T070 [P] 在 `packages/cli/src/commands/cutover-plan.ts` 与 `docs/skill-studio/migration-plan.md` 中实现存量仓库 `skills/*`（`frontend-init`、`logging`、`brainstorming`、`grill-with-docs`、`to-prd`）及历史受管软链接向独立个人资产库迁移的只读预演清单生成器（`skill-studio cutover-plan --from-repo <dir> --to-library <dir> --dry-run`）与分步回滚手册，在用户正式确认拆仓前保持存量 `skills/*` 原封不动（对齐 `FR-026`）
- [X] T071 [P] 更新 `README.md`、`docs/roadmap.md` 与 `docs/host-compatibility.md`：增补 Skill Studio 桌面应用与 `skill-studio` CLI 架构定位、分阶段里程碑验收记录，并对 PRD `U-01`～`U-07` 中未经真实宿主会话逐项实证的能力继续严格维持诚实标注（严禁虚报为已验证支持；对齐 `FR-024`）
- [X] T072 在隔离沙箱中执行全套最终门禁、性能与打包验证：`pnpm verify`（Biome、TypeScript 严格类型检查、全量 Vitest 单测/千级资产 `< 500ms` 性能基准/跨入口一致性/Tier 2 导出独立验证/Tier 3 `evals` Schema 核验、存量 `skills:validate --strict`、`check:repo`）、Playwright Electron `E2E-01`～`E2E-11` 全量回归（含桌面冷启动可交互 `< 2s` 计时断言）、`pnpm --filter @skill-studio/desktop run build:mac`（验证 macOS `.app` 产物独立启动）及 `./specifyw integration status`，诚实记录四层质量状态（区分隔离自动化测试通过与待人工执行的真实宿主会话评估），并核验开发者本机真实 `~/.codex/skills`、`~/.claude/skills`、`~/.agents/skills`、`~/.gemini/config/` 变更数为 `0`（对齐 `FR-022`、`FR-023`、`SC-001`～`SC-006`）

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1: Setup（`T001`–`T007`）**：无前置依赖，`T001` 完成后 `T002`–`T006` 可并行执行，最后完成 `T007` 沙箱测试夹具。
- **Phase 2: Foundational（`T008`–`T017`）**：依赖 Phase 1 完成，**阻塞所有后续 User Story 阶段**；其中 `T008`–`T011`、`T013`–`T014` 可并行，`T012`（SQLite 仓储）完成后汇合至 `T015`–`T017`。
- **Milestone 1 · 核心闭环 MVP（`P1`）**：
  - **Phase 3 (`US1`: `T018`–`T024`)**：依赖 Phase 2 完成，零跨故事依赖，可独立构建并作为最小可用产品（MVP）率先验收。
  - **Phase 4 (`US2`: `T025`–`T032`)**：依赖 Phase 2 完成（复用 `US1` 的资产库激活与只读扫描视图进行桌面集成展示）。
  - **Phase 5 (`US3`: `T033`–`T039`)**：依赖 Phase 2 及 `US2` 的来源与收藏锁模型完成。
- **Milestone 2 · 自研双态、存量纳管与离线安全底座（`P2`）**：
  - **Phase 6 (`US4`: `T040`–`T045`)**、**Phase 7 (`US5`: `T046`–`T051`)**、**Phase 8 (`US6`: `T052`–`T057`)**：在 Milestone 1 基础上互不阻塞，**三个故事在引擎与 CLI 层可由不同开发者/子代理完全并行推进**。
- **Milestone 3 · 可视化工作流编排与 Git 同步增强（`P3`）**：
  - **Phase 9 (`US7`: `T058`–`T064`)**：依赖 `US2`（启停预检钩子）与 `US3`（更新影响报告钩子）完成。
  - **Phase 10 (`US8`: `T065`–`T069`)**：仅依赖 Phase 2 与 `US1` 资产库路径，与 `US4`～`US7` 完全解耦，可并行开发。
- **Phase 11: Polish（`T070`–`T072`）**：依赖 `US1`～`US8` 全部通过阶段检查点后执行。

### User Story Dependency Graph

```text
Phase 1 (Setup) ──> Phase 2 (Foundational)
                       │
                       ├──> Phase 3: US1 (P1 · 资产库/只读扫描/中文知识) 🎯 最小独立 MVP
                       │       │
                       │       ├──> Phase 4: US2 (P1 · 来源关注/收藏/多宿主启停)
                       │       │       │
                       │       │       └──> Phase 5: US3 (P1 · 粒度更新/四级策略/回退)  [Milestone 1 闭环]
                       │       │               │
                       │       │               ├──> Phase 6: US4 (P2 · 开发态/稳定快照/编辑器)
                       │       │               ├──> Phase 7: US5 (P2 · 外部溯源/导入/接管)
                       │       │               ├──> Phase 8: US6 (P2 · 健康诊断/无凭据备份/跨入口一致) [Milestone 2 闭环]
                       │       │               └──> Phase 9: US7 (P3 · 两层工作流编排/双模式/依赖绑定)
                       │       │
                       │       └──> Phase 10: US8 (P3 · 可选受控 Git 同步助手)  [Milestone 3 闭环]
                       │
                       └──> Phase 11: Polish (macOS 打包、存量迁出预演、全仓四层门禁)
```

---

## Parallel Opportunities & Examples

### 1. Foundational 阶段并行示例

```bash
# 不同包与无交叉依赖模块同时启动：
Task: "T008 packages/shared/src/{ids.ts,errors.ts}"
Task: "T009 packages/shared/src/schemas/domain.ts"
Task: "T010 packages/shared/src/schemas/ipc-and-cli.ts"
Task: "T011 packages/engine/src/lib/{exec.ts,fs-atomic.ts,tree-hash.ts}"
Task: "T014 packages/engine/src/hosts/host-registry.ts"
```

### 2. User Story 1 (`US1`) 阶段内并行示例

```bash
# 先行编写隔离失败测试，同时并行推进相互独立的引擎子服务：
Task: "T018 tests/studio-engine/us1-library-scan-knowledge.test.ts & tests/studio-cli/us1-cli.test.ts"
Task: "T019 packages/engine/src/storage/library-service.ts"
Task: "T020 packages/engine/src/hosts/host-scanner.ts"
```

### 3. Milestone 2 (`P2`) 跨故事并行示例

```bash
# Milestone 1 验收通过后，三个 P2 用户故事可三线并行：
Task: "Phase 6 [US4] T040-T045 自研开发态/稳定快照与内置编辑器"
Task: "Phase 7 [US5] T046-T051 外部安装可信度核验、导入与可回滚接管"
Task: "Phase 8 [US6] T052-T057 六类健康诊断与零凭据离线备份恢复"
```

---

## Implementation Strategy

### MVP First（最小闭环先行，严格遵循 `FR-025`）

1. **先打牢地基（Phase 1 + Phase 2）**：完成多包工作区、配套 `ADR-0009`～`ADR-0011`、四层存储与三端宿主注册表，确保 `pnpm verify` 保持全绿。
2. **首个可演示单元（Phase 3 · `US1`）**：优先跑通桌面应用启动、非 Git 资产库创建、三端宿主只读扫描与中文备注标签检索（`E2E-01` + `E2E-07`），立即验证 Electron ↔ `@skill-studio/engine` ↔ `node:sqlite` 端到端链路。
3. **完成 Milestone 1 核心闭环（Phase 4 `US2` + Phase 5 `US3`）**：补齐来源关注收藏、多宿主共享目录启停、同名一步切换、四级策略更新与回退（`E2E-02`、`E2E-03`、`E2E-10`），此时个人开发者日常 80% 的高频管理诉求已无需敲命令行即可闭环。

### Incremental Milestone Delivery（`P1 → P2 → P3` 渐进交付）

1. **Milestone 1 (`P1`: Phase 1–5)** → 独立隔离验收通过后方可进入 `P2`。
2. **Milestone 2 (`P2`: Phase 6–8)** → 补齐自研稳定快照、存量外部安全接管、六类健康诊断、无凭据离线备份与 CLI 跨入口一致性（`E2E-04`、`E2E-05`、`E2E-08`、`E2E-09`）。
3. **Milestone 3 (`P3`: Phase 9–10) + Phase 11 (Polish)** → 补齐两层 DAG 可视化工作流编排、双模式冲突保护、可选受控 Git 同步助手（`E2E-06`、`E2E-11`）、macOS `.app`/`.dmg` 独立打包与存量 `skills/*` 迁出预演清单。
