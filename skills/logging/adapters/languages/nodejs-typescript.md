# 语言适配器：Node.js / TypeScript

> **契约状态**：`verified-contract`（P0）  
> **核心基线**：遵循 [核心标准](../../references/core-standards.md) 与 [安全与隐私](../../references/security-privacy.md)  
> **运行时前提**：Node.js `>= 20`（推荐 `>= 22.13`），原生支持 `node:async_hooks` `AsyncLocalStorage` 与 `performance.now()`

---

## 1. 项目探测信号

执行 `inspect` / `audit` / `enhance` 时，优先只读检查：
- `package.json` 依赖：`pino`、`pino-http`、`pino-pretty`、`winston`、`bunyan`、`@opentelemetry/api`、`@opentelemetry/sdk-node`；
- 框架入口：Express、Fastify、Koa、NestJS、Hono、Next.js / Vite SSR / Node `http.createServer`；
- CLI 入口：`bin` 字段与命令行输出模块（核查是否把诊断日志误打进 `stdout`）；
- 现有 `console.log`/`console.error` 分布与容器 `Dockerfile` / `compose.yaml` 轮转参数。

---

## 2. 统一 Logger 工厂与存量库兼容策略

### 2.1 新项目首选：Pino

- **生产默认**：直接向 `process.stdout` 输出单行 JSON（零美化、零 ANSI 颜色）；
- **本地开发**：仅在显式 `NODE_ENV === "development"` 且未传入自定义 `destination` 时按需解析 `pino-pretty`（找不到时静默回退 JSON，不因缺开发依赖崩溃）；**美化模式必须复用同一脱敏包装层**；
- **关键配置**：
  - `level`: 读取 `options.level ?? process.env.LOG_LEVEL ?? "info"`；
  - `redact`: 配置顶层与一层嵌套常见敏感路径作为兜底，主防线由包装层递归脱敏完成；
  - `mixin()`: 自动注入当前 `AsyncLocalStorage` 上下文与经校验的 `release` 标签；
  - 挂载 `destination.on("error", () => {})` 吸收写入异常，防止日志目标故障导致进程未捕获崩溃。

### 2.2 存量项目兼容：Winston（尊重现状，不强行换库）

若项目已深度使用 **Winston**，严禁为“统一用 Pino”推倒重写；按等价契约原地增量补齐：
1. 生产环境使用 `winston.format.combine(winston.format.timestamp(), contextFormat(), sanitizeFormat(), winston.format.json())` 确保单行 JSON 与 UTC ISO 时间戳；
2. `contextFormat()` 从 `AsyncLocalStorage.getStore()` 注入 `traceId`/`spanId`/`release` 并防止业务 `meta` 覆写受保护键；
3. `sanitizeFormat()` 执行与 §4 相同的四道脱敏防线；
4. 仅在 `NODE_ENV === "development"` 切换 `colorize()` + `simple()`，且放在 `sanitizeFormat()` **之后**。

---

## 3. 异步请求上下文传播与受保护字段

使用 Node 原生 `AsyncLocalStorage` 隔离并发请求与异步调用链：

```ts
import { AsyncLocalStorage } from "node:async_hooks";

export interface LogContext {
  readonly traceId: string;
  readonly spanId?: string;
  readonly runId?: string;
}

const storage = new AsyncLocalStorage<LogContext>();

export function runWithLogContext<T>(ctx: LogContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export function getLogContext(): LogContext | undefined {
  return storage.getStore();
}
```

- **受保护字段防覆写**：在 Logger 包装层中，对 `traceId`、`spanId`、`release`、`runId` 等受保护键，业务传入对象若尝试覆盖应先剔除再合并当前上下文值，确保上下文不可伪造或串号。
- **静态元字段校验**：`child({ module })` 绑定 `module` 时校验 `^[a-z][a-z0-9_.-]{0,63}$` 并锁定，避免动态值污染模块维度。
- **跨包/SSR 边界**：若构建产物导致多份模块实例无法共享同一 `AsyncLocalStorage`，入口把选定 `traceId` 写入内部请求头，在子边界恢复上下文，但**严禁重复记录访问事件**。

---

## 4. 四道脱敏防线与安全异常摘要

在调用底层 `pino` / `winston` 写入前，对参数对象、`child` 绑定、插值消息及异常统一执行非破坏性清洗（不修改调用方原对象）：

1. **键名归一化递归脱敏**：
   - 归一化规则：`key.toLowerCase().replace(/[-_\s]+/g, "")`；
   - 合法数值计数白名单：`totalTokens`、`inputTokens`、`outputTokens`、`promptTokens`、`completionTokens`、`cachedTokens`、`tokenCount`、`maxTokens`（仅当值为 `null` 或 `typeof v === "number" && Number.isFinite(v)` 时放行）；
   - 其余命中 `password`/`passwd`/`secret`/`apikey`/`authorization`/`cookie`/`setcookie`/`privatekey`/`connectionstring`/`databaseurl`/`webhook`/`token` 词根的字段统一替换为 `"[REDACTED]"`；
   - 使用 `WeakSet` 检测循环引用返回 `"[CIRCULAR]"`，深度上限默认 `6`（超深返回 `"[MAX_DEPTH]"`），数组上限 `50`（截断附 `"[TRUNCATED]"`），函数/Symbol/NaN 返回 `"[UNSERIALIZABLE]"`。
2. **自由文本兜底**：对字符串与 `msg` 清洗内嵌 URL 凭据（`protocol://user:pass@`）、`Bearer`/`Basic` 鉴权段、常见前缀令牌（如 `sk-`、`ghp_`/`gho_`/`ghs_`/`ghr_`、三段式 JWT）及查询串/键值敏感赋值。
3. **先脱敏后 UTF-8 安全截断**：按字节上限（默认 `2048` 字节）沿 Unicode 码点安全截断并附 `"[TRUNCATED]"`，不截断半个多字节字符。
4. **安全异常摘要**：对 `err` 或 `Error` 实例提取 `{ type: error.name, code?: safeCode }`（仅接受匹配 `^[A-Za-z0-9_.-]{1,64}$` 的错误码）；严禁把原始 `AxiosError.config`、`Error.cause` 或带参 SQL 直接序列化进日志；包装层自身发生任何异常时回落记录 `"[REDACTION_FAILED]"`，绝不抛错影响业务或回退 `console.log`。

---

## 5. HTTP 单次访问去重、响应头与路由归一化

1. **入站追踪 ID 解析顺序**：
   - 优先解析合法的 W3C `traceparent`（提取 32 位 hex `traceId` 与 16 位 hex `spanId`）；
   - 其次依次检查单值 `x-trace-id`、`x-request-id`，仅接受去空白后匹配 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` 且不以 `Bearer`/`Basic`/`sk-`/`ghp_` 等凭据前缀开头的值；
   - 均缺失或非法时调用 `crypto.randomUUID()` 生成，非法值静默丢弃不回显。
2. **路由模板归一化**：先剥离 `?` 与 `#`，优先使用框架匹配的路由模板（如 Fastify `req.routeOptions.url`、Express `req.route?.path`），静态前缀归一为 `/assets/*`，未知路由统一记为 `"<unmatched>"`，严禁记录含动态凭据或查询串的原始 URL。
3. **单次完成守卫（One-Shot Guard）**：
   - 在请求入口记录 `startedAt = performance.now()`；
   - 用布尔标志 `completed` 协调 `res.once("finish")`、`res.once("close")` 与 `catch (error)`：
     - `finish` → 输出 1 条 `event: "http_request"`（2xx/3xx=`info`、4xx=`warn`、5xx=`error`），`durationMs` 非负保留两位小数；
     - `close` 且 `!completed` → 输出 1 条 `event: "http_request_failed"`（`level: "warn"`, `reason: "aborted"`）；
     - `catch` 且 `!completed` → 输出 1 条 `event: "http_request_failed"`（`level: "error"`, `reason: "exception"`, `err: sanitizeErrorSummary(error)`）后再重新抛出。
4. **不可变 Web `Response` 安全克隆**：在 Fetch / Web Standards / SSR 中间件追加 `x-trace-id` 响应头时，若 `response.headers.set()` 因只读抛出异常，必须克隆新 `Headers` 并通过 `response.headers.getSetCookie()` 逐条保留全部 `Set-Cookie`，对无正文状态码（`101`/`204`/`205`/`304`）传 `body = null`。

---

## 6. CLI 流分离与优雅退出刷新

- **CLI 诊断流分离**：CLI 进程初始化 Logger 时指定 `destination = pino.destination({ fd: 2, sync: false })`（写 `stderr`）且默认 `level: "warn"`，业务 JSON 或文本结果独占 `stdout`。
- **优雅退出刷新**：监听 `SIGTERM` 与 `SIGINT`，按序停止接收新连接 → 等待在途请求结束 → 调用 `logger.flush()`（对异步 destination 设超时保护，如 `2000 ms`）→ 正常退出；容器部署时配置 `stop_grace_period` / `docker stop --time 15` 留出缓冲与采集尾读时间。

---

## 7. OpenTelemetry 与 W3C Trace Context 桥接点

- 出站 HTTP 请求（`fetch` / `undici` / `axios`）统一拦截注入 `traceparent`（若处于 W3C 上下文）或 `x-trace-id`；
- 未来接入 `@opentelemetry/sdk-node` 时，可直接从 `trace.getActiveSpan()?.spanContext()` 读取 `traceId` 与 `spanId` 注入 Pino `mixin()`，或接入 `@opentelemetry/instrumentation-pino` 零破坏桥接至 OTLP 管线，应用业务调用点无需重写。
