# __APP_NAME__（React + Next.js App Router）

本项目由 `frontend-init`（`react-nextjs` 可选服务端适配器）按跨框架工程基线（W01–W08 / G01–G10）生成。

## 服务端参考端点

- `GET /api/v1/ping?echo=hello`：返回 `200` 业务信封与 `x-trace-id`
- `GET /api/v1/ping?echo=<超过64字符>`：返回 `400 VALIDATION_ERROR` 与 `x-trace-id`
- `GET /api/health`、`GET /api/info`：直接 JSON（不套业务信封，存活探针不耦合外部数据库）

## 工程门禁与安全边界

- **架构边界（G02）**：`pnpm check:boundaries` 强制校验 `app -> pages -> features -> shared` 单向依赖，并阻止客户端模块导入 `src/server/*`。
- **构建与产物预算（G06）**：`pnpm build && pnpm check:dist` 针对 `.next/static`（`--ssr-client`）核验首屏预算、禁止公开 `.map` 文件与敏感哨兵值，并生成 SHA-256 制品清单。
- **构建门禁红线（G03）**：严禁在 `next.config.*` 中开启忽略 TypeScript 错误或忽略 ESLint 错误开关。
- **环境变量隔离（G05）**：严禁为服务端密钥、数据库地址或认证 Token 添加 `NEXT_PUBLIC_` 前缀。
