# 日志工程核心标准（L1–L3）

本规范定义技术栈无关的 **L1（应用日志基础）**、**L2（日志治理）** 与 **L3（请求关联与上下文）** 统一契约，适用于所有语言、框架与部署形态。

---

## 1. L1 · 应用日志基础

### 1.1 统一 Logger 与输出流分离

1. **单一 Logger 入口**：服务必须通过统一受控 Logger 工厂初始化实例（支持 `child` 绑定静态 `module`）；除启动早期不可逆致命异常外，生产业务代码禁止散落裸 `console.log`、`print`、`fmt.Println`、`System.out.println`。
2. **Twelve-Factor 流分离**：
   - **长驻网络服务（Web / API / Worker）**：向 `stdout`（或按等级分 `stdout`/`stderr`）输出单行结构化日志，由容器/运行环境负责采集与轮转。
   - **CLI 工具**：命令业务结果输出至 `stdout`，全部诊断日志必须输出至 `stderr`（默认等级 `warn`），确保 `cli --json | jq` 永不被日志行破坏。
   - **传统主机文件日志**：仅当运行环境缺乏 `stdout`/journald 采集时落盘，必须配置按大小与保留份数的受控轮转及权限收紧（`0640`/`0600`）。
3. **开发与生产差异**：
   - **生产 / 预发 / 测试**：强制单行 **JSON Lines / NDJSON**，禁止彩色 ANSI 控制符、多行缩进美化或自由拼接文本。
   - **本地开发**：允许人类可读美化格式，但**必须复用与生产完全相同的脱敏与字段清洗管线**。

### 1.2 时间、性能、故障隔离与优雅退出

- **时间与时区**：统一使用 **UTC**；推荐 RFC 3339 / ISO 8601 字符串（`2026-12-21T08:00:00.123Z`），存量生态保留 Unix 毫秒戳（如 Pino 默认 `time`）时须全服务统一并由查询端显式适配；禁止无时区本地时间。
- **异步与性能**：优先缓冲/异步非阻塞输出；严禁在请求热路径同步发起远端 HTTP 推日志，防止日志平台抖动拖垮业务。
- **故障隔离**：日志目标流报错、磁盘满、循环引用或序列化失败**严禁抛出打断业务或掩盖原异常**，亦不得回退裸打印原始对象。
- **优雅退出与刷新**：收到 `SIGTERM` / `SIGINT` 后按“停接新请求 → 等待在途请求完成 → 有界 `flush()` 刷新日志缓冲 → 退出”执行；容器停机宽限期（如 `--time 15` / `stop_grace_period`）须大于应用刷新与采集尾读裕量。

---

## 2. L2 · 日志治理与规范数据契约

### 2.1 规范字段模型（与 OpenTelemetry 语义对齐）

新建项目推荐使用下表规范字段；存量项目尊重既有字段名（如 `time`/`msg`/`traceId`），在契约文档中登记映射关系而不做无意义破坏性重命名：

| 类别 | 规范字段 | OTel 对应概念 | 类型 | 必填性 | 约束与示例 |
| --- | --- | --- | --- | --- | --- |
| 基础信封 | `timestamp`（或 `time`） | `Timestamp` | RFC3339 UTC string / epoch ms number | **MUST** | 同服务类型恒定 |
| 基础信封 | `level` | `SeverityText` / `SeverityNumber` | 固定枚举 string 或 Pino number | **MUST** | 跨环境一致 |
| 基础信封 | `service` | `service.name` | string | **MUST**（多服务/集中场景） | 小写短横线，如 `order-api` |
| 基础信封 | `env` | `deployment.environment.name` | string | **MUST**（M3+） | 低基数枚举：`development`/`test`/`staging`/`production` |
| 基础信封 | `release` | `service.version` | string | **SHOULD**（M2+） | 不可变镜像标签或 Git SHA；部署注入，禁止业务覆写 |
| 基础信封 | `instance` | `service.instance.id` | string | **MAY** | 仅存正文或 Structured Metadata，**严禁建为高基数流标签** |
| 事件语义 | `module` | `InstrumentationScope.name` | string | **MUST**（M2+） | 静态小写标识（`^[a-z][a-z0-9_.-]{0,63}$`） |
| 事件语义 | `event` | `EventName` | string | **MUST**（M2+） | 静态小写事件名（如 `http_request`），严禁拼入动态 ID |
| 事件语义 | `msg` | `Body` | string | **MUST** | 简短说明；筛选与聚合一律以 `event` 为准 |
| 请求关联 | `traceId`（或 `trace_id`） | `TraceId` | string | **MUST**（请求/任务期间） | 无上下文事件省略，不填空字符串 |
| 请求关联 | `spanId`（或 `span_id`） | `SpanId` | string | **SHOULD**（微服务/OTel） | 16 位小写十六进制 |
| 请求关联 | `requestId` | `request.id` | string | **MAY** | 需区分单跳网关请求与跨服务 Trace 时并存 |
| HTTP 访问 | `method` / `path` / `status` / `durationMs` | `http.request.method` / `http.route` / `http.response.status_code` | string / string / int / number | **MUST**（HTTP 访问） | `path` 须归一化路由模板（去 query/fragment）；`durationMs` 用单调时钟、非负 |
| 异常摘要 | `code` / `err` | `error.type` / `exception.*` | string / object | **CONDITIONAL** | `code` 为稳定业务错误码（不填 HTTP 状态）；`err` 为安全摘要 `{type, code, summary}` |

> **字段类型稳定性红线**：同一字段在全服务所有事件中严禁改变 JSON 类型（例如 `durationMs` 不可混用数字与 `"42ms"` 字符串、`err` 不可混用字符串与对象），避免索引映射冲突与数值解析错误。

### 2.2 日志等级语义

| 等级 | 语义 | 典型场景 | 生产默认 |
| --- | --- | --- | --- |
| `fatal` | 进程即将崩溃无法继续服务 | 关键配置缺失启动失败、未捕获顶层致命异常 | 开启，高优告警 |
| `error` | 服务端非预期失败 | HTTP 5xx、未处理异常、依赖不可用、消息进死信 | 开启，参与错误率与告警 |
| `warn` | 可恢复异常、降级或客户端预期错误 | HTTP 4xx（401/403/404/429）、客户端中断、重试恢复 | 开启，关注突增 |
| `info` | 关键生命周期与标准访问/任务终态 | 启停、HTTP 2xx/3xx 访问、后台任务起止摘要 | 默认基线 |
| `debug` | 排障分支细节（仍禁敏感载荷） | 规则命中、缓存状态 | 默认关闭，按需短时开启 |
| `trace` | 高频极细粒度内部追踪 | 循环/协议帧细节 | 仅本地开发按需使用 |

### 2.3 体积、噪音、采样与异常规范

- **体积上限**：单字符串字段先脱敏后截断（建议 `<= 2 KiB` 并附 `[TRUNCATED]`），递归深度 `<= 6`，数组项 `<= 50`，单行 JSON 总长建议 `<= 16 KiB`（防容器运行时 16 KiB 拆行破坏 JSON）。
- **重复日志与采样**：同一异常遵循 **“谁捕获并处理，谁记录一次；向上透传不重复记录”**；`error`/`fatal`/安全事件/审计日志**不得采样丢弃**；超高流量（> 1,000 RPS）成功态 `info` 可按 `traceId` 确定性采样并在查询口径注明采样率。
- **异常与堆栈**：默认输出脱敏摘要 `err: { type, code, summary }`，严禁直接序列化整个 `Error`/`AxiosError`/SQL 驱动对象。4xx 与业务校验失败严禁打堆栈；5xx 确需堆栈时须先脱敏并截断为单行字符串字段（如前 15 帧）。

### 2.4 十类日志边界与合规审计分离

| 日志类型 | 典型出口与边界 |
| --- | --- |
| 应用日志 / 错误日志 | `stdout` JSON；用于排障诊断，允许有限异步抖动容忍，**不充当请求量分母** |
| 访问日志 | 入口统一 `stdout`；**QPS、状态码、错误率、P95 延迟的唯一权威计数来源** |
| 业务事件日志 | 结构化领域里程碑（下单/状态迁移）；严禁泄露明文 PII |
| 安全日志 | 登录失败、鉴权拒绝、权限变更、限流拦截；不可采样，留存更长（90–365 天） |
| **合规审计日志** | **独立持久化存储（只追加/防篡改库或 WORM 对象存储，180 天–7 年）**，严禁用普通应用日志替代 |
| 系统 / 数据库日志 | `journald`/K8s Event 与参数化脱敏后的慢查询/错误日志 |
| 定时 / 队列后台任务日志 | 独立 `jobId`/`runId` 或继承上游 `traceId`，记录起止、终态、耗时与重试/死信原因 |

**普通应用日志 vs 合规审计日志硬分界**：普通应用日志追求低开销尽力投递（Best-effort）且不得阻断业务；合规审计日志要求**强可靠写入、防篡改（Append-only）、记录完整 Who/When/Where/What/Result 要素并满足法定留存与隐私擦除**。两者可通过相同 `traceId` 关联，但存储介质、失败处理与保留策略必须彻底解耦。

---

## 3. L3 · 请求关联与上下文传播

### 3.1 标识体系与标准对齐

- **`traceId`**：全链路主关联键。优先解析 **W3C `traceparent`**（`00-<32hex>-<16hex>-<flags>`）中的 32 位小写 hex；无 W3C 头时依次校验 `X-Trace-Id`、`X-Request-Id`；均缺失或非法时服务端新生成 UUID / 128-bit hex。
- **`spanId`**：16 位小写 hex，微服务与 OTel 场景标识当前子操作。
- **`requestId` / `correlationId`**：单跳网关请求 ID 与异步消息/长流程（如 MQ、Webhook、多轮任务 `runId`）业务关联 ID。
- **日志关联 vs 分布式追踪**：日志关联以极低成本通过 `traceId` 串联离散日志，满足单体与中小微服务排障；当调用链 > 5 跳需火焰图/跨网段微秒瀑布图时再引入完整 Tracing（Tempo/Jaeger）。采用 W3C `traceparent` + `traceId`/`spanId` 可实现未来零改造演进。

### 3.2 入站校验、跨边界传播与响应头回传

1. **严格入站白名单**：去除首尾空白后仅接受符合 W3C 规范或 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` 的单值头，拒绝多值、控制字符、换行与常见凭据前缀（`Bearer`/`Basic`/`sk-`/`ghp_` 等）。非法值静默丢弃并新生成，不回显、不写日志、不改变业务状态；客户端透传 ID 不可用作身份或幂等凭证。
2. **上下文传播**：进程内用异步/线程作用域（Node `AsyncLocalStorage`、Python `contextvars`、Go `context.Context`、Java `MDC` 配合线程池清理）；出站 HTTP 自动注入 `traceparent`；MQ 写入消息头并在消费入口恢复；定时任务在入口生成独立 `runId`。Logger 受保护上下文键（`traceId`、`release`）禁止被业务日志字段覆写。
3. **尽早写响应头**：在 HTTP 入口写入 `X-Trace-Id`（覆盖 2xx、3xx 重定向、4xx 鉴权失败、404、5xx 与流式响应），不可变响应头须通过安全克隆保留全部 `Set-Cookie` 与无正文状态码（`101`/`204`/`205`/`304`）。

### 3.3 HTTP 单次访问去重与防重复统计铁律

1. **互斥终态守卫**：入口中间件使用单次完成标记（one-shot guard）协调响应 `finish`、连接提前 `close` 与异常 `catch`，保证每次请求**有且仅有 1 条**访问事件：
   - 正常获得 HTTP 响应（含 3xx/4xx/5xx）→ `http_request`（2xx/3xx=`info`，4xx=`warn`，5xx=`error`）；
   - 连接提前中断未完成 → `http_request_failed`（`level=warn`, `reason=aborted`）；
   - 未捕获异常抛出 → `http_request_failed`（`level=error`, `reason=exception`, `err=安全摘要`）。
2. **诊断与访问分层**：内部异常映射可记录 `api_error` 等诊断事件（复用同 `traceId`），但**所有请求量、5xx 数、错误率与 P95 延迟统计一律仅计访问事件**，严禁按 `level >= error` 行数统计错误请求数。
3. **跨边界不重记**：仅在应用最外层入口记 1 次访问事件；SSR 或内部模块化边界仅恢复上下文，不二次输出访问日志。
