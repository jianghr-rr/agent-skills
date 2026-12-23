#!/usr/bin/env sh
# 本地 Docker + jq 结构化日志排查命令集（只读参考，请替换 TARGET_CONTAINER 与 TRACE_ID）
# 注意：严禁在管道给 jq 的 docker logs 命令上追加 -t（时间戳前缀会破坏 JSON 格式）

# 1. 按 traceId 精准排查单次请求（仅输出白名单诊断字段，兼容非 JSON 第三方行）
docker logs --since 15m --tail 10000 "${TARGET_CONTAINER:?Set TARGET_CONTAINER}" 2>&1 |
  jq -Rc --arg id "${TRACE_ID:?Set TRACE_ID}" \
    'fromjson? | objects | select((.traceId // .trace_id) == $id) | {time: (.timestamp // .time), level, module, event, method, path, status, durationMs, code, release, traceId: (.traceId // .trace_id)}'

# 2. 查看最近 1 小时的服务端 5xx 与错误/致命诊断行
docker logs --since 1h "${TARGET_CONTAINER:?Set TARGET_CONTAINER}" 2>&1 |
  jq -Rc 'fromjson? | objects | select((.level == "error" or .level == "fatal" or (.level // 0) >= 50) or (.status // 0) >= 500) | {time: (.timestamp // .time), level, module, event, path, status, code, durationMs, traceId: (.traceId // .trace_id)}'

# 3. 查看最近 1 小时耗时 >= 1000ms 的业务慢请求（排除探活与静态资源）
docker logs --since 1h "${TARGET_CONTAINER:?Set TARGET_CONTAINER}" 2>&1 |
  jq -Rc 'fromjson? | objects | select(.event == "http_request" or .event == "http_request_failed") | select((.durationMs // 0) >= 1000 and .path != "/health" and ((.path // "") | startswith("/assets/") | not)) | {time: (.timestamp // .time), method, path, status, durationMs, release, traceId: (.traceId // .trace_id)}'

# 4. 实时跟随规范访问事件
docker logs --tail 50 -f "${TARGET_CONTAINER:?Set TARGET_CONTAINER}" 2>&1 |
  jq -Rc --unbuffered 'fromjson? | objects | select(.event == "http_request" or .event == "http_request_failed") | {time: (.timestamp // .time), method, path, status, durationMs, traceId: (.traceId // .trace_id)}'
