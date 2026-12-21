# Data Model: `frontend-init` v0.5.0 审计与 Next.js 适配

**Feature**: `015-frontend-init-audit-nextjs`

## 1. `RootInheritance`（仓库根继承与工具链探测）

| 字段 | 类型 | 说明与约束 |
| --- | --- | --- |
| `isWorkspace` | `boolean` | 是否为工作区（`pnpm-workspace.yaml` 或根 `package.json#workspaces`） |
| `lockfiles` | `string[]` | 根级识别到的锁文件名列表 |
| `packageManagers` | `string[]` | 锁文件对应的包管理器去重列表 |
| `lockfileConflict` | `boolean` | `packageManagers.length > 1` 时为 `true` |
| `rootPackageManager` | `string \| null` | 根 `package.json#packageManager` 原始声明（缺失为 `null`） |
| `hasBiome` | `boolean` | 根存在 `biome.json` 或 `biome.jsonc` |
| `hasPrettier` | `boolean` | 根存在 `.prettierrc*` 或 `prettier.config.*` |
| `hasEslint` | `boolean` | 根存在 `eslint.config.*` 或 `.eslintrc*` |
| `hasOxlint` | `boolean` | 根存在 `oxlint.config.*` / `.oxlintrc.json` 或直接依赖 `oxlint`/`ultracite` |
| `hasOxfmt` | `boolean` | 根存在 `oxfmt.config.*` / `.oxfmtrc.json` 或直接依赖 `oxfmt`/`ultracite` |
| `hasUltracite` | `boolean` | 根直接依赖 `ultracite` |
| `hasKnip` | `boolean` | 根存在 `knip.json` / `knip.config.*` 或直接依赖 `knip` |
| `hasGitHooks` | `boolean` | 根存在 `lefthook.yml`/`.lefthook.yml`/`.husky`/`.githooks` 或 `simple-git-hooks` |
| `hasTsconfig` | `boolean` | 根存在 `tsconfig.json` 或 `tsconfig.base.json` |
| `hasCiWorkflow` | `boolean` | 根存在 `.github/workflows` |
| `hasNodeEngine` | `boolean` | 根 `package.json#engines.node` 非空 |

## 2. `AuditDiagnostic`（只读反例与卫生诊断项）

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `code` | `enum` | `NEXT_IGNORE_BUILD_ERRORS` \| `NEXT_IGNORE_ESLINT_DURING_BUILDS` \| `SUBPACKAGE_PACKAGE_MANAGER_DRIFT` \| `FLOATING_LATEST_DEPENDENCY` \| `PLACEHOLDER_TEST_SCRIPT` \| `ENV_EXAMPLE_MISSING` \| `ENV_PUBLIC_SECRET_KEY` |
| `severity` | `"error" \| "warning"` | 门禁阻断类为 `"error"`；缺失 `.env.example` 为 `"warning"` |
| `area` | `"W01" \| "W06" \| "W07"` | 关联的工程基线领域 |
| `gate` | `"G01" \| "G03" \| "G04" \| "G05"` | 关联的阻断门禁 |
| `file` | `string` | 相对目标应用或仓库根的路径（绝不含绝对路径） |
| `symbol` | `string` | 脱敏标识符（如依赖名、脚本名、配置键或环境变量键名，**严禁包含任何值**） |
| `message` | `string` | 中文清晰诊断说明 |

## 3. `AuditAppReport`（单应用审计报告，向后兼容扩展）

保留全部 v0.4.0 字段（`app`, `framework`, `preset`, `evidence`, `hasCtaJson`, `inherited`, `findings`, `gates`, `missingEnhancements`, `missingScripts`），新增：

| 新增字段 | 类型 | 说明与约束 |
| --- | --- | --- |
| `runtime` | `"nextjs" \| "tanstack-start" \| "nuxt" \| "vite-spa" \| "custom-spa" \| "unknown"` | 应用实际运行时分类 |
| `routerStyle` | `"app-router" \| "pages-router" \| "hybrid" \| null` | 仅 Next.js 应用返回路由风格，其余为 `null` |
| `toolchains` | `{ formatters: string[]; linters: string[]; deadCode: string[]; gitHooks: string[] }` | 合并根继承与应用级检测到的具名工具列表（排序去重） |
| `diagnostics` | `AuditDiagnostic[]` | 检出的工程反例与卫生风险列表（无命中时为空数组） |

## 4. `AdapterRegistryEntry`（适配器注册项）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 唯一适配器 ID：`react-vite` \| `vue-vite` \| `react-start` \| `react-nextjs` |
| `framework` | `"react" \| "vue"` | 目标框架 |
| `preset` | `"spa" \| "web"` | 目标形态 |
| `runtime` | `"vite-spa" \| "tanstack-start" \| "nextjs"` | 对应运行时标识 |
| `upstream` | `{ package: string; version: string; argsTemplate: string[] }` | 锁定版本上游 CLI 与参数数组模板 |
| `status` | `"verified-contract" \| "optional-server-contract"` | 契约状态 |
| `typecheckCommand` | `string` | 类型检查命令（`tsc --noEmit` / `vue-tsc --noEmit`） |
| `lintTool` | `string` | 默认推荐静态工具 |
| `componentTestTool` | `string` | 默认组件测试工具 |
