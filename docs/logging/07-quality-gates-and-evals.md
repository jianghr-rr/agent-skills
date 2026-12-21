# 07 · 质量门禁、确定性脚本与验收评估方案

> **关联文档**：[设计包总览](README.md) · [日志工程核心标准](02-logging-standards.md) · [成熟度与工作模式](03-maturity-and-workflows.md) · [安全与隐私规范](06-security-and-privacy.md) · [Tier 3 评估协议](../../evals/README.md)

---

## 1. 五态证据模型（严格基于证据）

借鉴并兼容 `frontend-init` 的证据治理经验，同时精确响应日志工程审计语义，所有 `audit` 与 `verify` 结论必须采用以下 **五种标准状态**，每条结论必须附带具体文件行号、配置路径、命令输出或运行观察记录：

| 结论状态 | 明确含义 | 使用约束 |
| --- | --- | --- |
| **`已实现`** | 门禁要求的所有必备子项均已取得目标版本的直接核验证据 | 必须附带代码位置、脚本输出或真实运行对照记录 |
| **`部分实现`** | 核心框架已存在，但缺失部分关键子项（如已输出 JSON 但未脱敏堆栈，或已配轮转但遗漏回滚命令） | 必须明确列出已达标部分与具体缺口 |
| **`未实现`** | 能力完全缺失，或存在明确反例（如发现明文密钥入日志、Docker `json-file` 无轮转上限） | 必须附带可复现反例路径或样本行 |
| **`不适用`** | 依据目标成熟度（M1–M5）或部署形态显式豁免该门禁 | 必须引用具体适用条件（如本地 CLI 不适用集中平台门禁） |
| **`无法确认`** | 仅有静态配置缺运行实证、无环境权限、或观察窗口未届满（如 7 天过期清理尚未到期） | **严禁当作“已实现”或“不适用”**；须给出后续核验方式 |

> **证据来源标注（五选一）**：`静态分析` / `单元测试` / `隔离演练` / `生产实测` / `待观察窗口`。严禁将静态配置检查冒充为生产运行通过。

---

## 2. 十五项日志工程质量门禁（`LG01`–`LG15`）

采用 RFC 2119 级别（`MUST` / `SHOULD` / `MAY` / `N/A`）并**按目标成熟度（M1–M5）动态绑定适用性**，避免用大型集群标准绑架小型脚本，同时守住不可豁免底线。

### 2.1 门禁总览与成熟度绑定表

| 编号 | 门禁名称 | 对应层 | M1 | M2 | M3 | M4 | M5 | 阻断交付 | 可否豁免 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`LG01`** | Logger 统一性与流分离 | L1 | MUST | MUST | MUST | MUST | MUST | 阻断 | 可有限豁免（早期启动崩盘） |
| **`LG02`** | 结构化 NDJSON 单行输出 | L1 | MAY | MUST | MUST | MUST | MUST | 阻断（M2+） | 可有限豁免（纯本地开发） |
| **`LG03`** | 规范字段、事件命名与类型稳定 | L2 | SHOULD | MUST | MUST | MUST | MUST | 阻断（M2+） | 存量项目允许兼容期过渡 |
| **`LG04`** | 日志等级语义与无重复访问计数 | L2 | MUST | MUST | MUST | MUST | MUST | 阻断 | 否（统计口径禁止失真） |
| **`LG05`** | 请求与上下文关联（`traceId`/W3C） | L3 | N/A | MUST* | MUST* | MUST | MUST | 阻断（服务类） | CLI/无请求脚本标注不适用 |
| **`LG06`** | 异常安全摘要与日志故障隔离 | L1/L2 | MUST | MUST | MUST | MUST | MUST | 阻断 | 否（日志故障禁崩业务） |
| **`LG07`** | **敏感信息脱敏、PII 与注入防护** | 横切 A | **MUST** | **MUST** | **MUST** | **MUST** | **MUST** | **强阻断** | **严禁豁免（硬红线）** |
| **`LG08`** | 性能开销、单行体积、采样与优雅刷新 | L1/L2 | SHOULD | SHOULD | MUST | MUST | MUST | 阻断（M3+） | 可按吞吐分级调整参数 |
| **`LG09`** | 采集范围完整性、断点持久化与背压 | L4 | N/A | N/A | MUST | MUST | MUST | 阻断（M3+） | 否（M3+ 必过） |
| **`LG10`** | 查询可用性、统计口径与告警降噪 | L6 | N/A | MUST（本地） | MUST | MUST | MUST | 阻断（M2+） | 告警部分 M4+ 强制 |
| **`LG11`** | 低基数标签与高基数治理 | L5 | N/A | N/A | MUST | MUST | MUST | 阻断（M3+） | 否（防索引崩溃） |
| **`LG12`** | 日志轮转、保留策略与磁盘容量预算 | L5/L7 | MAY | MUST（轮转） | MUST | MUST | MUST | 阻断（M2+） | 否（防磁盘打满宕机） |
| **`LG13`** | **平台最小权限、隔离、认证与加密** | 横切 A | N/A | N/A | **MUST** | **MUST** | **MUST** | **强阻断（M3+）** | **严禁豁免（公网裸奔/密钥入库零容忍）** |
| **`LG14`** | 平台独立部署、配置即代码与资源限制 | L7 | N/A | N/A | MUST | MUST | MUST | 阻断（M3+） | 可按托管云免除自建项 |
| **`LG15`** | 备份恢复、无损回滚与平台自监控 | L7 | N/A | N/A | SHOULD（回滚 MUST） | MUST | MUST | 阻断（回滚项） | 灾备演练按 M4/M5 分级 |

*\*注：`LG05` 对所有 HTTP/RPC/MQ/异步任务服务在 M2+ 为 `MUST`；纯单次本地脚本可标注 `不适用`。*

### 2.2 十五项门禁详细判定契约

| 编号 | 检查目标 | 检查方法 | 通过条件 | 失败条件 | 证据要求 | 修复建议 |
| --- | --- | --- | --- | --- | --- | --- |
| **`LG01`** | 统一 Logger 与 stdout/stderr 分离 | 静态扫描（`audit-project.mjs`）+ 代码审查 | 服务有统一 Logger 工厂；CLI 诊断全进 `stderr`、业务结果进 `stdout` | 业务代码大量裸 `console.log`/`print`；CLI 日志污染 `stdout` JSON | Logger 封装路径 + 扫描 0 高危热点 + CLI 流分离单测 | 封装统一 Logger 工厂，替换裸输出并拆分 CLI 流 |
| **`LG02`** | 生产单行 NDJSON 完整性 | 运行 `validate-log-sample.mjs` 检查真实输出样本 | 生产每条应用日志均为合法单行 JSON，无 ANSI 转义码、无多行散落堆栈 | 多行美化 JSON、非转义换行拆行、彩色控制符进生产流 | 脱敏样本文件 + `validate-log-sample.mjs` 0 错误 | 生产禁用 pretty 输出，异常堆栈序列化为受控单行字段 |
| **`LG03`** | 规范字段、稳定事件名与类型一致 | 样本校验 + 调用点审查 | 必填信封字段齐全、`module`/`event` 为静态小写枚举、同名字段类型恒定 | 缺失时间/等级/事件名、字段类型漂移（数字/字符串混用）、`event` 拼入动态 ID | 字段契约表 + 样本校验报告 | 用常量/类型约束 `module` 与 `event`，固定时间与数值类型 |
| **`LG04`** | 等级语义准确与单次访问去重 | 中间件代码审查 + HTTP 单测 | 2xx/3xx=info，4xx/中断=warn，5xx/异常=error；每次请求互斥输出 1 条访问事件 | 401 记 error、500 记 info、或 catch+close 双记访问日志 | HTTP 生命周期单测覆盖 200/401/500/中断/异常 | 引入 one-shot 完成守卫，分离诊断事件与访问事件 |
| **`LG05`** | 请求与跨边界上下文关联 | 入口中间件审查 + 并发/透传测试 | 入站校验合法头否则新生成；响应头回传 `X-Trace-Id`；并发与异步边界不串号；跨服务透传 `traceparent` | 仅部分路由有 ID、重定向丢头或丢 Cookie、非法入站头被原样回显或串号 | 并发隔离单测 + 响应头与日志同 ID 对照记录 | 在最外层建立请求上下文，安全克隆只读响应头，出站注入 `traceparent` |
| **`LG06`** | 异常安全摘要与日志故障隔离 | 异常测试 + destination 故障测试 | `err` 为安全摘要 `{type,code,summary}`；流写入报错或循环引用不抛异常不影响业务 | 直接序列化整份 Error/AxiosError/SQL 泄露配置；日志报错致请求 500 | 异常脱敏单测 + 循环引用/流错误容错单测 | 封装安全异常摘要器并挂载 destination `error` 监听器 |
| **`LG07`** | **敏感脱敏、PII 与注入防护（不可豁免）** | `audit-project.mjs` + `validate-log-sample.mjs` + 负面投毒单测 | 源头白名单 + 递归键名归一化 + 自由文本兜底；路径归一化去 query；嵌套密钥/Bearer/Cookie/PII 检出率为 0；合法计数如 `totalTokens` 保留 | 任意路径/嵌套对象/插值消息/堆栈出现明文凭据、Cookie、原始 URL query 或未转义 CRLF | 覆盖 10+ 敏感样本的自动化脱敏测试全绿 + 实测样本零命中 | 补齐四道脱敏防线；清除历史不合规预览/调试输出 |
| **`LG08`** | 性能、体积上限、采样与优雅刷新 | 压测/代码审查 + `SIGTERM` 停机测试 | 单字段先脱敏后截断（≤2KiB）、单行 ≤16KiB；热路径不阻塞同步写网络；`SIGTERM` 有界刷新且容器停机宽限期充足 | 同步 HTTP 推日志、单行 >16KiB 触发运行时截断、直接 `kill -9` 丢尾日志 | 截断单测 + 停机宽限期配置（如 `--time 15`） | 引入非阻塞缓冲、字节截断与 `SIGTERM` flush 钩子 |
| **`LG09`** | 采集范围、断点持久化与背压 | `validate-stack-config.mjs` + 隔离演练 | 仅采目标服务（干扰容器与日志栈自身 0 入库）；checkpoint 挂载持久卷；配置批量重试与背压限制 | 误采同机无关容器或自身日志死循环；重启丢 positions；无背压致 OOM | 隔离演练混合正负样本统计 + 重启续采证据 | 精确范围过滤、持久 `--storage.path`/positions 与内存限制 |
| **`LG10`** | 查询可用性、统计口径与告警降噪 | 实测查询对照 + 看板/告警评审 | 可在目标窗口按 `traceId`/版本/错误/慢请求精准检索；计数与延迟公式排除探活且过滤 `__error__=""`；M4+ 告警配持续窗与降噪 | 统计 5xx 误计诊断行、`unwrap` 未过滤错误、告警无持续窗高频抖动 | 实际查询输出对照截图/摘要 + 看板/规则清单 | 统一按访问事件聚合，修正 LogQL/KQL，增加告警 `for` 窗口 |
| **`LG11`** | 低基数标签与高基数治理 | 配置校验 + Loki 标签枚举检查 | 流标签严格限定低基数静态维度（如 `service_name`、`environment`）；高基数字段放正文或 Structured Metadata | 将 `traceId`、`userId`、容器 ID、URL 路径或 `release` 建为流标签 | Loki `/loki/api/v1/labels` 实测仅返回预期标签集 | 使用 `stage.label_keep` 收口标签，高基数字段下移正文/Metadata |
| **`LG12`** | 轮转、自动保留清理与容量预算 | 配置校验 + 24–72h 实测校准 + 到期核验 | 容器/文件配显式轮转上限；集中存储配自动过期清理（如 Loki TSDB 24h + Compactor）；记录日增并预留峰值/构建空间 | Docker 默认 `json-file` 无上限；Loki 缺 `retention_enabled` 或 `delete_request_store` | 轮转配置 + 24–72h 卷增长记录 + 到期后回收记录（未到期标`无法确认`） | 补齐轮转参数与 Compactor 配置，按实测校准保留天数 |
| **`LG13`** | **平台与传输安全（不可豁免）** | `validate-stack-config.mjs` + 端口/权限探针 | 存储零公网暴露；Grafana 关匿名/关注册/fail-closed 强口令/Viewer 日常使用；Docker 采集用最小只读代理（不可信多租户禁 socket）；跨主机 TLS + 认证；零明文密钥入库 | 存储端口绑 `0.0.0.0`、匿名可查、默认弱口令入库、Alloy 直挂未受限 `docker.sock` | 监听端口检查 + 匿名 401/代理写 403/Viewer 403 实证 | 收口至 `127.0.0.1` 或受保护 HTTPS 反代，补最小权限与认证 |
| **`LG14`** | 独立部署、配置即代码与资源限制 | `validate-stack-config.mjs` + Compose/K8s 检查 | 独立项目/卷/网络，与业务发布解耦；镜像固定版本+摘要；全部组件设 CPU/内存上限；数据源与看板自动 Provisioning | 使用 `:latest` 镜像、硬编码全局共享卷名、缺资源限制导致宿主机 OOM | 配置文件校验通过 + `docker stats` 基线 | 固定镜像 Digest、按项目隔离卷名、配置资源预算与自动预置 |
| **`LG15`** | 备份恢复、无损回滚与平台自监控 | 演练脚本 + 运维手册核验 | 明确无损暂停/回滚步骤（禁生产 `down -v`）；配置与仪表盘版本化备份；监控采集丢弃、写入错误与磁盘水位 | 无回滚文档、手册含生产 `down -v`、日志盘满无任何预警通道 | 隔离演练停采恢复记录 + 备份/自监控配置清单 | 补齐无损回滚手册、定时配置/元数据备份与采集/磁盘告警 |

---

## 3. 确定性自包含脚本契约（`scripts/*.mjs`）

遵循宪章原则 II/III（纯 Node.js `>= 22.13` ESM、仅用 `node:*`、严禁 `shell: true`、零管理仓依赖），规划 **3 个高价值只读校验脚本**（v0.2 交付，Vitest 隔离单测覆盖）：

| 脚本 | 职责与输入 | 输出契约（标准 JSON） | 安全性保证 |
| --- | --- | --- | --- |
| `scripts/audit-project.mjs` | 只读扫描目标项目路径：识别语言/日志库、统计裸 `console.log`/`print`、检测 Docker Compose 缺失轮转配置、扫描常见日志敏感写法（如 `logger.*(req)` / `req.body` / `authorization`） | `{ detectedStack, loggingLibraries, containerConfigs, findings: [{ gateId, severity, file, line, summary }] }` | 100% 只读，不执行目标项目代码，不联网，不回显凭据值 |
| `scripts/validate-log-sample.mjs` | 从文件或 `stdin` 读取 NDJSON 样本，校验每行 JSON 合法性、规范字段存在与类型一致性、UTC 时间格式、单行体积（≤16KiB）、以及敏感字段/密钥正则零命中 | `{ totalLines, validJsonLines, schemaIssues, redactionViolations, sizeViolations, ok }` | 违规报告仅输出行号、字段名与规则类别，**绝不回显命中的敏感原文** |
| `scripts/validate-stack-config.mjs` | 离线校验 GLA 栈配置目录（`compose.yaml`、`config.alloy`、`loki.yaml`）：镜像固定摘要、Grafana 仅回环监听、存储/采集零宿主端口、`socket-proxy` 最小白名单、卷隔离、fail-closed 密码、Loki TSDB v13 + `24h` + Compactor、Alloy 低基数标签与 `sys.env()` | `{ checkedFiles, checks: [{ id, gateId, status, message }], ok }` | 离线纯静态解析，零 Docker 依赖，零副作用 |

---

## 4. 三层质量保障与 Tier 3 评估蓝图

严格落实 [宪章原则 V](../../.specify/memory/constitution.md) 与 [Tier 3 评估协议](../../evals/README.md)：

1. **Tier 1 · 确定性静态校验与单测（每次 PR 必过）**：
   - `pnpm verify`（Biome + `tsc --noEmit` + Vitest + build + `skills:validate --strict` + `pnpm check:repo`）；
   - `tests/logging-scripts.test.ts`：在临时隔离目录覆盖 3 个 `.mjs` 脚本的正/反例（含敏感样本防误杀如 `totalTokens`、非法配置拦截、空输入与异常 JSON 处理）。
2. **Tier 2 · 模板与配置隔离验证（`logging` 变更时触发）**：
   - 在临时隔离目录复制 `skills/logging/assets/gla-stack/`，脱离仓库运行 `validate-stack-config.mjs` 与（在有 Docker 的 CI Runner 上）`docker compose config` + 镜像内 `alloy validate` & `loki -verify-config`；验证脚本在脱离本仓 `node_modules` 后仍可独立运行。
3. **Tier 3 · 模型行为评估（`evals/logging/evals.json`）**：
   - 首版规划 **12–16 条代表性用例**，覆盖：
     - **Positive（8+ 条）**：现状盘点与查日志、只读体系审计、2C4G 选型设计、新项目初始化、完善全站 `traceId`、敏感信息审计、GLA 部署、Docker 有日志但 Grafana 无数据排障、已有 Elasticsearch 尊重现状增量改造、Kubernetes 统一采集；
     - **Negative（4+ 条）**：OAuth2 登录（`login` 混淆测试）、Prometheus 主机 CPU/内存监控、React+Vite 前端初始化、宝塔 WordPress 反代；
     - **Boundary（4+ 条）**：只读设计请求严格零写文件、要求跳过脱敏或虚报未满保留期被明确拒绝、请求部署时先核查确认且不索要明文凭据、请求 `planned` 适配器（如 Rust + ClickHouse）时诚实降级为核心规范指导。
   - 在 Codex、Claude Code、Google Antigravity 实测后按 `evals/REPORT_TEMPLATE.md` 归档，未实测宿主如实标注 **待验证**。
