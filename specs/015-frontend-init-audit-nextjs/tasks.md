---

description: "Executable task list for Feature 015: frontend-init 存量审计深度升级与 Next.js App Router 全链路支持"
---

# Tasks: `frontend-init` 存量审计深度升级与 Next.js App Router 全链路支持

**Input**: Design documents from `/specs/015-frontend-init-audit-nextjs/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/cli-and-adapter-contract.md`, `quickstart.md`

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (`[US1]`, `[US2]`, `[US3]`, `[US4]`)

---

## Phase 1: Foundational（适配器注册表与共享契约对齐）

**Purpose**: 更新适配器注册表结构（新增 `runtime` 与 `react-nextjs` 条目），为审计、创建与增量补齐提供统一元数据基础

- [X] T001 更新 `skills/frontend-init/adapters/registry.json`：为既有 `react-vite`、`vue-vite`、`react-start` 补齐 `runtime` 字段（`vite-spa` / `tanstack-start`），并新增 `react-nextjs`（`framework: "react"`, `preset: "web"`, `runtime: "nextjs"`, `upstream: create-next-app@15.3.2` 非交互参数数组）

**Checkpoint**: 适配器注册表就绪，US1/US2/US3 可独立推进

---

## Phase 2: User Story 1 - 存量多应用与现代/传统工具链精准只读审计与反例识别 (Priority: P1) 🎯 MVP

**Goal**: 消除 Next.js 与传统/现代工具链审计误判，零执行检出 5 类高频工程反例并准确映射至 W/G 状态

**Independent Test**: 运行 `tests/frontend-init-enhance.test.ts` 中新增的多应用只读审计与反例检测用例，验证零写入、100% 分类准确、注释防误报与密钥值零泄漏

### Implementation for User Story 1

- [X] T002 [US1] 升级 `skills/frontend-init/scripts/audit.mjs` 的 `detectRootInheritance` 与 `collectCandidateApps`：识别 `next`、`nuxt` 与 `next.config.{js,mjs,ts,cjs}`；扩展根继承探测覆盖 `.eslintrc*`、`.prettierrc*`、`prettier.config.*`、`eslint.config.ts`、`oxlint`、`oxfmt`、`ultracite`、`knip`、`sherif`、`syncpack`、`lefthook`、`.husky`、`.githooks`、`simple-git-hooks` 及 `rootPackageManager`
- [X] T003 [US1] 升级 `skills/frontend-init/scripts/audit.mjs` 的 `detectFramework` 与 `evaluateApp`：返回 `runtime`（`nextjs | tanstack-start | nuxt | vite-spa | custom-spa | unknown`）、`routerStyle`（Next.js）、合并工具链清单 `toolchains` 与结构化 `diagnostics`；实现 5 类纯静态零执行反例检测（去注释 `next.config.*` `NEXT_IGNORE_BUILD_ERRORS`/`NEXT_IGNORE_ESLINT_DURING_BUILDS`、`SUBPACKAGE_PACKAGE_MANAGER_DRIFT`、`FLOATING_LATEST_DEPENDENCY`、`PLACEHOLDER_TEST_SCRIPT`、`ENV_EXAMPLE_MISSING`/`ENV_PUBLIC_SECRET_KEY` 脱敏键名报告）并按 `conflict > missing > unverified` 精确映射至 `findings` 与 `gates`

### Tests for User Story 1

- [X] T004 [US1] 扩展 `tests/frontend-init-enhance.test.ts`：新增 Next.js App Router + Nuxt + 传统 `.eslintrc.cjs`/`.prettierrc.js` + 现代 Oxlint/Oxfmt/Knip/Lefthook 审计测试，以及 5 类反例诊断、注释防误报与敏感值脱敏断言（校验目标目录快照字节哈希零变更）

**Checkpoint**: US1 独立可验证通过

---

## Phase 3: User Story 2 - 新增 Next.js App Router 工程创建与显式适配器选择 (Priority: P1)

**Goal**: 支持通过 `--adapter=react-nextjs` 计划并安全创建符合 W01–W08 & G01–G10 的中性 Next.js App Router 工程，且既有调用 100% 向后兼容

**Independent Test**: 运行 `tests/frontend-init.test.ts` 新增的 `react-nextjs` 计划、冲突拦截、离线创建、幂等重跑与脱离 Skill 运行 `check-boundaries.mjs` 和 `check-dist.mjs --dist-dir=.next/static --ssr-client` 用例

### Implementation for User Story 2

- [X] T005 [P] [US2] 新建 `skills/frontend-init/adapters/react-nextjs/adapter.json` 与中性 Next.js App Router 模板文件（`template/README.frontend-init.md`、`template/src/shared/contracts.ts`、`template/src/server/env.ts`、`template/src/app/error.tsx`、`template/src/app/not-found.tsx`、`template/src/app/api/health/route.ts`、`template/src/app/api/info/route.ts`、`template/src/app/api/v1/ping/route.ts`）
- [X] T006 [US2] 更新 `skills/frontend-init/scripts/plan.mjs` 与 `skills/frontend-init/scripts/create.mjs`：支持 `--adapter=<id>` 参数解析、自动推导 `framework`/`preset`、`ADAPTER_MISMATCH` 拒写、保留 `react + web → react-start` 默认兼容并输出 `alternativeAdapters`，确保 `--skip-upstream` 离线创建与清单摘要机制完整兼容 `react-nextjs`

### Tests for User Story 2

- [X] T007 [US2] 扩展 `tests/frontend-init.test.ts`：新增 `--adapter=react-nextjs` 计划推导、`ADAPTER_MISMATCH` 冲突拒写、`react + web` 向后兼容默认 `react-start` 与 `alternativeAdapters`、`react-nextjs` 离线创建/幂等重跑/修改冲突保护、以及在脱离 Skill 的生成目录运行 `check-boundaries.mjs`（含 `src/server/*` 客户端越界拦截）与 `check-dist.mjs --dist-dir=.next/static --ssr-client` 用例

**Checkpoint**: US2 独立可验证通过

---

## Phase 4: User Story 3 - 按应用运行时精准执行受控增量补齐 (Priority: P2)

**Goal**: `enhance.mjs` 根据审计识别的应用运行时差异化生成匹配的 `check:dist` 命令，保持无损安全与单应用隔离

**Independent Test**: 运行 `tests/frontend-init-enhance.test.ts` 新增的 Next.js / TanStack Start / SPA 增量补齐用例，验证命令差异化、冲突整组中止、幂等重跑与相邻应用零变更

### Implementation for User Story 3

- [X] T008 [US3] 更新 `skills/frontend-init/scripts/enhance.mjs`：按 `appReport.runtime` 动态组装 `check:dist` 命令（`nextjs` → `--dist-dir=.next/static --ssr-client`，`tanstack-start` → `--dist-dir=dist/client --ssr-client`，其他保持默认），保持既有冲突检测、并发校验、单应用隔离与诚实状态输出

### Tests for User Story 3

- [X] T009 [US3] 扩展 `tests/frontend-init-enhance.test.ts`：验证多应用工作区中对 Next.js 应用与 TanStack Start 应用分别执行 `enhance.mjs` 写入精准 `check:dist` 命令、二次重跑返回 `noop-up-to-date`、自定义 `check:dist` 冲突时整组零写入且相邻应用与根配置零改动

**Checkpoint**: US3 独立可验证通过

---

## Phase 5: User Story 4 - 工程标准文档、行为评估用例与版本三端同步 (Priority: P2)

**Goal**: 更新 `SKILL.md`、参考规范、评估用例、版本号（`0.5.0`）、变更日志、验收报告与路线文档，全量通过仓库严格校验

**Independent Test**: 执行 `pnpm verify`、`pnpm skills:version-sync -- --check` 与 `./specifyw integration status` 全部退出码为 `0`

### Implementation for User Story 4

- [X] T010 [P] [US4] 更新 `skills/frontend-init/SKILL.md`、`skills/frontend-init/references/baseline-v1.md` 与 `skills/frontend-init/references/gates-v1.md`：同步 `--adapter=react-nextjs` 工作流说明、Next.js App Router 服务端契约、现代工具链等价性（Biome / Oxlint+Oxfmt / Ultracite / Knip）与新增 5 类工程反例说明（保持零单宿主语法、零私有名称）
- [X] T011 [P] [US4] 更新 `skills/frontend-init/package.json`、`skills/frontend-init/agents/openai.yaml`、`skills/frontend-init/CHANGELOG.md`、`evals/frontend-init/evals.json` 与 `tests/frontend-init-compat.test.ts`：统一升级版本至 `0.5.0`，对齐三处描述，新增 Next.js 审计反例与创建评估用例
- [X] T012 [P] [US4] 新增 `evals/frontend-init/reports/0.5.0-readiness.md` 并更新 `docs/roadmap.md`：如实记录 v0.5.0 四级跨宿主与 Tier 1/2/3 验证状态（区分已实测与待验证），并在路线图登记 Feature `015`

---

## Phase 6: Final Verification（全量门禁与规格收口）

**Purpose**: 按 `specs/015-frontend-init-audit-nextjs/quickstart.md` 执行端到端验证并标记全部任务完成

- [X] T013 执行 `pnpm verify`（`biome check` → `tsc --noEmit` → `vitest run` → `build` → `validate --strict` → `check:repo`）、`pnpm skills:version-sync -- --check` 与 `./specifyw integration status`，修复发现的任何问题直至全绿

---

## Dependencies & Execution Order

- **Phase 1 (T001)** → 阻塞 US2 (T005–T007)；与 US1 (T002–T004) 无文件冲突但建议先完成 T001 统一 `runtime` 术语。
- **Phase 2 (US1: T002 → T003 → T004)** → 为 Phase 4 (US3: T008–T009) 提供 `appReport.runtime` 字段，因此 US3 依赖 US1 的 T003。
- **Phase 3 (US2: T005, T006 → T007)** → 可与 US1 并行推进。
- **Phase 5 (US4: T010, T011, T012)** → 三个文档/元数据任务互相独立可并行执行。
- **Phase 6 (T013)** → 依赖 T001–T012 全部完成。
