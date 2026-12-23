# 日志查询、分析、看板与告警规范（L6）

本规范定义统一的日志查询口径、首屏看板设计原则、低噪告警规则以及日志（Logs）与专用指标监控（Metrics）的职责边界，避免重复统计、错误分母与误导性延迟计算。

---

## 1. 统计口径防误计五条铁律

1. **请求量只数规范访问事件**：仅统计 `event="http_request"`（与未完成/异常终态 `event="http_request_failed"`），排除健康检查（`/health`）与静态资源（`/assets/*`）。严禁统计全部日志行数。
2. **错误率与 5xx 严禁按 `level="error"` 总行数计数**：单次 500 请求常同时产出内部诊断行（如 `api_error`、`db_query_failed`）与入口访问行（`http_request`）。5xx 分子必须取 `event="http_request" | status=~"5[0-9]{2}"`（外加 `event="http_request_failed" | reason="exception"`），分母取同口径业务访问总数。
3. **精确过滤必经结构化解析**：`|= "<id>"` 仅作高速子串预过滤，精确定位必须加 `| json | __error__="" | traceId="<id>"`（或对应存储的字段精确匹配），避免子串误命中。
4. **数值聚合必须过滤解析错误**：在 Loki 中对耗时执行 `| unwrap durationMs` 后必须再追加 `| __error__=""`，防止字段缺失或类型冲突导致整个分位数曲线中断；延迟计算优先排除 SSE/WebSocket 长连接与静态资源。
5. **无样本（No data）≠ 零错误**：聚合返回空序列时，先核对采集流是否在线与时间范围是否正确，不可直接判定服务零错误。

---

## 2. 本地 / 容器排查与集中平台查询规范

### 2.1 本地与 Docker + `jq` 查询

- 执行 `docker logs` 管道给 `jq` 时**严禁加 `-t` 参数**（`-t` 会在每行 JSON 前附加时间戳，破坏整行 JSON 解析）。
- 使用 `jq -Rc 'fromjson? | objects | ...'` 容忍容器输出中混入的第三方非 JSON 诊断行，且仅投影必要白名单诊断字段，避免在终端或报告中回显大段无关正文。
- 可直接参考 [Docker + jq 查询库](../assets/queries/docker-jq-recipes.sh) 与 [Loki LogQL 查询库](../assets/queries/loki-logql-recipes.logql)。

### 2.2 按故障目标的分步查询顺序

1. **有 `traceId`（单次请求排错）**：选 15 分钟短窗 → 按 `traceId` 查访问行（确认 `status`、`path`、`durationMs`、`release`）→ 查同 `traceId` 诊断行（确认 `module`、`code`、`err.type`）。
2. **无 `traceId`（全局异常定位）**：先查 1 小时内 `status=~"5[0-9]{2}"` 与 `event="http_request_failed"` 的分布 → 抽出高频失败请求的 `traceId` 下钻 → 按 `release` 对比发布前后错误率与 P95 是否突变。

---

## 3. 标准首屏日志看板设计（6 面板基线）

预置看板应设为**只读**（`editable: false`）、绑定固定数据源 UID（如 `app-loki`），并提供 `environment`、`release`、`traceId` 顶栏变量：

| 面板 | 类型 | 口径与核心用途 |
| --- | --- | --- |
| **1. 业务请求量** | Time series | `sum(count_over_time(... \| event="http_request" \| path != "/health" \| path != "/assets/*" [1m]))`，衡量业务流量与采集存活 |
| **2. HTTP 5xx 响应数** | Time series | 仅统计 `event="http_request"` 且 `status=~"5[0-9]{2}"`，绝不混入 `api_error` |
| **3. 异常与中断数** | Time series | 按 `reason` 分组统计 `event="http_request_failed"`（区分 `exception` 与 `aborted`） |
| **4. P95 请求延迟** | Time series | 排除探活与静态资源，双过滤 `__error__=""` 后 `quantile_over_time(0.95, ... \| unwrap durationMs ... [5m]) by ()` |
| **5. 慢请求列表** | Logs | `event="http_request"` 且 `durationMs > 1000`（排除探活/静态资源），用于快速复制 `traceId` 下钻 |
| **6. 最近错误与诊断** | Logs | `level=~"error|fatal|50|60"` 或 `status=~"5[0-9]{2}"`，用于快速浏览故障线索 |

---

## 4. 低噪告警规则与降噪设计

### 4.1 推荐告警基线（M4+）

| 告警规则 | 触发条件建议 | 持续评估窗（`for`） | 严重级别 |
| --- | --- | --- | --- |
| **服务端 5xx 持续升高** | 5xx 请求数或 5xx 占比超过阈值（配最小请求基数防低流量误报） | `3m`–`5m` | Critical / High |
| **进程致命错误（`fatal`）** | 任意 `level="fatal"` 或 `server_shutdown_failed` 出现 | `0m`–`1m` | Critical |
| **日志采集断流** | 目标生产流在预期活跃窗口内 `absent_over_time` 持续无样本 | `5m`–`10m` | High |
| **合规审计写失败** | 审计存储写入失败事件（如 `audit_write_failed`）出现 | `1m` | Critical |
| **磁盘容量水位** | 日志宿主机或存储卷使用率 `> 80%`（预警） / `> 90%`（紧急） | `5m` | Warning / Critical |

### 4.2 降噪四要素

1. **持续窗与最小分母**：为错误率告警设置最小样本量（如 5 分钟内至少 20 次请求），避免凌晨 1 次探测失败触发 100% 错误率告警。
2. **分组聚合**：按 `service_name`、`environment` 分组通知，不在单次故障风暴中发几十条分散消息。
3. **依赖抑制**：当“采集断流”触发时，抑制下游依赖日志聚合的次级告警。
4. **绝不对单次预期 4xx 告警**：仅在 401/403/429 出现远超基线的安全攻击突增时触发安全告警。

---

## 5. Logs vs Metrics 职责边界

| 能力需求 | 推荐载体 | 原因 |
| --- | --- | --- |
| 按 `traceId` / `release` / 错误码定位单次故障根因 | **Logs** | 需要离散上下文事件与精确字段下钻 |
| 中小流量（< 200 RPS）轻量看板与发布后 15 分钟观察 | **Logs** | 零额外指标系统维护成本 |
| 高吞吐（> 500–1,000 RPS）全局 QPS、SLO 长期统计（30–365 天）、高精度直方图 P99 | **Metrics（Prometheus/Mimir）** | 专用时序引擎存储与查询效率远高于日志扫描 |
| 主机 CPU/内存/磁盘/网络 IO、容器资源与 Runtime 指标 | **Metrics** | 结构化指标原生态，严禁用日志定时打印主机资源 |
| 稀有致命事件、安全拦截突增、死信队列告警 | **Logs** | 事件驱动，需要附带错误码与关联 ID |
