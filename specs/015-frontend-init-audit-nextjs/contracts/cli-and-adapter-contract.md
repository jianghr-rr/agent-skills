# CLI & Adapter Contract: `frontend-init` v0.5.0

**Feature**: `015-frontend-init-audit-nextjs`

## 1. `scripts/plan.mjs` 与 `scripts/create.mjs` 参数契约

### 新增参数

- `--adapter=<id>`（可选）：允许值为 `react-vite`、`vue-vite`、`react-start`、`react-nextjs`。

### 解析与冲突规则

1. **仅传 `--adapter=<id>`（未传 `--framework` / `--preset`）**：
   - 自动按注册表推导 `framework` 与 `preset`；若 `<id>` 不存在，返回 `ADAPTER_NOT_FOUND`（退出码 `1`，零写入）。
2. **同时传 `--adapter=<id>` 与 `--framework` / `--preset`**：
   - 若任一参数与该适配器定义不一致（例如 `--framework=vue --adapter=react-nextjs` 或 `--preset=spa --adapter=react-nextjs`），立即返回 `ADAPTER_MISMATCH`（退出码 `1`，零写入）。
3. **未传 `--adapter`**：
   - 保持既有逻辑：`framework` 必填（缺失返回 `MISSING_FRAMEWORK`）；`preset` 默认 `"spa"`；
   - `vue + web` 返回 `UNSUPPORTED_COMBINATION`（零写入）；
   - `react + web` 默认匹配首个条目 `react-start`（100% 向后兼容），且 `plan` 输出新增 `alternativeAdapters: ["react-nextjs"]`。

## 2. `scripts/audit.mjs` 只读诊断映射契约

| 诊断码 | 触发条件（纯静态只读） | 严重级别 | 影响的 `findings` 与 `gates` |
| --- | --- | --- | --- |
| `NEXT_IGNORE_BUILD_ERRORS` | 去注释后的 `next.config.*` 含 `ignoreBuildErrors: true` | `error` | `W06: "conflict"`, `G03: "conflict"` |
| `NEXT_IGNORE_ESLINT_DURING_BUILDS` | 去注释后的 `next.config.*` 含 `ignoreDuringBuilds: true` | `error` | `W06: "conflict"`, `G03: "conflict"` |
| `SUBPACKAGE_PACKAGE_MANAGER_DRIFT` | Workspace 子应用 `package.json#packageManager` 存在且与根声明不一致 | `error` | `W01: "conflict"`, `G01: "conflict"` |
| `FLOATING_LATEST_DEPENDENCY` | 应用 `dependencies`/`devDependencies` 存在 `"latest"` 或 `"*"` | `error` | `W01: "conflict"`, `G01: "conflict"` |
| `PLACEHOLDER_TEST_SCRIPT` | 应用或（单应用）根 `scripts.test` 命中 `passWithNoTests` 或固定失败占位符（`no test specified` + `exit 1`） | `error` | `W07: "missing"`, `G04: "missing"` |
| `ENV_EXAMPLE_MISSING` | `preset === "web"` 且应用与根均缺少 `.env.example` 与 `.env.schema` | `warning` | 仅记录于 `diagnostics`，不强制覆盖 G05 为失败 |
| `ENV_PUBLIC_SECRET_KEY` | `.env.example` / `.env.schema` 中客户端公开前缀键名含敏感关键词 | `error` | `W07: "conflict"`, `G05: "conflict"`（仅输出键名与相对路径，绝不输出值） |

> 注：当同一领域同时存在多个状态时，优先级为 `conflict > missing > unverified`。

## 3. `scripts/enhance.mjs` 运行时差异化脚本契约

| 目标应用 `runtime` | 写入的 `package.json#scripts["check:dist"]` |
| --- | --- |
| `nextjs` | `node scripts/check-dist.mjs --dist-dir=.next/static --ssr-client` |
| `tanstack-start` | `node scripts/check-dist.mjs --dist-dir=dist/client --ssr-client` |
| 其他（`vite-spa`、`custom-spa`、`nuxt` 等） | `node scripts/check-dist.mjs` |

其余 `check:boundaries`、`release:rehearse`、4 个基础补齐文件、单应用隔离、冲突整组中止与诚实状态输出完全维持不变。
