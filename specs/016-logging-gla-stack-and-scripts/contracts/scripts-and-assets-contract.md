# Contract: 确定性只读校验脚本与 GLA 参考资产契约（v0.2.0）

**Feature**: `016-logging-gla-stack-and-scripts` | **Date**: 2026-12-21

---

## 1. 脚本 CLI 契约（所有脚本均仅用 `node:*`、零 `shell: true`、只读）

### 1.1 `skills/logging/scripts/audit-project.mjs`

- **调用**：`node scripts/audit-project.mjs <targetDir> [--fail-on-error]`
- **探测能力**：
  - 依赖识别：读取 `package.json`（及常见多语言清单 `pyproject.toml`/`requirements.txt`/`go.mod`/`pom.xml`/`build.gradle`）识别技术栈与已知日志库；
  - 源码扫描（跳过 `node_modules`/`.git`/`dist`/`build`/`.next`/`.turbo`/`coverage` 与测试文件 `*.test.*`/`*.spec.*`）：检出裸 `console.log`/`console.info`/`console.warn`/`console.error` 热点（`LG01`）与疑似打印 `req.headers`/`req.body`/`req.cookies`/`process.env`/`password`/`authorization` 的日志调用（`LG07`）；
  - 容器轮转检查：扫描 `docker-compose*.yml|yaml` / `compose*.yml|yaml` 中的 `logging:` 块，若声明 `json-file` 但缺少 `max-size` 或 `max-file`（或服务缺少 `logging` 轮转配置提示）产出 `LG12` 发现项。

### 1.2 `skills/logging/scripts/validate-log-sample.mjs`

- **调用**：`node scripts/validate-log-sample.mjs <filePath> [--max-line-bytes=16384]` 或 `... | node scripts/validate-log-sample.mjs --stdin [--max-line-bytes=16384]`
- **校验项**：
  1. `LG02`：无 ANSI 转义码、每非空行为合法 JSON 对象（非原始数组/标量）；
  2. `LG03`：存在时间字段（`timestamp` 或 `time`）与等级字段（`level` 或 `severity_text`），跨行同名顶层字段 JSON 类型一致（如 `durationMs` 不得在数字与字符串间漂移）；
  3. `LG07`：递归检查所有键名（归一化后命中敏感词根且不属于合法数值计数白名单）、递归检查所有字符串值（URL 凭据、Bearer/Basic、常见密钥前缀如 `sk-`/`ghp_`/`AKIA`/JWT/PEM 头、查询串敏感赋值、原始控制字符 `\x00-\x08`/`\x0b`/`\x0c`/`\x0e-\x1f`），违规报告**绝不回显敏感原文**；
  4. `LG08`：每行 UTF-8 字节数不超过 `maxLineBytes`（默认 `16384`）。

### 1.3 `skills/logging/scripts/validate-stack-config.mjs`

- **调用**：`node scripts/validate-stack-config.mjs <stackDir>`
- **必检 14 项静态契约**：
  1. `compose-pinned-images`（`LG14`）：全部服务镜像带显式版本标签与 `@sha256:` 摘要，禁止 `:latest`；
  2. `compose-grafana-loopback-only`（`LG13`）：`grafana` 端口映射必须显式绑定 `127.0.0.1:`；
  3. `compose-no-internal-ports`（`LG13`）：`socket-proxy`、`alloy`、`loki` 严禁声明 `ports:`；
  4. `compose-alloy-no-raw-socket`（`LG13`）：`alloy` 严禁挂载 `/var/run/docker.sock`；
  5. `compose-socket-proxy-least-privilege`（`LG13`）：`socket-proxy` 开启 `CONTAINERS=1`、`EVENTS=1`、`INFO=1`、`NETWORKS=1` 且显式关闭 `POST=0`、`EXEC=0`、`SECRETS=0`、`ALLOW_START=0`、`ALLOW_STOP=0`、`ALLOW_RESTARTS=0`；
  6. `compose-volume-isolation`（`LG14`）：顶层 `volumes:` 严禁硬编码全局 `name:`；
  7. `compose-grafana-hardening`（`LG13`）：包含 `${GRAFANA_ADMIN_PASSWORD:?` fail-closed、`GF_AUTH_ANONYMOUS_ENABLED=false`、`GF_USERS_ALLOW_SIGN_UP=false`、`GF_USERS_VIEWERS_CAN_EDIT=false`；
  8. `compose-resource-and-log-limits`（`LG14`/`LG12`）：全部 4 个服务均配置 `mem_limit`（或 `deploy.resources.limits.memory`）与 `logging` 轮转（`max-size` + `max-file`）；
  9. `loki-tsdb-v13-24h`（`LG12`）：`loki.yaml` 使用 `store: tsdb`、`schema: v13` 与 `period: 24h`；
  10. `loki-compactor-retention`（`LG12`）：配置 `retention_period`、`compactor.retention_enabled: true`、`delete_request_store` 与 `reject_old_samples: true`；
  11. `loki-analytics-disabled`（`LG13`）：`analytics.reporting_enabled: false`；
  12. `alloy-modern-env-and-matching`（`LG09`）：使用 `sys.env(`（非过时 `env(`），通过 `discovery.relabel` 精确筛选目标容器（如 `keepequal` 或严格锚定匹配）；
  13. `alloy-drop-malformed-no-echo`（`LG09`/`LG07`）：配置 `drop_malformed = true` 且不打印被丢弃原始行；
  14. `alloy-low-cardinality-labels`（`LG11`）：配置 `stage.label_keep` 限定低基数标签，且严禁将 `traceId`/`userId`/`requestId`/`release` 设为 `stage.labels` 或 `label_keep` 值。

---

## 2. `assets/` 中性资产契约

1. **零业务私有残留**：禁止出现特定业务仓库名、内网 IP、私人域名、真实凭据或本机绝对路径；统一使用 `app-logs`、`app-web`、`app-loki`、`logs.example.com` 等中性占位符。
2. **Grafana Dashboard Provisioning（`app-logs-overview.json`）**：`editable: false`，数据源固定引用 `uid: "app-loki"`，6 面板统一仅基于访问事件（`event="http_request"` / `event="http_request_failed"`）统计业务请求量、5xx 响应数、异常与中断数、P95 延迟（排除 `/health` 与 `/assets/*` 且双过滤 `__error__=""`）、慢请求列表与最近错误。
3. **反代模板（`assets/proxy/`）**：提供 `nginx-grafana.conf`、`caddy-grafana.Caddyfile` 与 `baota-grafana.conf` 三份独立文件，均涵盖 HTTPS、安全头、`/api/live/ws` WebSocket 升级转发且绝不含抢占 Grafana 静态 JS/CSS 的正则 location。
