# Feature Specification: `frontend-init` Monorepo 子应用初始化、模块化增量补齐与 2026 现代工程基线

**Feature Branch**: `feat/017-frontend-init-monorepo-ai`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: 基于总体优化设计文档 `docs/frontend-init/v0.5-optimization-design.md` 的 Phase 3 范围，升级 `skills/frontend-init` 至 `0.7.0`：1) 为 `plan.mjs` 与 `create.mjs` 新增 Monorepo 子应用初始化模式（`--workspace` 与可选 `--port=<n>`），自动定位工作区根、扫描同仓已有应用端口并分配无冲突 `dev` 端口、清理独立锁文件与嵌套 `.git`、移除子包 `packageManager` 字段继承根统一基线、检测浮动 `"latest"` 依赖并输出工作区根级 `nextSteps`；2) 为 `enhance.mjs` 新增模块化按需补齐（`--modules=core,agents,ci,hooks,env`，默认 `core` 保持 100% 向后兼容），严格保持单应用作用域隔离（零波及相邻应用或工作区根）、冲突整组中止与幂等重跑；3) 新增按需参考文档 `references/modern-patterns-v1.md`，沉淀 2026 跨框架工程判断力（真值上移、SSR 暗色防 FOUC、有意分叉、单测/集成测试分离、Docker 多阶段构建与健康检查不耦合 DB、AI-Native 协作就绪），同步评估用例、路线图与 `0.7.0` 版本元数据。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 在已有 Monorepo 中安全初始化子应用 (Priority: P1)

当开发者需要在已有的 pnpm / Turborepo Monorepo（如 `apps/` 下已存在占用 3000 端口的应用）中新增一个前端子应用（React Vite、Vue Vite、TanStack Start 或 Next.js App Router）时，工具自动识别工作区根目录与根 `packageManager` 基线、避开同仓已有应用端口分配独立 `dev` 端口、清理子目录独立锁文件与嵌套 `.git`、删除子包冲突的 `packageManager` 字段、标记需收敛的浮动依赖，并给出从工作区根执行的安装与验证步骤。

**Why this priority**: 解决真实多应用 Monorepo 接入新前端子应用时最高频的端口冲突、锁文件分裂、工具链版本漂移与浮动依赖痛点。

**Independent Test**: 在隔离临时目录构造含 `pnpm-workspace.yaml`、`packageManager: "pnpm@11.5.2"` 与已占用 `3000` 端口的 `apps/existing-web` 的 Monorepo，运行 `plan.mjs --workspace` 与 `create.mjs --workspace --skip-upstream`，验证分配 `3001` 端口、子应用无 `packageManager` 字段、无独立锁文件与 `.git`、且 `existing-web` 与根配置零变更。

**Acceptance Scenarios**:

1. **Given** 一个 pnpm Workspace 下 `apps/existing-web` 已占用 `3000` 端口，**When** 在 `apps/` 下以 `--workspace --adapter=react-nextjs` 运行计划与创建，**Then** 计划定位到工作区根并自动分配 `3001` 端口；生成子应用 `package.json` 不含 `packageManager` 字段、不含子目录锁文件或 `.git`，其 `dev` 脚本绑定 `3001` 端口，且 `nextSteps` 指向工作区根 `pnpm install`。
2. **Given** 开发者显式传入 `--workspace --port=3000` 与同仓已有应用端口冲突，**When** 运行计划，**Then** 返回 `PORT_CONFLICT` 错误并拒绝写入。
3. **Given** 目标目录不在任何 Workspace 内却传入 `--workspace`，**When** 运行计划，**Then** 返回 `WORKSPACE_ROOT_NOT_FOUND` 错误并拒绝写入。

---

### User Story 2 - 模块化按需增量补齐（`--modules=core,agents,ci,hooks,env`） (Priority: P1)

当维护者希望对存量前端应用按需渐进治理（例如只补核心门禁 `core`，或叠加补齐项目级 `AGENTS.md`、工作流模板 `ci`、Lefthook 钩子 `hooks` 与环境变量契约及校验骨架 `env`）时，可通过 `--modules=<list>` 精确选择补齐模块；工具严格将写入限定在选定应用目录内，任何冲突整组中止、二次重跑幂等无变更，且不传 `--modules` 时 100% 兼容既有 `core` 行为。

**Why this priority**: 让存量仓库能按团队节奏渐进引入 AI 协作指南、CI 门禁、Git Hooks 与 Env 契约，避免“一刀切”或破坏现有配置。

**Independent Test**: 在隔离多应用工作区中，对选定应用分别执行默认补齐（等价 `core`）、`--modules=agents,ci,hooks,env` 预览与执行、二次重跑幂等性检验、非法模块名拦截，并校验相邻应用与工作区根文件字节哈希 100% 不变。

**Acceptance Scenarios**:

1. **Given** 一个存量应用，**When** 运行 `enhance.mjs <repo> --app=<rel> --modules=core,agents,ci,hooks,env --dry-run` 再正式执行，**Then** 预览与实际写入清单完全一致，生成 `AGENTS.md`、CI 模板（多应用下落在应用内 `engineering/ci-workflow.yml` 严守单应用隔离，单应用落在 `.github/workflows/frontend-quality.yml`）、`lefthook.yml`、`.env.example` 与 `src/shared/env.ts`；再次执行返回 `noop-up-to-date`。
2. **Given** 传入未知模块名（如 `--modules=unknown`），**When** 运行 `enhance.mjs`，**Then** 立即返回 `INVALID_MODULE` 错误且零写入。
3. **Given** 不传 `--modules`，**When** 运行 `enhance.mjs`，**Then** 行为与 v0.6.0 完全一致，仅补齐 4 个 `core` 文件与 3 个脚本键。

---

### User Story 3 - 2026 现代工程实践参考文档与 `0.7.0` 全量同步 (Priority: P2)

新增按需加载参考文档 `references/modern-patterns-v1.md`，系统沉淀真值上移、SSR 暗色防 FOUC、有意分叉、单测/集成测试分离、Docker 多阶段构建与健康检查解耦 DB 及 AI-Native 协作规范，同步更新 `SKILL.md`、评估用例、路线图与 `0.7.0` 版本元数据并通过全量严格校验。

**Why this priority**: 完成总体优化设计文档 Phase 1–3 全闭环，使 `frontend-init` 成为面向 2026 工程实践与三端 AI 宿主的高标准通用 Skill。

**Independent Test**: 全量运行 Biome、TypeScript、Vitest、Build、`validate --strict`、`version-sync --check`、`check-repo-integrity.mjs` 与 `./specifyw integration status` 全部通过。

**Acceptance Scenarios**:

1. **Given** 新增 `references/modern-patterns-v1.md` 并在 `SKILL.md` 中链接，**When** 执行全量严格门禁，**Then** 零错误零警告、零断链、零私有信息残留。

---

### Edge Cases

- **单应用隔离红线**：在多应用 Monorepo 中使用 `--modules=ci` 时，严禁越出所选应用目录向仓库根 `.github/workflows/` 写入文件，而是写入 `<app>/engineering/ci-workflow.yml` 供维护者显式合入，确保相邻应用与根目录字节哈希零变动。
- **不覆盖用户已有文件**：若目标应用已存在自定义的 `AGENTS.md`、`.env.example` 或 `lefthook.yml`，`enhance.mjs` 保留原文件不覆盖（与 `core` 既有策略一致），仅补充缺失文件；若目标路径是符号链接则冲突中止。
- **端口扫描健壮性**：识别 `vite dev --port N`、`vite dev --port=N`、`next dev -p N`、`next dev --port N`，以及无显式端口时 `next dev` 默认 `3000`、`vite dev` 默认 `5173`。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `plan.mjs` 与 `create.mjs` 必须支持 `--workspace` 与可选 `--port=<n>`：定位包含 `pnpm-workspace.yaml` 或 `package.json#workspaces` 的工作区根（缺失报 `WORKSPACE_ROOT_NOT_FOUND`），扫描已有应用端口并自动分配无冲突端口（显式 `--port` 冲突报 `PORT_CONFLICT`）。
- **FR-002**: `create.mjs` 在 `--workspace` 模式下交付前必须清理子目录锁文件与嵌套 `.git`、移除子应用 `package.json#packageManager`、按所选运行时为 `scripts.dev` 写入分配端口、检测浮动 `"latest"`/`"*"` 依赖并返回工作区根级 `nextSteps`。
- **FR-003**: `enhance.mjs` 必须支持 `--modules=<csv>`（允许值：`core`、`agents`、`ci`、`hooks`、`env`，默认 `core`；非法值报 `INVALID_MODULE` 零写入），模块静态模板位于 `assets/shared/modules/`，严格保持单应用隔离（多应用下 `ci` 写入应用内 `engineering/ci-workflow.yml`）、冲突整组中止、幂等重跑与诚实状态输出。
- **FR-004**: 新增 `skills/frontend-init/references/modern-patterns-v1.md` 并在 `SKILL.md` 中按需导航，涵盖真值上移、SSR 暗色防 FOUC、有意分叉、测试分层、容器多阶段构建与健康检查解耦 DB、AI-Native 协作规范，零业务私有信息。
- **FR-005**: 同步升级 `skills/frontend-init` 至 `0.7.0`（`package.json`、`SKILL.md`、`CHANGELOG.md`、`evals.json`、`0.7.0-readiness.md`、`docs/roadmap.md`、`docs/frontend-init/v0.5-optimization-design.md` 及全量测试），全仓验证全部退出码 `0`。

## Success Criteria *(mandatory)*

- **SC-001**: Monorepo `--workspace` 计划与创建测试覆盖自动端口避让、`PORT_CONFLICT`、`WORKSPACE_ROOT_NOT_FOUND`、清理子包 `packageManager`/锁文件/`.git` 及零波及相邻应用，通过率 100%。
- **SC-002**: `enhance.mjs --modules=core,agents,ci,hooks,env` 在单应用与多应用测试夹具中 100% 通过预览、写入、幂等重跑、非法模块拒写与单应用隔离断言。
- **SC-003**: 仓库全量验证门禁全部退出码 `0`。

## Assumptions

- 本 Feature 为总体优化设计文档的收官阶段（Phase 3 → `v0.7.0`），全部脚本继续遵循纯 Node.js `>= 22.13` 原生 ESM、零外部运行时依赖。
