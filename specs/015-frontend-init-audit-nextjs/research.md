# Research: `frontend-init` 存量审计深度升级与 Next.js App Router 全链路支持

**Date**: 2026-12-21 | **Feature**: `015-frontend-init-audit-nextjs`

## 1. Decision: 框架、形态与运行时三元组识别模型

- **Decision**: 在 `audit.mjs` 的 `detectFramework(appDir)` 中保留 `framework`（`react | vue | mixed | unknown`）与 `preset`（`spa | web | unknown`）向后兼容字段，同时新增 `runtime`（`nextjs | tanstack-start | nuxt | vite-spa | custom-spa | unknown`）与可选 `routerStyle`（Next.js 下为 `app-router | pages-router | hybrid | unknown`）。
- **Rationale**: 既有 `audit.mjs` 将所有带 `react` 依赖但非 `@tanstack/react-start` 的项目均归类为 `preset: "spa"`，导致真实 Next.js 应用被错误豁免服务端检查且增量补齐写入错误的 `dist` 检查脚本。引入 `runtime` 可精确区分 `nextjs`、 `tanstack-start`、`nuxt` 与 `vite-spa`，同时保持既有外部消费者对 `framework` / `preset` 的兼容。
- **Alternatives considered**: 将 `framework` 改为 `"nextjs"`。被拒绝：Next.js 是 React 生态的服务端元框架，保持 `framework: "react", preset: "web", runtime: "nextjs"` 符合跨框架基线（`baseline-v1.md`）中“框架（React/Vue）× 形态（spa/web）× 适配器/运行时”的四层模型。

## 2. Decision: 2025–2026 工具链与传统存量配置双向兼容探测

- **Decision**: 扩展 `detectRootInheritance` 与 `evaluateApp`，在既有 Biome / Prettier / ESLint 基础上，补齐 `.eslintrc.cjs` / `.eslintrc.js` / `.eslintrc.json` / `.eslintrc` / `eslint.config.ts` / `.prettierrc.js` / `.prettierrc.cjs` / `.prettierrc.mjs` / `prettier.config.*`，以及 2025–2026 主流 Rust/质量工具链：`oxlint`、`oxfmt`、`ultracite`、`knip`、`sherif`、`syncpack`、`lefthook`、`husky`、`.githooks`、`simple-git-hooks`。
- **Rationale**: 本地真实多应用 Monorepo 普遍使用 `.eslintrc.cjs` + `.prettierrc.js`，而 GitHub 2025–2026 标杆模板（`Next-js-Boilerplate`、`vercel/turborepo`、`cove`）已大规模转向 Oxlint + Oxfmt / Ultracite / Biome + Knip + Lefthook。双向覆盖可彻底消除 `W06` 误报。
- **Alternatives considered**: 仅支持 Biome 与 ESLint Flat Config。被拒绝：会继续对大量真实存量仓库产生假缺失报告。

## 3. Decision: 纯静态零执行反例扫描策略（5 类诊断）

- **Decision**: 所有反例检测坚持零执行、纯静态文本解析：
  1. `next.config.{js,mjs,ts,cjs}`：先剥离块注释 `/* ... */` 与行注释 `// ...`（同时避免破坏引号字符串内的 `//`），再检测 `ignoreBuildErrors\s*:\s*true` 与 `ignoreDuringBuilds\s*:\s*true`；
  2. `packageManager` 漂移：比较根 `package.json#packageManager` 与子应用 `package.json#packageManager`，若子应用在工作区内声明与根不同（或根未声明但子应用独立固定）则报 `SUBPACKAGE_PACKAGE_MANAGER_DRIFT`；
  3. 浮动依赖：扫描 `dependencies` / `devDependencies` 值精确等于 `"latest"` 或 `"*"` 的包名；
  4. 占位测试脚本：除 `passWithNoTests` 外，检测 `scripts.test` 命中 `no test specified` 且含 `exit 1`（或根与子应用均无有效测试脚本时的占位失败脚本）；
  5. 环境变量卫生：仅检查 `.env.example` / `.env.schema` 的键名（只读按行提取 `KEY=` 左侧标识符），绝不读取真实 `.env` 密钥或输出等号后的值；公开前缀 `NEXT_PUBLIC_` / `VITE_` / `NUXT_PUBLIC_` / `PUBLIC_` 键名若匹配 `SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN|API_KEY|AUTH_KEY|DATABASE_URL|DIRECT_URL|SIGNING_KEY` 则触发 `ENV_HYGIENE_RISK`（`error` 级别，对应 G05 不可豁免红线）。
- **Rationale**: 满足宪章 IV 安全底线（零代码执行、零密钥泄漏、零目标写入）与 V 诚实评估要求。
- **Alternatives considered**: 使用动态 `import()` 加载 `next.config.mjs`。被拒绝：绝对禁止在只读审计中执行不可信目标仓库代码。

## 4. Decision: `react-nextjs` 适配器与显式 `--adapter` 选择机制

- **Decision**:
  - 在 `adapters/registry.json` 新增 `react-nextjs`（上游锁定 `create-next-app@15.3.2`，非交互参数数组 `--ts --tailwind --eslint --app --src-dir --import-alias @/* --use-pnpm --skip-install --disable-git --yes`）；
  - `plan.mjs` 与 `create.mjs` 新增可选参数 `--adapter=<id>`；传入 `--adapter=react-nextjs` 可推导 `framework=react, preset=web`，与显式传入冲突参数时返回 `ADAPTER_MISMATCH`；
  - 未传 `--adapter` 时，`--framework=react --preset=web` 继续默认选中 `react-start`（保持既有脚本与测试 100% 向后兼容），并在 `plan` 输出中附带 `alternativeAdapters: ["react-nextjs"]`；
  - `react-nextjs` 模板将纯数据结构与入参校验放于 `src/shared/contracts.ts`，Route Handlers 位于 `src/app/api/{v1/ping,health,info}/route.ts`（合法遵循 `app -> shared` 边界），服务端环境边界放于 `src/server/env.ts`（客户端误引即被 G02 阻断），错误恢复与 404 放于 `src/app/error.tsx` 与 `src/app/not-found.tsx`。
- **Rationale**: 既不破坏任何存量自动化调用，又让 Next.js App Router 成为一等公民；且模板与现有 `check-boundaries.mjs`、`check-dist.mjs --dist-dir=.next/static --ssr-client` 无缝契合。
- **Alternatives considered**: 修改 `--preset=nextjs`。被拒绝：破坏 `spa | web` 的跨框架抽象正交性（Next.js 与 TanStack Start 同属 React `web` 形态下的不同框架适配器）。
