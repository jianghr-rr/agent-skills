---

description: "Executable task list for Feature 009: 多宿主基础架构与 Google Antigravity 集成"
---

# Tasks: 多宿主基础架构与 Google Antigravity 集成

**Input**: Design documents from `/specs/009-multi-host-architecture/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/cli-host-contract.md`, `quickstart.md`

**Organization**: 按 `spec.md` 的 3 个用户故事（US1/US2/US3）与基础层分阶段组织；所有自动化测试严格运行在 `os.tmpdir()` 隔离目录，零触碰真实用户目录。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（不同文件、无未完成依赖）
- **[Story]**: 对应用户故事（`US1`、`US2`、`US3`）

---

## Phase 1: Foundational（统一发现与宿主注册表基座）

**Purpose**: 建立 `src/core/discovery.ts` 与 `src/hosts/`，更新基础常量与 Zod Schema，为全部用户故事提供单一事实来源

- [X] T001 [P] 创建统一 Skill 发现模块 `src/core/discovery.ts`（导出唯一 `listSkillDirNames(repoRoot)` 实现）
- [X] T002 [P] 创建宿主类型与能力模型 `src/hosts/types.ts`（定义 `HostId`、`InstallScope`、`HostCapabilities`、`TargetResolutionContext`、`HostAdapter`、`ResolvedTargetDirectory`）
- [X] T003 创建声明式宿主注册表 `src/hosts/registry.ts`（注册 `codex`、`claude`、`antigravity`、`agents` 适配器；实现 `getHostAdapter`、`listHostAdapters`、`resolveTargetSkillsDir`、`resolveUniqueTargetDirs` 按 `normalizeRealPath` 物理路径去重）
- [X] T004 更新 `src/index.ts` 与 `src/schemas/skill.ts`（新增 `PRIMARY_HOST_TARGETS = ["codex", "claude", "antigravity"]`、`OPTIONAL_INSTALL_TARGETS = ["antigravity", "agents"]`、`InstallScope`、`installScopeSchema`，保持 `DEFAULT_INSTALL_TARGETS = ["codex", "claude"]` 与 `InstallTarget` 向后兼容）
- [X] T005 更新 `src/lib/paths.ts`（扩展 `RepoContext` 增加 `projectDir?: string`；`getTargetDir` 委托 `src/hosts/registry.ts` 并兼容原有 `(homeDir, target)` 签名）

**Checkpoint**: 宿主注册表与统一发现基座完成，类型检查无错

---

## Phase 2: User Story 1 & 2 - Antigravity 全局支持、项目级作用域与同路径去重 (Priority: P1) 🎯 MVP

**Goal**: 让 `list` / `install` / `uninstall` / `doctor` 完整支持 `--target antigravity`、`--all-targets`、`--scope global|project`、`--project <dir>`、项目级同路径去重与管理仓自保拦截

**Independent Test**: 在临时隔离 `HOME` 与临时 `projectDir` 中跑通全部 4 目标、双作用域、去重与边界拦截集成测试

### Implementation for US1 & US2

- [X] T006 [US1] 更新 `src/cli/commands.ts`：导入 `src/core/discovery.ts` 替换重复的 `listSkillDirNames`；`DOCTOR_DEFAULT_TARGETS` 扩展为 `["codex", "claude", "antigravity", "agents"]`；新增 `parseScope` 与 `resolveCommandTargets({ targets, allTargets, defaultTargets })`（拦截 `--target` 与 `--all-targets` 互斥）
- [X] T007 [US2] 更新 `src/cli/commands.ts`：`listSkills`、`installSkills`、`uninstallSkills`、`doctorSkills` 全面支持 `scope`（默认 `"global"`）与 `projectDir`（拦截 `scope === "global"` 时传入 `projectDir`、校验项目目录存在且为目录、禁止 `install`/`uninstall` 在项目级落入管理仓 `repoRoot` 内部），并基于 `resolveUniqueTargetDirs` 对 `install`/`uninstall`/`doctor` 执行物理目录去重（结果携带 `sharedTargets`）
- [X] T008 [US1] 更新 `src/cli/main.ts`：新增 `--all-targets`、`--scope`、`--project` CLI 选项解析、人类可读输出展示共享宿主标注（如 `codex (shared: codex,antigravity)`）及更新帮助文案
- [X] T009 [US3] 更新 `src/validators/skill-validator.ts`：移除重复的本地 `listSkillDirNames` 函数，改为导入 `src/core/discovery.ts`

**Checkpoint**: CLI 与校验器全部切至统一发现与宿主注册表

---

## Phase 3: Tests（隔离环境全覆盖单元测试与集成测试）

**Purpose**: 验证 US1、US2、US3 与全部边界条件，确保既有 21 条测试 100% 兼容且零触碰真实 `HOME`

- [X] T010 [P] [US3] 新建 `tests/hosts.test.ts`：测试 4 宿主适配器路径映射与能力声明、`resolveUniqueTargetDirs` 项目级同路径去重、macOS realpath 归一化、`--all-targets` 展开规则及互斥参数拦截
- [X] T011 [P] [US1] 扩展 `tests/lifecycle.test.ts`：覆盖 `antigravity` 全局 `install`/`list`/`uninstall`/`doctor` 及冲突拒写、`--all-targets` 仅作用于三一等宿主（不污染 `agents`）、`--scope project --project <tmpProject>` 单宿主与 `--all-targets` 同路径去重、以及阻止 `--scope project` 写入管理仓自身
- [X] T012 [P] [US1] 更新 `tests/smoke.test.ts`：核验 `DEFAULT_INSTALL_TARGETS` 保持 `["codex", "claude"]`、`PRIMARY_HOST_TARGETS` 为 `["codex", "claude", "antigravity"]`、`OPTIONAL_INSTALL_TARGETS` 含 `antigravity` 与 `agents`

---

## Phase 4: Documentation & Polish（文档回填与全量验证）

**Purpose**: 回填 Antigravity 软链实证结论并执行 `quickstart.md` 全部验证

- [X] T013 [P] 更新 `docs/host-compatibility.md`：将 Antigravity 全局安装与目录软链接状态更新为“实际验证通过（含 2026-12-21 本机实证说明）”，保留 `disable-model-invocation` 为“尚未确认”，更新四目标目录表状态
- [X] T014 [P] 更新 `README.md` 与 `docs/roadmap.md`：更新当前已支持的 `--target antigravity`、`--all-targets`、`--scope project` 命令示例，并在 `docs/roadmap.md` 标记 M2（`009`）已完成
- [X] T015 运行 `specs/009-multi-host-architecture/quickstart.md` 全量验证（Biome、`tsc --noEmit`、Vitest 全量、`tsc -p tsconfig.build.json`、`validate`、`--help` 检查、`./specifyw integration status`）

---

## Dependencies & Execution Order

- **Phase 1 (T001–T005)** → **Phase 2 (T006–T009)** → **Phase 3 (T010–T012 并行)** → **Phase 4 (T013–T015)**。
