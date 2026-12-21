# __APP_NAME__（React + TanStack Start Web）

本项目由 `frontend-init`（`react-start` 可选服务端适配器）按跨框架工程基线（W01–W08 / G01–G10）生成。

## 服务端参考端点

- `GET /api/v1/ping?echo=hello`：返回业务信封与 `x-trace-id`
- `GET /api/v1/ping?echo=<超过64字符>`：返回 `400 VALIDATION_ERROR` 与 `x-trace-id`
- `GET /health`、`GET /info`：直接 JSON（不套业务信封）
- `GET /metrics`：Prometheus 文本（部署时限制访问范围）
