# 02 · 日志工程核心标准（L1–L3）

> **关联文档**：[设计包总览](README.md) · [总体架构](01-architecture-and-skill-design.md) · [安全与隐私规范](06-security-and-privacy.md) · [质量门禁](07-quality-gates-and-evals.md)

本规范定义技术栈无关的 **L1（应用日志基础）**、**L2（日志治理）** 与 **L3（请求关联与上下文）** 核心契约，作为所有语言适配器的统一实施准则与审计基线。

---

## 1. L1 · 应用日志基础规范

### 1.1 统一 Logger 与输出流分离

1. **统一入口**：每个服务/模块必须通过单一受控 Logger 工厂创建实例（支持 `child` 绑定模块名）；除启动早期不可逆致命崩溃外，生产代码禁止散落裸 `console.log`、`print`、`fmt.Println`、`System.out.println`。
2. **Twelve-Factor 流分离原则**：
   - **长驻网络服务（Web/API/Worker）**：默认向 `stdout`（或按等级分 `stdout`/`stderr`）输出结构化单行日志；容器与系统层负责收集与轮转，应用本身不管理宿主机日志切割。
   - **CLI 工具**：命令业务数据输出至 `stdout`，全部诊断日志必须输出至 `stderr`（默认等级 `warn`），确保 `tool --json | jq` 管道永不被日志行破坏。
   - **非容器/传统主机文件日志**：仅当运行环境缺乏 `stdout`/journald 采集或明确要求落盘时写本地文件，且必须配合受控轮转（按大小 + 时间 + 保留份数）与权限收紧（`0640` / `0600`）。
3. **开发与生产环境差异**：
   - **生产/预发/测试环境**：强制单行 **JSON Lines / NDJSON**（严禁彩色 ANSI 转义码、多行美化缩进或拼接自由文本）。
   - **本地开发环境**：允许人类可读美化输出（如 `pino-pretty` / 控制台彩色格式），但**必须复用同一条脱敏与字段校验管线**，不得因开发美化而绕过脱敏逻辑。

### 1.2 时间、性能与优雅退出

| 维度 | 标准要求 | 说明与反模式 |
| --- | --- | --- |
| **时间与时区** | 统一使用 **UTC**；推荐 RFC 3339 / ISO 8601 毫秒或纳秒字符串（`2026-12-21T08:00:00.123Z`），存量生态保留 Unix 毫秒戳（如 Pino 默认 `time`）时须在同一项目内保持一致并由查询端显式适配 | 禁止使用无时区本地时间字符串（如 `2026-12-21 16:00:00`），避免跨区与夏令时错乱 |
| **异步与非阻塞** | 高吞吐服务优先采用缓冲/异步写入或零拷贝序列化；禁止在请求热路径中同步执行远端 HTTP 推日志 | 应用不直连日志存储写阻塞网络请求，防止日志平台抖动拖垮业务 |
| **异常隔离** | 日志写入失败、目标流关闭、循环引用或序列化异常**严禁抛出打断业务逻辑**，亦不得回退打印原始未脱敏对象 | 挂载 destination `error` 吸收器；序列化失败输出固定安全占位符 |
| **优雅退出与刷新** | 收到 `SIGTERM` / `SIGINT` 时，按“停止接新请求 → 等待在途请求结束 → 有界刷新日志缓冲（`logger.flush()`，设超时上限）→ 退出”顺序执行；容器停机等待时间（如 `stop_grace_period` / `--time 15`）须大于应用刷新与采集尾读裕量 | 禁止直接 `kill -9` 或在刷新完成前强制退出导致关键尾日志丢失 |

---

## 2. L2 · 日志治理与规范数据契约

### 2.1 规范字段模型（与 OpenTelemetry 语义对齐）

兼顾简洁实用与 OpenTelemetry Logs Data Model / Semantic Conventions 平滑演进，采用**扁平 JSON 顶层字段 + OTel 逻辑映射**双轨兼容原则：存量项目尊重既有字段命名（如 Pino `time`/`level`/`msg`、`traceId`），新建项目推荐统一以下规范字段：

| 类别 | 规范字段名 | OTel 对应概念 | 类型 | 必填性 | 约束与示例 |
| --- | --- | --- | --- | --- | --- |
| **基础信封** | `timestamp`（或存量 `time`） | `Timestamp` | string (RFC3339 UTC) / number (epoch ms) | **MUST** | 单项目统一类型，禁止混用 |
| **基础信封** | `level` | `SeverityText` / `SeverityNumber` | string (`debug`/`info`/`warn`/`error`/`fatal`) 或 Pino 数字 | **MUST** | 固定枚举，跨环境一致 |
| **基础信封** | `service` | `service.name` | string | **MUST**（多服务/集中场景） | 小写短横线稳定服务名，如 `order-api` |
| **基础信封** | `env` | `deployment.environment.name` | string | **MUST**（M3+） | 固定低基数枚举：`development`/`test`/`staging`/`production` |
| **基础信封** | `release` | `service.version` | string | **SHOULD**（M2+） | 不可变镜像标签或 Git SHA（如 `v1.4.2`、`sha-a1b2c3d`）；由部署注入，禁止业务覆写 |
| **基础信封** | `instance` | `service.instance.id` | string | **MAY** | 容器/Pod/主机实例标识；**仅存正文或 Structured Metadata，严禁建为高基数索引标签** |
| **事件语义** | `module` | `InstrumentationScope.name` | string | **MUST**（M2+） | 稳定小写模块名（`^[a-z][a-z0-9_.-]{0,63}$`），如 `http`、`auth`、`worker` |
| **事件语义** | `event` | `EventName` | string | **MUST**（M2+） | 稳定小写事件标识（如 `http_request`、`job_failed`），严禁拼入动态 ID 或用户输入 |
| **事件语义** | `msg` | `Body` | string | **MUST** | 人类可读简短说明；统计与筛选一律以 `event` 为准，不靠正则猜 `msg` |
| **请求关联** | `traceId`（或 `trace_id`） | `TraceId` | string | **MUST**（请求/任务期间） | 无上下文（如启动/停机）时省略，不填空字符串 `""` |
| **请求关联** | `spanId`（或 `span_id`） | `SpanId` | string | **SHOULD**（微服务/OTel） | 16 位小写十六进制；开启分布式追踪时与 `traceId` 成对输出 |
| **请求关联** | `requestId`（可选） | `request.id` | string | **MAY** | 仅当需要区分“单跳 HTTP 请求 ID”与“跨服务全链路 Trace ID”时并存 |
| **HTTP 访问** | `method` / `path` / `status` / `durationMs` | `http.request.method` / `http.route` / `http.response.status_code` | string / string / int / number | **MUST**（HTTP 访问事件） | `path` 必须为归一化路由模板（如 `/orders/:id`、`/assets/*`、`<unmatched>`），严禁含 query/fragment；`durationMs` 用单调时钟计算，非负 |
| **异常摘要** | `code` / `err` | `error.type` / `exception.*` | string / object | **CONDITIONAL** | `code` 为稳定业务错误码（不填 HTTP 状态码）；`err` 为脱敏后结构化摘要 `{type, code, summary}` |

> **字段类型稳定性红线**：同一字段在所有事件中**严禁改变 JSON 类型**（例如 `durationMs` 不能有时是数字 `42.5`、有时是字符串 `"42.5ms"`；`err` 不能有时是字符串、有时是对象），否则会导致 Elasticsearch 映射冲突或 Loki `unwrap` 失败。

### 2.2 日志等级使用标准

| 等级 | 语义边界 | 典型场景 | 生产默认策略 |
| --- | --- | --- | --- |
| `fatal` | 进程无法继续提供服务，即将崩溃退出 | 核心配置缺失无法启动、未捕获顶层致命异常 | 必开、必触发高优告警 |
| `error` | 服务端非预期失败，影响本次请求或任务完成 | HTTP 5xx、未处理异常、依赖数据库/下游不可用、队列死信 | 必开、参与错误率与告警 |
| `warn` | 可恢复异常、降级或预期内的客户端/边界错误 | HTTP 4xx（如 401/403/404/429）、客户端提前断开、重试后成功、接近限流阈值 | 必开、监控异常突增而非单次告警 |
| `info` | 关键生命周期与标准访问/业务状态里程碑 | 服务启停、HTTP 2xx/3xx 访问汇总、后台任务开始/结束摘要 | 生产默认基线等级 |
| `debug` | 开发与排障期细节状态（禁止包含敏感载荷） | 分支决策、缓存命中细节、参数归一化结果 | 生产默认关闭，仅支持按模块/短时动态开启 |
| `trace` | 高频极细粒度内部追踪 | 循环级步骤、协议帧状态 | 仅本地开发按需开启，严禁生产常开 |

### 2.3 噪音、采样、限流与体积控制

1. **单行体积上限**：单条字符串字段建议截断上限 `2 KiB`（先脱敏、后 UTF-8 安全截断并附 `[TRUNCATED]`），对象递归深度上限 `6` 层、数组最多 `50` 项、单行总 JSON 建议 `<= 16 KiB`（防止容器运行时 16 KiB 拆行破坏 JSON 完整性！）。
2. **采样与限流**：
   - `error` / `fatal` / 安全事件 / 合规审计日志**默认不得采样丢弃**（极端风暴下可做同类错误指纹聚合计数 + 限流，并显式记录 `droppedCount`）；
   - 高频健康检查（`/health`）与成功态 `info` 访问日志在大流量（如 > 1,000 RPS）场景下可按规则采样（如基于 `traceId` 哈希确定性采样）或移交 Metrics，且查询口径须标注采样率。
3. **重复日志控制**：同一异常在调用栈中遵循 **“谁捕获并处理，谁记录一次；仅向上透传不重复打日志”** 原则，杜绝同一故障在 DAO / Service / Controller / Middleware 四层打 4 条重复 `error`。

### 2.4 异常日志与堆栈处理规范

- **结构化摘要优先**：默认输出安全异常对象 `err: { type, code, summary }`，不直接序列化整个原始 `Error` / `AxiosError` / `SQL` 对象（常见泄露源：连接串、请求头 `Authorization`、SQL 绑定参数）。
- **堆栈策略**：
  - `error` / `fatal` 若确需堆栈辅助定位，**必须先经敏感文本脱敏 + 行数/字节截断（如前 15 帧）** 并作为单行 JSON 字符串字段 `err.stack` 输出（严禁裸打印多行堆栈文本破坏 NDJSON）；
  - 客户端错误（4xx）与预期业务校验失败**严禁打印堆栈**。

### 2.5 十类日志的分类边界（重点：普通应用日志 vs 合规审计日志）

| 日志类型 | 核心受众 | 典型出口与留存 | 与普通应用日志的关键边界 |
| --- | --- | --- | --- |
| **1. 应用日志** | 研发 / SRE | `stdout` → 集中日志（7–30 天） | 反映服务运行状态与排障线索；允许有限采样与异步丢失容忍 |
| **2. 访问日志** | SRE / 研发 | 应用入口或网关 `stdout`（7–30 天） | **请求量、错误率、延迟统计的唯一权威来源**；每次请求仅 1 条终态记录 |
| **3. 错误日志** | 研发 / 値班 | 与应用日志同流（`level >= error`） | 诊断辅助，通过 `traceId` 关联访问日志；不单独充当请求数分母 |
| **4. 业务事件日志** | 产品 / 运营 / 研发 | 结构化事件流或数仓管道 | 记录核心领域状态迁移（下单、支付回调）；须防 PII 泄露 |
| **5. 安全日志** | 安全 / 运维 | 独立事件分类 → SIEM / 受限查询（90–365 天） | 记录登录失败、鉴权拒绝、权限变更、限流拦截、疑似注入；不可采样 |
| **6. 合规审计日志** | 审计 / 法务 / 合规 | **独立持久化存储**（只追加/防篡改库或 WORM 对象存储，180 天–7 年） | **绝不能用普通应用日志替代！** 见下表专项对比 |
| **7. 系统日志** | 运维 | Linux `journald` / `/var/log` / K8s Event | 宿主机内核、OOM Killer、systemd、容器运行时事件 |
| **8. 数据库日志** | DBA / 研发 | 慢查询日志、错误日志、独立 DB 审计 | 慢 SQL 必须参数化脱敏，严禁打印明文查询参数 |
| **9. 定时任务日志** | 研发 / 运维 | `stdout` + 独立 `jobId`/`runId` | 必须记录开始、终态（成功/失败/跳过）、耗时与处理条数 |
| **10. 消息队列与后台任务日志** | 研发 / 运维 | `stdout` + 继承 `traceId` + `messageId`/`attempt` | 重点记录消费重试次数、进入死信原因与幂等跳过状态 |

#### 专项红线：普通应用日志 vs 合规审计日志

| 对比维度 | 普通应用日志（Application Logs） | 合规审计日志（Compliance Audit Logs） |
| --- | --- | --- |
| **核心目标** | 故障排查、性能观测、运行诊断 | 问责追溯、安全取证、法规合规（SOC2 / ISO 27001 / 等保 / GDPR） |
| **投递保障** | 尽力而为（Best-effort），允许采集抖动期极少量丢失或重复，不得阻断业务 | **强可靠写入**（事务落库或专用只追加队列），写入失败必须显式告警甚至按策略阻断高危操作 |
| **防篡改性** | 普通存储即可 | 必须只追加（Append-only）、防普通研发/运维修改或提前删除，必要时带哈希链/签名 |
| **保留周期** | 短（通常 7–30 天） | 长（通常 180 天至 7 年，服从法定留存与隐私擦除政策） |
| **内容要素** | 技术事件、状态码、耗时、安全错误码（尽量不含用户身份细节） | 明确记录 **Who（操作主体）、When（可信时间戳）、Where（来源/租户）、What（动作与目标资源 ID）、Result（成功/拒绝）** |
| **关联方式** | 携带 `traceId` | 可索引同一 `traceId` 实现联动追溯，但**存储与生命周期彻底解耦** |

---

## 3. L3 · 请求关联、上下文传播与生命周期

### 3.1 关联标识体系与开放标准对齐

| 标识 | 职责范围 | 标准格式与来源 | 说明 |
| --- | --- | --- | --- |
| **`traceId`** | 贯穿一次用户请求或业务事务跨服务、跨队列的全链路标识 | 优先解析 **W3C `traceparent`** 中的 32 位小写 hex；无 W3C 头时兼容校验通过的 `X-Trace-Id` / `X-Request-Id`；均无则服务端生成 UUID/128-bit hex | 关联主钥匙；非可信身份/幂等凭证 |
| **`spanId`** | 标识当前服务/子操作节点（如一次 RPC 或 DB 查询） | W3C `traceparent` 的 16 位小写 hex | 微服务/接入 OTel 时必备；单体 M2 阶段可省略 |
| **`requestId`** | 标识单跳 HTTP/网关请求（如 Nginx `$request_id`） | 网关或入口生成 | 单体应用可复用为 `traceId`；微服务网关重发/重试场景下与 `traceId` 区分 |
| **`correlationId`** | 跨异步消息、批处理或长流程（多笔 HTTP 请求）的业务关联 ID | 业务发起方生成并通过消息头传播 | 典型用于 MQ 消费者、Webhook 回调、AI Agent 多轮运行（`runId`） |

> **日志关联 vs 完整分布式链路追踪（Distributed Tracing）的边界**：
> - **日志关联（本 Skill 核心）**：零或极低额外基础设施成本，通过透传 `traceId`（并兼容 W3C `traceparent`）把同一次请求在各服务/队列中产生的离散日志串联起来，足以解决 80% 的单体与中小微服务排障问题。
> - **完整分布式追踪（如 Tempo / Jaeger + OTel SDK）**：记录完整 Span 树、父子调用瀑布图、精确微秒级跨网段耗时分解与尾部采样；当服务链路 > 5 跳或需要可视化火焰图/瀑布图时引入。**按本规范采用 W3C `traceparent` + `traceId`/`spanId` 命名，未来接入完整 OTel Tracing 零改造平滑升级。**

### 3.2 入站校验与跨边界传播规则

1. **防注入校验**：入站外部头（`traceparent` / `X-Trace-Id` / `X-Request-Id`）必须去空白并做严格字符白名单校验（如 W3C 标准正则或 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`），拒绝换行符、控制字符、多值数组、超长串与常见凭据前缀（`Bearer`、`sk-` 等）。非法值**静默丢弃并新生成**，不回显、不记入日志、不阻断正常业务。
2. **上下文传播机制**：
   - **进程内异步传播**：Node.js 用 `AsyncLocalStorage`；Python 用 `contextvars`；Go 显式传 `context.Context`；Java 用 SLF4J `MDC`（线程池/虚拟线程须显式透传并 `finally` 清理防串号）。
   - **跨服务 HTTP 出站**：统一在 HTTP Client 拦截器自动注入 `traceparent`（及必要时的 `X-Trace-Id`）。
   - **消息队列（Kafka / RabbitMQ / SQS / Redis Streams）**：生产者将 `traceparent` / `correlationId` 写入消息 Headers；消费者启动消费前恢复上下文，并额外绑定 `messageId`、`attempt`。
   - **后台任务 / 定时任务**：无上游请求时在任务入口生成独立 `runId` / `traceId`，禁止跨任务复用全局可变变量。
3. **响应头回传**：在 HTTP 入口尽早写入 `X-Trace-Id`（覆盖 2xx、3xx 重定向、4xx 鉴权失败、404、5xx 异常与流式响应），让前端、用户与客服可直接复制排障 ID。

### 3.3 HTTP 请求日志生命周期与单次去重模型

```mermaid
sequenceDiagram
    participant C as 客户端 / 网关
    participant MW as HTTP 日志中间件（最外层）
    participant CTX as 请求上下文（ALS / Context / MDC）
    participant APP as 认证 / 业务 / 错误处理
    participant LOG as 统一 Logger（JSON stdout）

    C->>MW: 进入请求（记录单调时钟 startedAt）
    MW->>MW: 解析并校验 traceparent / X-Trace-Id / X-Request-Id，否则生成
    MW->>MW: 归一化路由模板 path，尽早写入响应头 X-Trace-Id
    MW->>CTX: 建立隔离上下文（绑定 traceId，禁止业务覆写）
    CTX->>APP: 执行下游处理器

    alt 正常响应（2xx / 3xx / 4xx / 5xx）
        opt 内部业务错误或异常映射
            APP->>LOG: 记录诊断事件（如 api_error，复用 traceId；不计请求量）
        end
        APP-->>MW: 返回响应（只读响应头安全克隆保留 Set-Cookie）
        MW->>MW: finish 触发（one-shot 标记置 true）
        MW->>LOG: 仅输出 1 条 http_request（2xx/3xx=info, 4xx=warn, 5xx=error）
        MW-->>C: 响应体 + X-Trace-Id
    else 客户端中途断开（未完成）
        C--xMW: 连接关闭（close 先于 finish）
        MW->>MW: one-shot 标记置 true
        MW->>LOG: 仅输出 1 条 http_request_failed（level=warn, reason=aborted）
    else 未捕获异常抛出
        APP--xMW: 抛出异常
        MW->>MW: catch 触发（one-shot 标记置 true，屏蔽后续 close）
        MW->>LOG: 仅输出 1 条 http_request_failed（level=error, reason=exception, err=安全摘要）
        MW--xC: 交由框架错误处理
    end
```

### 3.4 杜绝重复记录与重复统计的三条铁律

1. **访问事件互斥唯一**：同一请求在 `http_request` 与 `http_request_failed` 中**有且仅有 1 条**。
2. **诊断与访问分层**：内部异常可输出 `api_error` / `db_query_failed` 等诊断事件，共享同一 `traceId`；但**所有 QPS、状态码分布、错误率、P95 延迟图表仅统计访问事件**，严禁简单统计 `level == "error"` 行数作为错误请求数！
3. **跨边界不重记**：网关（Nginx/Ingress）访问日志与应用访问日志分属不同层；在 SSR / 内部子调用 / 打包多入口场景下，仅在应用最外层入口记录 1 次访问事件，内层只恢复上下文不重复打访问日志。
