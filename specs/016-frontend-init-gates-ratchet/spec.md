# Feature Specification: `frontend-init` G02 现代架构边界与 G06 逐路由产物棘轮升级

**Feature Branch**: `feat/016-frontend-init-gates-ratchet`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: 基于总体优化设计文档 `docs/frontend-init/v0.5-optimization-design.md` 的 Phase 2 范围，升级 `skills/frontend-init` 至 `0.6.0`：1) 升级独立架构边界检查脚本 `assets/shared/scripts/check-boundaries.mjs`（G02），支持 `package.json#imports` 子路径别名（如 `#/*`）、可选反 barrel 模式（`entryMode: "direct"` 保护 tree-shaking 同时禁止跨 feature 导入）、Next.js 根目录布局与 `app/api/` 服务端路由处理器合法边界；2) 升级独立产物预算脚本 `assets/shared/scripts/check-dist.mjs`（G06），支持按路由清单 `preloads` 并集逐叶子路由计算首屏 JS/CSS gzip 与最大单 chunk，并新增防劣化棘轮（`--write-baseline` / `--ratchet` / `--baseline`），阻断单路由膨胀、最大 chunk 回退与未登记新路由；3) 同步策略文件、参考规范、测试、评估用例与 `0.6.0` 版本元数据。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 现代路径别名、反 barrel 模式与 Next.js 目录布局的架构边界校验 (Priority: P1)

当项目采用现代 Node/Vite 子路径导入（`package.json#imports` 如 `#/*`）、采用反 barrel 架构（`entryMode: "direct"`，避免 `features/*/index.ts` 损害打包器 tree-shaking）、或采用 Next.js 根目录布局（无 `src/` 目录，根目录直接放 `app/`、`features/`、`shared/`、`server/`）时，独立运行的 G02 架构边界检查脚本能够精准解析全部本地导入并执行单向分层、跨功能隔离、客户端/服务端隔离与运行时循环检查。

**Why this priority**: 消除现代 TanStack Start（`#/*`）、`bulletproof-react` 反 barrel 架构及 Next.js 根目录项目接入 G02 门禁时的解析失灵与误报。

**Independent Test**: 在脱离 Skill 的隔离临时目录分别构造 `#/*` 子路径别名工程、`entryMode: "direct"` 反 barrel 工程、以及 Next.js 根目录（含 `app/api/` 合法调用 `server/` 与普通组件非法调用 `server/`）工程，运行 `check-boundaries.mjs` 验证合法路径全部通过、违规路径全部被精准阻断。

**Acceptance Scenarios**:

1. **Given** 一个应用在 `package.json#imports` 中声明 `"#/*": "./src/*"`（含字符串或条件对象映射），**When** 运行 `check-boundaries.mjs`，**Then** 合法的 `#/shared/*` 导入通过，反向依赖 `#/features/*` 或客户端导入 `#/server/*` 被精准检出并阻断。
2. **Given** 一个应用在 `engineering/policy.json` 配置 `boundaries.entryMode: "direct"`，**When** `pages/` 直接导入 `features/orders/OrderList.tsx` 时校验通过，**And** 当 `features/cart/` 导入 `features/orders/OrderList.tsx`（跨功能引用）时被稳定阻断。
3. **Given** 一个 Next.js 应用采用根目录布局（无 `src/`，根目录含 `app/api/`、`app/`、`shared/`、`server/`），**When** `app/api/v1/ping/route.ts` 导入 `server/env.ts` 时作为服务端入口放行，**And** 当 `app/page.tsx` 客户端页面导入 `server/env.ts` 时被 `G02-client-to-server` 阻断。

---

### User Story 2 - SSR 逐叶子路由首屏预算与防劣化棘轮（G06） (Priority: P1)

当多路由 SSR 应用（如 TanStack Start 或带路由清单的 Web 应用）执行构建产物检查时，工具不再把所有懒加载路由 chunk 粗暴相加，而是按路由父子继承链的 `preloads` 并集逐条叶子路由统计首屏 JS/CSS gzip 与最大单 chunk 体积，并支持将当前实测固化为可版本化基线（`bundle-baseline.json`），在后续变更中通过防劣化棘轮拦截路由体积膨胀、最大 chunk 劣化、未登记新叶子路由或已删路由未清理基线。

**Why this priority**: 解决多页面 SSR 应用在原有 `--ssr-client` 全局求和口径下的假失败问题，同时引入工业级体积防劣化棘轮防止性能悄悄回退。

**Independent Test**: 在隔离临时目录构造多叶子路由产物与路由清单，验证：① 单路由各自达标（即使全部 chunk 总和超阈值）在逐路由模式下通过；② `--write-baseline` 生成确定基线；③ `--ratchet` 在允许容差（`slackBytes`）内通过，一旦单路由或最大 chunk 涨超容差、新增未登记叶子路由或删除已登记路由即以退出码 `1` 阻断；④ 既有 SPA 与无路由清单的 `--ssr-client` 调用 100% 向后兼容。

**Acceptance Scenarios**:

1. **Given** 一个多路由 SSR 产物包含 3 条叶子路由（各自首屏 JS 均 ≤ 250 KiB gzip，但三者全部 chunk 总和 > 250 KiB），并提供路由清单，**When** 运行 `check-dist.mjs --ssr-client --route-manifest=...`，**Then** 逐叶子路由计算均达标并返回成功，同时输出每条路由的实测指标与 `maxChunkGzipBytes`。
2. **Given** 已通过 `--write-baseline` 固化路由基线，**When** 后续某条路由首屏或最大 chunk 增长超过 `slackBytes`，或新增了未登记叶子路由，**Then** 运行 `--ratchet` 返回失败并精准指出劣化或未登记的路由 ID。
3. **Given** 静态 SPA 产物使用 `--write-baseline` 与 `--ratchet`，**When** 首屏 JS/CSS gzip 增长超过 `slackBytes`，**Then** 同样被棘轮阻断。

---

### User Story 3 - 策略契约、文档、评估与版本同步 (Priority: P2)

更新默认策略模板、参考文档、评估用例与版本元数据至 `0.6.0`，并确保全仓严格校验、版本同步与隔离测试套件全绿。

**Why this priority**: 保持文档、契约、脚本与版本一致，满足宪章单一事实来源要求。

**Independent Test**: 运行全量 Biome、TypeScript、Vitest、Build、`validate --strict`、`version-sync --check`、`check:repo` 全部通过。

**Acceptance Scenarios**:

1. **Given** `skills/frontend-init` 升级至 `0.6.0`，**When** 运行全量验证流水线，**Then** 全部零错误零警告通过。

---

### Edge Cases

- **向后兼容**：未配置 `entryMode` 时默认为 `"barrel"`；未传入 `--route-manifest` / `--ratchet` / `--write-baseline` 时 `check-dist.mjs` 行为与输出 100% 兼容 v0.5.0。
- **路由清单安全读取**：`check-dist.mjs` 绝不 `import()` 不可信 JS 代码，对 JSON 路由清单直接解析，对 TanStack Start 生成的 `_tanstack-start-manifest_v-*.js` 仅采用纯静态安全解析提取路由表或拒绝异常文件。
- **跳过 API 路由与非叶子路由**：逐路由统计必须跳过 `/api/` 前缀路由以及包含子路由（`children.length > 0`）的父布局节点，仅统计真实叶子页面路由，并合并其完整祖先链的 `preloads` 去重集合。
- **无基线时运行 `--ratchet`**：明确报错退出码 `1` 并提示先运行 `--write-baseline`，禁止静默放行。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `assets/shared/scripts/check-boundaries.mjs` 必须合并解析 `tsconfig.json#compilerOptions.paths` 与 `package.json#imports`（支持字符串及 `{ default }` 条件对象映射，如 `"#/*": "./src/*"`）。
- **FR-002**: `check-boundaries.mjs` 必须支持 `engineering/policy.json#boundaries.entryMode`（`"barrel"` 默认 | `"direct"` 反 barrel 模式）：`"direct"` 允许 `app`/`pages` 直接按需导入 `features/<name>/*`，但继续强制拦截跨 feature 导入（`G02-cross-feature-import`）、反向分层、客户端到服务端与运行时循环。
- **FR-003**: `check-boundaries.mjs` 必须支持无 `src/` 目录的根目录布局（通过 `boundaries.sourceRoot` 或自动回退至项目根 `.`，自动忽略工具目录与顶层配置文件），支持可选 `boundaries.layerAliases`，并支持 `boundaries.serverEntryPatterns`（默认 `["app/api/"]`）使服务端 Route Handler 合法导入 `server/*` 而普通客户端代码仍受 `G02-client-to-server` 阻断。
- **FR-004**: `assets/shared/scripts/check-dist.mjs` 必须支持 `--route-manifest=<path>`（并在 `--ssr-client` 下自动发现 `engineering/route-manifest.json`）按祖先链 `preloads` 并集逐条叶子路由（排除 `/api/` 与非叶子父路由）统计 `initialJsGzipBytes`、`initialCssGzipBytes`、`maxChunkGzipBytes` 与 `maxChunk`，并逐路由校验首屏预算与可选 `maxChunkGzipBytes` 预算。
- **FR-005**: `check-dist.mjs` 必须支持 `--write-baseline`、`--ratchet` 与 `--baseline=<path>`（默认 `engineering/bundle-baseline.json`，容差 `slackBytes` 默认读取 `policy.budgets.ratchetSlackBytes ?? 1024`），在路由模式与 SPA 模式下阻断超容差劣化、未登记新叶子路由、已删路由残留及基线缺失。
- **FR-006**: 更新 `assets/shared/engineering/policy.json`、`SKILL.md`、`references/gates-v1.md`、`package.json`、`CHANGELOG.md`、`evals/frontend-init/evals.json`、`evals/frontend-init/reports/0.6.0-readiness.md`、`tests/frontend-init.test.ts` 与 `tests/frontend-init-compat.test.ts` 至 `0.6.0`，通过全量严格门禁。

### Key Entities

- **RouteBundleMetric**：单条叶子路由的体积度量，包含 `id`、`initialJsGzipBytes`、`initialCssGzipBytes`、`maxChunkGzipBytes`、`maxChunk`、`files`。
- **BundleBaseline**：防劣化棘轮基线 JSON（`schemaVersion`、`mode`、`slackBytes`、`routes` 或 `spa` 实测值）。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `check-boundaries.mjs` 在 `#/*` 子路径别名、`entryMode: "direct"` 与 Next.js 根目录布局三大隔离测试夹具中 100% 准确放行合法导入并拦截违规导入，且既有全部测试零回归。
- **SC-002**: `check-dist.mjs` 在多路由 SSR 产物下逐路由统计准确率 100%，`--write-baseline` 与 `--ratchet` 对劣化、新路由未登记、删路由未同步与缺基线阻断率为 100%，既有 SPA 与 `--ssr-client` 测试零回归。
- **SC-003**: 仓库全量验证门禁（Biome、`tsc`、全量 Vitest、Build、`validate --strict`、`version-sync --check`、`check:repo`、`./specifyw integration status`）全部退出码 `0`。

## Assumptions

- 两个升级后的独立脚本必须保持纯 Node.js `>= 22.13` 原生 ESM（仅使用 `node:*` 内置模块），零外部运行时依赖，脱离 Skill 后可直接随目标项目运行。
- 本次升级按语义化版本升至 `0.6.0`。
