# Research: G02 现代边界与 G06 逐路由棘轮

## 1. `package.json#imports` 别名解析
- Decision: 支持 `"#/*": "./src/*"` 字符串及 `{ default: "./src/*", types: "./src/*" }` 对象格式，统一规范为 `{ prefix, target }` 并与 `tsconfig.json#paths` 合并去重。
- Rationale: TanStack Start 与现代 Node/Vite 工程广泛使用 `#/*` 原生子路径导入，避免与 npm scope `@org/*` 混淆。

## 2. 反 Barrel（`entryMode: "direct"`）与跨 Feature 隔离
- Decision: 默认维持 `"barrel"` 保证零破坏性；当 `policy.boundaries.entryMode === "direct"` 时，放行 `app`/`pages -> features/<name>/*`，但无论是否通过 `index.ts` 均阻断 `features/A -> features/B`（`G02-cross-feature-import`）。
- Rationale: 与 `bulletproof-react` 及 Vite tree-shaking 实践对齐，兼顾按需导入性能与模块边界纪律。

## 3. 逐叶子路由 `preloads` 与防劣化棘轮
- Decision: 以标准 JSON 路由清单（`{ routes: { id: { preloads?: string[], children?: string[] } } }`）为确定性输入，计算每条叶子页面路由的祖先链 `preloads` 并集（去重、排除 `/api/` 与非叶子父路由），按路由校验预算；引入 `bundle-baseline.json`（默认 `slackBytes: 1024`）执行防劣化棘轮。
- Rationale: 彻底避免多路由懒加载 SSR 产物按全量 chunk 求和产生的假失败，且纯静态 JSON 解析杜绝执行不可信脚本的安全风险。
