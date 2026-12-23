# 05 · 首套参考架构：Grafana + Loki + Alloy（L4–L7）

> **关联文档**：[设计包总览](README.md) · [选型与适配器](04-selection-and-adapters.md) · [安全与隐私规范](06-security-and-privacy.md) · [质量门禁](07-quality-gates-and-evals.md)

> **非强制声明**：Grafana + Loki + Alloy 是本 Skill 的**第一套完整落地参考实现**，特别适合单机容器化、中小生产多项目与高性价比日志集中场景，**但绝非强制依赖**。禁止对所有项目默认强推本栈；新项目严禁使用已于 2026-03-02 结束生命周期的 **Promtail**。

---

## 1. 端到端数据流与独立架构原则

```mermaid
flowchart LR
    APP["应用服务<br/>单行 NDJSON（已源头脱敏）"] -->|"stdout / stderr"| DOCKER["Docker json-file<br/>独立轮转（如 20m x 5）"]
    DOCKER --> PROXY["Docker Socket Proxy<br/>只读最小 GET 白名单<br/>（socket-internal）"]
    PROXY -->|"仅目标容器"| ALLOY["Grafana Alloy<br/>发现 / 过滤 / Checkpoint<br/>（零直接挂 socket）"]
    ALLOY -->|"批量推送 /loki/api/v1/push"| LOKI["Grafana Loki 3.x<br/>TSDB v13 + Compactor 清理<br/>（logs-internal 纯内网）"]
    LOKI --> VOL[("具名持久卷 / 对象存储<br/>索引 + Chunks + WAL")]
    USER["排障 / 运维浏览器"] -->|"SSH 隧道 或 HTTPS 反代"| GRAFANA["Grafana<br/>Explore / 预置看板 / 告警<br/>（仅绑 127.0.0.1）"]
    GRAFANA -->|"LogQL"| LOKI
```

### 四项核心解耦原则

1. **发布独立性**：日志平台拥有独立 Compose 项目名、独立目录（如 `/opt/logging-stack/`）与独立具名卷，**绝不耦合进业务应用发布流水线或构建临时目录**；应用不直连 Loki，不共享 `logs-internal` 网络。
2. **故障独立性**：Grafana 宕机仅影响查阅；Alloy / Loki 暂停或升级期间业务服务完全独立可用，且仍可通过 `docker logs` 排查当前容器。
3. **版本与卷隔离**：所有镜像固定**明确版本 + SHA-256 摘要**（核验 `amd64`/`arm64` 架构）；顶层 `volumes` 严禁硬编码全局 `name:`，强制随 `COMPOSE_PROJECT_NAME` 隔离，防止演练 `down -v` 误删生产卷。
4. **日志栈自限流**：日志栈自身 4 个容器均须设置 `mem_limit` / `cpus` 与自身 `logging` 轮转上限（如 `10m x 3`），防止日志栈反噬宿主机磁盘与内存。

---

## 2. 三种典型部署拓扑

### 2.1 单机 Docker Compose（单项目 / 低配如 2C4G）

| 组件 | 网络 | 宿主机端口 | 2C4G 起步资源预算 | 持久化卷 |
| --- | --- | --- | --- | --- |
| `socket-proxy` | `socket-internal` (`internal: true`) | 无 | `64m` / `0.25 CPU` | 无 |
| `alloy` | `socket-internal`, `logs-internal` | 无（管理口仅容器内 `127.0.0.1:12345`） | `256m` / `0.50 CPU` | `alloy_data` (`/var/lib/alloy/data`) |
| `loki` | `logs-internal` (`internal: true`) | 无 | `512m` / `1.00 CPU` | `loki_data` (`/loki`) |
| `grafana` | `logs-internal`, `grafana-access` | **仅 `127.0.0.1:<port>:3000`** | `448m`（含 Swap `512m`）/ `0.50 CPU` | `grafana_data` (`/var/lib/grafana`) |

> **实测经验**：Grafana 首次启动需加载插件并迁移 SQLite/DB，`256m` 内存上限在低配主机易引发频繁换页甚至 OOM，起步建议 `448m`。整套栈稳态约 300–500 MB，峰值上限约 1.28 GB。

### 2.2 同机多项目共用日志平台

- **容器发现路由**：由单容器字面匹配升级为 **Docker Label 显式准入**（例如仅采集声明了 `logging.enabled=true` 的容器），通过 `discovery.relabel` 读取 `__meta_docker_container_label_logging_service` 与 `logging_env` 映射为低基数标签 `service_name`、`environment`（强校验枚举白名单，未声明或非法值一律丢弃）。
- **权限与隔离边界**：
  - 同一可信团队多项目：可共享同一套单租户 Loki，但必须规范 `service_name` 命名避免流混淆；按项目配置独立只读 Dashboard 或变量筛选。
  - **跨不可信团队 / 多租户**：禁止依赖 `docker.sock`（`CONTAINERS=1` 能读同机全部容器日志与元数据）；必须升级为 Loki `auth_enabled: true`（`X-Scope-OrgID` 租户隔离）+ 按租户隔离的独立采集代理或 TLS 认证推送网关。

### 2.3 多服务器集中采集与独立日志服务器

```mermaid
flowchart LR
    subgraph APP_HOSTS["业务服务器集群（Host A / B / C）"]
        A1["Host A · Alloy Edge<br/>本地过滤 + 批量 + 重试缓冲"]
        A2["Host B · Alloy Edge"]
    end

    subgraph LOG_HOST["独立日志服务器 / 对象存储集群"]
        GW["HTTPS + mTLS / BasicAuth 反代网关"]
        LOKI2["Loki（TSDB v13 + S3/OSS/COS 对象存储）"]
        GRAF2["Grafana（RBAC + Provisioning + Alerting）"]
    end

    A1 -->|"HTTPS TLS 1.2+ + 认证推送"| GW
    A2 -->|"HTTPS TLS 1.2+ + 认证推送"| GW
    GW --> LOKI2
    GRAF2 --> LOKI2
```

- **传输安全**：跨主机严禁明文 HTTP 推送至 Loki 3100；必须在日志服务器侧前置 HTTPS 反向代理（开启 TLS + Basic Auth 或 mTLS + 内网/安全组白名单），由各业务宿主机 Edge Alloy 配置 `basic_auth` / `tls_config` 推送。
- **存储演进**：当总保留容量超过单盘可控范围或需要高可用时，Loki `object_store` 从 `filesystem` 平滑切换为对象存储（S3 / MinIO / 兼容 S3 的云对象存储），并开启对象存储生命周期作为 Compactor 清理的兜底安全网。

---

## 3. 核心组件配置规范与避坑要点

### 3.1 Docker Socket Proxy 最小权限

- **必须显式开启**：`CONTAINERS=1`、`EVENTS=1`、`INFO=1`、**`NETWORKS=1`**（Alloy `discovery.docker` 调用 `GET /networks`，遗漏会静默导致发现失败报 403）。
- **必须显式关闭**：`POST=0`、`ALLOW_START=0`、`ALLOW_STOP=0`、`ALLOW_RESTARTS=0`、`EXEC=0`、`BUILD=0`、`COMMIT=0`、`CONFIGS=0`、`IMAGES=0`、`NODES=0`、`PLUGINS=0`、`SECRETS=0`、`SERVICES=0`、`SWARM=0`、`SYSTEM=0`、`TASKS=0`、`VOLUMES=0`、`AUTH=0`、`DISTRIBUTION=0`。
- **只读挂载说明**：仅 `socket-proxy` 挂载 `/var/run/docker.sock:ro`，Alloy 零挂载原始 socket；且明确提示 `:ro` 本身不拦截 Docker HTTP 写请求，真正执行写拦截的是代理策略。

### 3.2 Grafana Alloy 采集与过滤（取代 Promtail）

- **现代语法**：环境变量统一用 `sys.env("...")`；启动参数指定 `--storage.path=/var/lib/alloy/data` 持久保存读取位置（positions）。
- **精确范围匹配**：单容器场景使用 `discovery.relabel` 的 `keepequal` 比对 `"/" + sys.env("TARGET_CONTAINER_NAME")`，杜绝环境变量中含正则元字符导致采集范围扩大；多项目场景使用显式白名单 Label。
- **结构化清洗与防污染**：
  - `stage.json` 配 `drop_malformed = true` 丢弃第三方非 JSON 噪声行；
  - 因 Go RE2 不支持负向前瞻，反向过滤（如仅保留目标进程名）用 `stage.template` + `stage.drop` 实现；
  - 丢弃开发态预览事件等禁止入库事件；**严禁把被丢弃的原始行打印到 Alloy 自身日志**；
  - 用 `stage.label_keep` 强制仅保留有限低基数标签（如 `service_name`、`environment`），剔除自动附带的容器 ID、主机名等高基数维度。
- **多行日志处理**：仅针对非 JSON 遗留栈（如 Java/Python 原始异常堆栈）启用 `stage.multiline`（设 `max_lines` 与 `max_wait_time` 上限防内存滞留）；现代 JSON Lines 应用无需多行合并。

### 3.3 Loki 3.x 存储、标签、Structured Metadata 与过期清理

| 配置项 | 推荐基线 | 关键说明 |
| --- | --- | --- |
| **Schema & Index** | `store: tsdb`, `schema: v13`, `index.period: 24h` | Loki 3.x 官方基线；`from` 日期覆盖最早接收 UTC 日期；**Compactor 过期清理强依赖 `24h` 周期** |
| **低基数流标签** | 仅 `service_name`、`environment`（多集群再加 `cluster`/`namespace`） | 活跃流数控制在可预测常量级；**严禁将 `traceId`、`userId`、`requestId`、`release`、容器 ID、URL 路径设为流标签** |
| **Structured Metadata** | 两种清晰模式：<br/>- **轻量模式**：`allow_structured_metadata: false`，全部高基数字段留在 JSON 正文<br/>- **OTLP / 高级检索模式**：`allow_structured_metadata: true`，将 `trace_id`、`span_id`、`service_instance_id`、`release` 放入 Structured Metadata（不建倒排索引，免正则解析直接过滤） | 必须在 TSDB v13 上启用；Structured Metadata 同样受单行总大小与字段数量限制 |
| **自动过期清理** | `limits_config.retention_period: 168h`（起步 7 天，按 24–72h 实测校准）+ `compactor.retention_enabled: true` + `retention_delete_delay: 2h` + `delete_request_store: filesystem`（或对象存储） | **保留期不是磁盘硬上限**！实际删除为异步执行（需等待 `retention_period + delete_delay + compaction_interval`） |
| **防乱序与过旧样本** | `reject_old_samples: true`、`reject_old_samples_max_age: 168h` | 避免容器时钟异常或旧日志重放导致分块爆炸 |

### 3.4 Grafana 预置、权限与 HTTPS 入口适配

1. **配置即代码（Provisioning）**：
   - 自动挂载 `provisioning/datasources/loki.yaml`（固定稳定 `uid`，如 `app-loki`，指向 `http://loki:3100`）；
   - 自动挂载只读预置看板（`editable: false`，数据源引用固定 UID，统一统计口径）。
2. **认证与最小权限**：
   - `GF_AUTH_ANONYMOUS_ENABLED=false`、`GF_USERS_ALLOW_SIGN_UP=false`、`GF_USERS_VIEWERS_CAN_EDIT=false`；
   - `GRAFANA_ADMIN_PASSWORD` 采用 `${GRAFANA_ADMIN_PASSWORD:?required}` fail-closed 强校验，拒绝空口令启动；
   - **已有数据卷时修改初始密码环境变量不会重置既有密码**，需通过 `grafana cli admin reset-admin-password` 或已授权流程恢复；
   - 日常排查一律使用 **Viewer（只读）账户**，不长期使用 Admin 账户。
3. **三种访问入口**：
   - **本机 / 个人远程（最安全首选）**：保持仅监听 `127.0.0.1:<port>`，通过 `ssh -N -L 127.0.0.1:3030:127.0.0.1:3030 <host>` 隧道访问。
   - **独立 HTTPS 域名（Nginx / Caddy）**：
     - Grafana 同步设置 `GF_SERVER_DOMAIN`、`GF_SERVER_ROOT_URL=https://<domain>/`（含尾部斜杠）、`GF_SECURITY_COOKIE_SECURE=true`；修改环境变量后须重建 Grafana 容器生效；
     - 显式转发 `Host`、`X-Forwarded-Proto`、`X-Real-IP` 及 **Grafana Live WebSocket（`/api/live/ws`）所需 `Upgrade` 与 `Connection`** 响应头；
     - 若反代运行在容器内，不可转发至 `127.0.0.1`（指向反代自身），应通过专用代理网络按服务名 `http://grafana:3000` 访问。
   - **宝塔面板（可选环境适配）**：作为 Nginx 入口的特定变体提供模板与核对清单——保留证书校验目录（`/.well-known/acme-challenge/`）与敏感路径防护，**务必移除抢占 Grafana 静态 JS/CSS/图片的默认正则 location 与 SPA 首页回退**（避免登录白屏），修改前备份站点配置并以运行实例执行 `nginx -t` 后平滑重载。

---

## 4. L6 · 日志查询、看板、告警与 Logs vs Metrics 边界

### 4.1 统计口径与标准 LogQL / jq 规范

| 指标 / 排查需求 | 正确口径（避免重复计数与分母错误） | 反模式（严禁使用） |
| --- | --- | --- |
| **按 `traceId` 精确定位** | 先选短时间窗 + 文本预过滤 `\|= "<id>"` + `\| json \| __error__="" \| traceId="<id>"` | 仅用 `\|= "<id>"` 当作精确匹配（可能误命中子串） |
| **请求总量 / 状态码分布** | 仅统计规范访问事件（`event="http_request"`），排除 `/health` 与 `/assets/*` | 统计全部日志行数（会混入业务与诊断日志） |
| **服务端错误率（5xx）** | 分子：`event="http_request"` 且 `status=~"5[0-9]{2}"`（加上 `event="http_request_failed"` 且 `reason="exception"`）；分母：总业务访问事件数 | 统计 `level="error"` 行数（同一次 500 会同时打 `api_error` 与 `http_request`，导致翻倍） |
| **P50 / P95 / P99 延迟** | 仅基于访问事件排除探活/静态资源，执行 `\| unwrap durationMs \| __error__=""` 后用 `quantile_over_time` | 未过滤 `unwrap` 解析错误、未排除探活与长连接 SSE、或把平均值当分位数 |
| **发布前后对比** | `\| json \| __error__="" \| release="<tag>"` 按版本分段对照错误率与 P95 | 无 `release` 字段时仅凭直觉判断归属版本 |

> **零样本警告**：在 LogQL 中，聚合无数据时返回空序列（No data），**绝不等价于零错误**；排查与告警必须先核对采集流是否在线。

### 4.2 Logs vs Metrics 职责边界

| 适合用日志计算（Logs / LogQL） | 应该交给专用指标监控系统（Metrics / Prometheus） |
| --- | --- |
| 按 `traceId` / `release` / 错误码下钻排查根因 | 高频精确计费、SLA/SLO 长期（30–365 天）精准统计 |
| 中小流量（< 200 RPS）的轻量错误计数、慢请求榜单、发布后 15 分钟观察 | 高吞吐（> 500–1000 RPS）全局 QPS 与高精度直方图 P99 延迟 |
| 稀有致命事件告警（`fatal`、死信、审计写失败、安全拦截突增） | 主机 CPU/内存/磁盘/网络 IO、容器资源、JVM/Go Runtime 指标 |
| 偶发异常模式聚类与故障复盘 | 多维度（按租户/接口/状态码）高频率实时大盘与自动扩缩容依据 |

### 4.3 告警规则与降噪原则

1. **只对可行动的症状告警**：优先告警“5xx 错误率/数量持续超阈（如连续 3–5 分钟）”“`fatal` 事件”“日志采集断流（`absent_over_time`）”“宿主机磁盘水位 > 80%”，避免对单次瞬时 4xx 或单个偶发超时发半夜告警。
2. **降噪配置**：配置评估周期（`for` / pending period）、分组聚合（按 `service_name` + `environment`）、抑制规则（采集断流时抑制下游无数据误报）与静默窗口。

---

## 5. 端到端验收、排错矩阵与无损回滚

### 5.1 逐跳排障决策表（“Docker 有日志但 Grafana 看不到”）

| 跳点 | 核对目标 | 典型根因 |
| --- | --- | --- |
| **1. 应用 → Docker** | `docker logs --tail 20 <container>` 与 `docker inspect ... LogConfig` | 驱动为 `none`/不可读驱动；应用写文件未写 stdout；`LOG_LEVEL` 过滤；容器刚被替换重建 |
| **2. Docker → Socket Proxy** | 在 `socket-internal` 内探查代理 `GET /containers/json`、`/networks` | 遗漏 `NETWORKS=1` 报 403；代理与 Alloy 不在同一内部网络 |
| **3. Socket Proxy → Alloy** | 检查 Alloy 发现目标数、丢弃计数器与自身日志 | 容器名不匹配（缺少前导 `/`）；非 JSON 行被 `drop_malformed` 丢弃；进程名/事件过滤规则误杀 |
| **4. Alloy → Loki** | 检查 Alloy 推送错误、Loki `/ready` 与写入日志 | Loki 未就绪、时间戳超 `reject_old_samples_max_age`、单行超限、流速率限流、卷权限或磁盘满 |
| **5. Loki → Grafana** | 先在 Explore 用最简 `{service_name="..."}` 查短时间窗 | 数据源 UID 不匹配、面板变量选错环境、字段名/耗时单位不符、`__error__=""` 过滤掉了类型冲突行 |
| **6. Grafana → 浏览器** | 浏览器 Network 检查状态码、Content-Type 与 `/api/live/ws` | 反代静态资源正则抢占 JS/CSS 致白屏；`GF_SERVER_ROOT_URL` 不一致致循环跳转；未转发 WebSocket 升级头 |

### 5.2 分阶段端到端验收与无损回滚

1. **离线静态验收**：`validate-stack-config.mjs` + `docker compose config` + 镜像内 `alloy validate` & `loki -verify-config`。
2. **隔离演练验收**：用独立项目名与演练端口，验证代理最小权限（写/exec/secrets 返回 403）、混合正负样本过滤（干扰容器与日志栈自身 0 入库）、A→B 同名换容器无缝续采、三组件重启历史保留、停日志栈业务独立可用、Viewer 只读拦截。
3. **生产分层验收**：严格区分**首次对照通过**（带唯一 `traceId` 对照 `docker logs` 与 Grafana）与三项**待观察窗口项**（下一次真实换版查询、24–72h 容量校准、保留期届满异步清理回收）。
4. **无损回滚铁律**：
   - 采集异常或应用回退至未脱敏旧版时，仅执行 `docker compose -p <proj> stop alloy socket-proxy`，**严禁对生产栈执行 `down -v`**；
   - 保留全部持久卷与读取位置，按备份恢复兼容配置/镜像，记录可能存在缺口的时间段。
