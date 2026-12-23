# 平台适配器：Docker Compose 与入口反代（Nginx / Caddy / 宝塔可选）

> **契约状态**：`verified-contract`（P0）  
> **参考资产**：[gla-stack/](../../assets/gla-stack/compose.yaml) · [nginx-grafana.conf](../../assets/proxy/nginx-grafana.conf) · [caddy-grafana.Caddyfile](../../assets/proxy/caddy-grafana.Caddyfile) · [baota-grafana.conf](../../assets/proxy/baota-grafana.conf)  
> **核心基线**：[安全与隐私](../../references/security-privacy.md) · [交付与运维工作流](../../references/workflows-delivery.md)

---

## 1. 三种部署拓扑与隔离边界

### 1.1 单机独立 Docker Compose（适用 2C4G–4C8G 可信主机）

- 将 `assets/gla-stack/` **整目录**（含 `.env.example` 与 `grafana/` 子目录）复制到目标主机独立目录（如 `/opt/logging-stack/`），**与业务应用构建与发布流水线彻底解耦**。
- 固定独立项目名（`COMPOSE_PROJECT_NAME=app-logs`），顶层 `volumes` **严禁硬编码共享全局 `name:`**，确保演练环境清理不会误删生产卷。
- 全部 4 个组件固定多架构（`linux/amd64` + `linux/arm64`）版本与 SHA-256 摘要，并配置资源限额与自身 `json-file` 轮转（`10m x 3`）：
  - `socket-proxy`: `64m` / `0.25 CPU`
  - `alloy`: `256m` / `0.50 CPU`
  - `loki`: `512m` / `1.00 CPU`
  - `grafana`: `448m`（含 Swap `512m`，避免首次插件加载与迁移在 `256m` 下频繁换页）/ `0.50 CPU`

### 1.2 同机多项目共用日志平台

- **可信团队共享单机**：在 `config.alloy` 将单容器字面匹配切换为 Docker Label 显式准入（如仅采集带 `logging.enabled=true` 且 `logging.service` 命中白名单的容器），并按项目拆分子看板或顶栏 `service_name` 变量。
- **不可信多租户边界**：`CONTAINERS=1` 允许读取同机全部容器日志与元数据，容器名过滤只是**采集范围控制，不是安全隔离**。不可信多租户宿主机**严禁挂载 Docker socket**，必须改用 Loki `auth_enabled: true`（`X-Scope-OrgID`）+ 独立受限文件采集或带认证的 HTTPS/OTLP 推送。

### 1.3 多服务器集中采集

- 在独立日志服务器部署 Loki（推荐后端挂对象存储）+ Grafana，前置 HTTPS 反代网关（强制 TLS 1.2+ 与 Basic Auth / mTLS + 防火墙白名单，严禁裸露 Loki `3100`）；
- 各业务主机仅运行轻量 Edge Alloy（本机过滤、批量与重试缓冲），通过 HTTPS 认证推送至中心网关。

---

## 2. Docker Socket Proxy 最小权限与网络隔离

- 仅 `socket-proxy` 挂载 `/var/run/docker.sock:ro` 并加入纯内部网络 `socket-internal`（`internal: true`）；Alloy 零挂载原始 socket；Loki 位于纯内部 `logs-internal`（`internal: true`），不与业务容器共享网络。
- 必开最小白名单：`CONTAINERS=1`、`EVENTS=1`、`INFO=1`、**`NETWORKS=1`**（Alloy `discovery.docker` 必须调用 `GET /networks`）。
- 显式全关高危接口：`POST=0`、`EXEC=0`、`SECRETS=0`、`ALLOW_START=0`、`ALLOW_STOP=0`、`ALLOW_RESTARTS=0`、`BUILD=0`、`COMMIT=0`、`CONFIGS=0`、`IMAGES=0`、`NODES=0`、`PLUGINS=0`、`SERVICES=0`、`SWARM=0`、`SYSTEM=0`、`TASKS=0`、`VOLUMES=0`、`AUTH=0`、`DISTRIBUTION=0`。

---

## 3. 访问入口与 HTTPS 反代适配

### 3.1 首选零公网暴露：SSH 本地隧道

默认 `compose.yaml` 硬编码 Grafana 仅监听 `127.0.0.1:${GRAFANA_PORT:-3030}:3000`。个人或小团队优先通过 SSH 隧道访问：

```sh
ssh -N -L 127.0.0.1:3030:127.0.0.1:3030 <ssh-host-alias>
```

浏览器打开 `http://127.0.0.1:3030`，登录后立即创建 **Viewer（只读）账户**用于日常排查。

### 3.2 独立 HTTPS 域名（Nginx / Caddy / 宝塔可选）

1. **Grafana 同步环境变量**（修改后须 `docker compose up -d --no-deps grafana` 重建生效）：
   - `GRAFANA_DOMAIN=logs.example.com`
   - `GRAFANA_ROOT_URL=https://logs.example.com/`（必须含尾部斜杠）
   - `GRAFANA_COOKIE_SECURE=true`
   - 注意：已有 `grafana_data` 卷时修改 `GRAFANA_ADMIN_PASSWORD` 不会重置既有密码。
2. **反代核心要点**（模板见 `assets/proxy/`）：
   - **Nginx**（[nginx-grafana.conf](../../assets/proxy/nginx-grafana.conf)）：独立 HTTPS server，转发 `Host`/`X-Forwarded-Proto`/`X-Real-IP`，显式转发 `/api/live/ws` 的 `Upgrade` 与 `Connection`（Grafana Live WebSocket），不配置抢占 `.js`/`.css`/`.png` 的静态正则；
   - **Caddy**（[caddy-grafana.Caddyfile](../../assets/proxy/caddy-grafana.Caddyfile)）：自动签发 TLS 证书并原生支持 WebSocket 转发；
   - **宝塔面板（可选环境适配）**（[baota-grafana.conf](../../assets/proxy/baota-grafana.conf)）：保留证书验证目录（`/.well-known/acme-challenge/`）与敏感路径防护，**务必移除宝塔默认站点里的静态图片/JS/CSS 正则 location 与 SPA 回退**，不启用 PHP 处理；修改前备份原站点配置并以运行实例执行 `nginx -t` 通过后再平滑重载。
3. **容器内反代注意**：若 Nginx/Caddy 运行在容器中，不可代理到 `127.0.0.1:3030`（指向反代自身），应建立仅连接反代与 Grafana 的独立桥接网络并通过 `http://grafana:3000` 转发。

---

## 4. 隔离演练与无损回滚铁律

1. **离线校验**：先运行本 Skill 的 `node scripts/validate-stack-config.mjs <stackDir>`，再用 `docker compose config`、镜像内 `alloy validate` 与 `loki -verify-config` 校验。
2. **隔离演练**：使用独立项目名（如 `app-logs-rehearsal`）与演练端口（如 `13030`），验证代理写操作返回 `403`、干扰容器与日志栈自身 `0` 入库、同名换容器无缝续采、三组件重启历史保留、停日志栈时业务独立可用、Viewer 只读写入返回 `403`。演练结束仅对演练项目执行 `down -v`。
3. **生产无损暂停与回滚**：
   - 采集异常、磁盘告警或业务回退至未脱敏旧版时，仅执行：
     ```sh
     docker compose -p app-logs -f compose.yaml stop alloy socket-proxy
     ```
   - **严禁对生产日志栈执行 `docker compose down -v`**；保留全部持久卷与读取位置，记录可能缺口的时间窗口；升级镜像版本时通过 `docker buildx imagetools inspect` 核对新多架构摘要并保留旧配置备份。
