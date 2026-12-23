# Feature Specification: `logging` Skill Grafana + Loki + Alloy 参考架构、P0 适配器与确定性只读校验脚本（v0.2.0）

**Feature Branch**: `feat/016-logging-gla-stack-and-scripts`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: User description: "落地 `logging` 通用日志工程 Skill 第二阶段（Feature 016 / v0.2.0，顺延避开并行 `015-frontend-init-audit-nextjs`）：交付 Grafana + Loki 3.x + Alloy 首套非强制参考实现的完整 P0 适配器与中性可复制资产（Compose 栈含最小权限 Docker Socket Proxy、Loki TSDB v13 保留清理、Alloy 精确过滤、Grafana 数据源与看板 Provisioning、Nginx/Caddy/宝塔可选 HTTPS 反代模板、jq 与 LogQL 查询片段库）、查询/看板/告警与 Logs vs Metrics 专题参考文档、3 个脱离管理仓可独立运行的纯 `node:*` 只读确定性校验 `.mjs` 脚本（`audit-project.mjs`、`validate-log-sample.mjs`、`validate-stack-config.mjs`）及 Vitest 隔离单测、独立路径触发的 Tier 2 隔离验证工作流，并将 `skills/logging` 升级至 `0.2.0` 且更新 `adapters/registry.json`、`SKILL.md` 导航与 `evals/logging/evals.json`。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 首套非强制参考实现（Grafana + Loki + Alloy）的 P0 适配器与可复制中性部署资产 (Priority: P1)

作为在单机容器化或多项目共享环境中建设集中日志平台的工程师，我希望 `logging` Skill 提供一套开箱即用、零业务私有耦合、遵循最小权限与无损隔离原则的 **Grafana + Loki 3.x + Alloy** 完整参考配置、反代模板、查询片段库及专题适配器文档，使我能直接交付并按步骤演练验收，而不必从零踩坑。

**Why this priority**: 这是 Phase 0 确定的首套完整参考闭环（L4–L7），覆盖单机/多项目/多主机集中日志、Docker Socket Proxy、Loki v13、Grafana Provisioning、HTTPS + Live WebSocket 反代与故障排查。

**Independent Test**: 将 `skills/logging/assets/gla-stack/` 完整复制至任意隔离目录后，经离线配置校验脚本核验满足 `LG09`–`LG15` 全部安全与保留契约（固定镜像摘要、仅 Grafana 回环监听、零直接挂载 `docker.sock`、卷隔离、fail-closed 强口令、Loki TSDB v13 + `24h` + Compactor、Alloy 低基数标签），零业务私有标识残留。

**Acceptance Scenarios**:

1. **Given** `skills/logging/adapters/` 已交付 `collectors/grafana-alloy.md`、`storage/local-and-loki.md` 与 `platforms/docker-compose-and-proxy.md`，**When** 核查 `adapters/registry.json`，**Then** `grafana-alloy`、`local-docker-jq`、`grafana-loki`、`docker-compose` 四项状态均升级为 `verified-contract` 且其 `doc` 路径真实存在，P1/P2 项仍诚实保持 `planned`。
2. **Given** `skills/logging/assets/gla-stack/` 包含 `compose.yaml`、`.env.example`、`config.alloy`、`loki.yaml` 与 `grafana/provisioning/` + 只读预置看板，**When** 在隔离环境用 `validate-stack-config.mjs` 扫描，**Then** 全部安全、资源、标签与保留策略检查项 100% 通过，零明文密钥、零绝对路径、零特定业务名。
3. **Given** `skills/logging/assets/proxy/` 与 `assets/queries/` 提供 Nginx、Caddy、可选宝塔反代模板与 `jq`/LogQL 标准查询库，以及 `references/analytics-alerting.md` 提供查询口径、看板与低噪告警指南，**When** 核查各模板与文档，**Then** 反代模板覆盖 HTTPS + `/api/live/ws` WebSocket 转发并避免静态资源正则抢占，查询片段严格按规范访问事件统计并过滤解析错误（`__error__=""` / `fromjson? | objects`）。

---

### User Story 2 - 三个自包含纯 `node:*` 确定性只读校验脚本与隔离单测 (Priority: P1)

作为在任意业务项目执行只读审计、样本合规验收或日志栈离线预检的工程师与 Agent，我希望直接运行脱离管理仓也可独立执行的轻量 Node.js 脚本，获得结构化、可复现、零副作用且不回显敏感原文的机器证据，而非完全依赖模型肉眼扫描。

**Why this priority**: 将确定性检查下沉到自包含 ESM `.mjs` 脚本是宪章原则 II/III 的硬要求，也是 `audit` 与 `verify` 模式“基于证据”的核心抓手。

**Independent Test**: 将 3 个脚本复制到脱离仓库 `node_modules` 的独立临时目录，仅用 Node.js `>= 22.13` 针对正/反例夹具运行，验证全部输出合法 JSON、返回准确退出码（通过 `0` / 失败非 `0`）、不修改任何输入文件、且违规报告绝不回显命中的敏感明文。

**Acceptance Scenarios**:

1. **Given** 目标项目目录（含或不含日志库、裸 `console.log`、未配轮转的 Compose `json-file` 或打印 `req.headers`/`req.body` 的高危写法），**When** 运行 `node scripts/audit-project.mjs <targetDir>`，**Then** 只读扫描并输出结构化 JSON（识别技术栈、日志库、容器轮转与带精确文件路径/行号的 findings），零修改目标目录。
2. **Given** 包含合法 NDJSON 行、合法数值计数（如 `totalTokens`）、缺必填字段/类型漂移行、超 `16 KiB` 行或含敏感键/Token/URL 凭据/CRLF 行的样本文件，**When** 运行 `node scripts/validate-log-sample.mjs <sampleFile>`（或通过 `stdin` 传入），**Then** 精准检出全部 schema、体积与脱敏违规，不误杀 `totalTokens` 数值计数，且输出 JSON 中绝不回显命中的敏感值原文。
3. **Given** 合法的 `assets/gla-stack/` 目录与故意破坏安全契约的反例配置（如使用 `:latest`、Grafana 绑 `0.0.0.0`、Alloy 直挂 `docker.sock`、遗漏 `NETWORKS=1`、硬编码共享卷 `name:`、未开 Loki `retention_enabled`、将 `traceId` 设为流标签），**When** 运行 `node scripts/validate-stack-config.mjs <stackDir>`，**Then** 合法模板返回 `ok: true` 且退出码 `0`，每类违规反例均被精准拦截并返回对应 `gateId` 与非零退出码。

---

### User Story 3 - `SKILL.md` v0.2.0 升级、路径隔离的 Tier 2 验证工作流与全仓一致性 (Priority: P2)

作为仓库维护者，我希望 `skills/logging` 平滑升级至 `0.2.0`，在 `SKILL.md` 中清晰说明相对本 Skill 目录执行 3 个 `.mjs` 脚本并导航新增参考与资产文档，配套独立的路径过滤 Tier 2 CI 工作流（仅在 `skills/logging/**` 变更时运行，不触发无关 `frontend-init` 矩阵），并同步评估用例、回归测试与仓库文档。

**Why this priority**: 完成 v0.2.0 的工程闭环，使 Tier 1、Tier 2、Tier 3 质量门禁职责清晰、互不耦合且持续自动化守卫。

**Independent Test**: 运行全仓 Biome、`tsc`、Vitest、`validate --strict`、`version-sync --check`、`check-repo-integrity.mjs` 与 `./specifyw integration status` 全部退出码为 `0`，并核查新增 `.github/workflows/logging-artifact-verify.yml` 具备最小只读权限且路径过滤精准。

**Acceptance Scenarios**:

1. **Given** `skills/logging` 版本升至 `0.2.0` 且 `SKILL.md`、`package.json`、`CHANGELOG.md`、`evals/logging/evals.json` 同步更新，**When** 运行 `validate --strict` 与 `version-sync --check`，**Then** 零错误零警告，`SKILL.md` 正文仍 `<= 260` 行，脚本仅依赖 `node:*` 且零 `shell: true`。
2. **Given** 新增独立工作流 `.github/workflows/logging-artifact-verify.yml`，**When** 核查其触发条件、权限与执行步骤，**Then** `permissions: contents: read`，仅监听 `skills/logging/**` 与工作流自身，在临时隔离目录（脱离仓库 `node_modules`）验证 3 个 `.mjs` 脚本独立执行、模板安全契约校验以及 Docker Compose / Alloy / Loki 配置校验。

---

### Edge Cases

- **独立于管理仓可移植性**：3 个 `.mjs` 脚本严禁引用仓库 `node_modules` 或 `src/`；解析 YAML/Alloy/Compose 配置时须使用零外部依赖的自包含解析逻辑（仅用 `node:fs`/`node:path`/`node:readline`/`node:url` 等内置模块），且不得使用 `shell: true`。
- **仓库密钥扫描器零误报**：在测试夹具与文档中构造脱敏反例时，严禁写入触发全仓 `SECRET_PATTERNS` 静态扫描的真实形态私钥块或超长字面密钥；单测中如需测试长 Token 拦截，必须在测试代码运行时以字符串拼接方式动态构造（避免源码字面量命中静态扫描器）。
- **绝对不回显敏感原文**：`validate-log-sample.mjs` 报告敏感违规时只输出行号、字段路径与规则名，绝不把命中的原始字段值或整行敏感文本打印到输出 JSON。
- **并行工作区隔离**：严格保持只触碰 Feature `016` 与 `logging` 相关文件，严禁修改并行存在的 `specs/015-frontend-init-audit-nextjs/`、`docs/frontend-init/`、`skills/frontend-init/` 与 `src/`。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 必须在 `skills/logging/references/analytics-alerting.md` 交付日志分析、看板与告警专题规范，覆盖本地/Docker `jq` 查询、LogQL 精确与聚合查询、统计口径防误计铁律（单次访问事件、排除探活与静态资源、过滤 `__error__=""`、无样本不等于零错误）、标准首屏 6 面板设计、低噪告警规则与降噪策略，以及 Logs vs Metrics 清晰边界。
- **FR-002**: 必须在 `skills/logging/adapters/` 交付 3 份 P0 基础设施适配器文档并更新 `adapters/registry.json`：
  - `adapters/collectors/grafana-alloy.md`：Docker/File/Journald 采集、`sys.env()`、`keepequal` 字面匹配、`stage.template` + `stage.drop` 反向过滤、低基数 `stage.label_keep`、`--storage.path` 断点持久化、背压重试与 `alloy convert --source-format=promtail` 迁移指引；
  - `adapters/storage/local-and-loki.md`：Docker `json-file` 轮转 + `jq` 本地排查、Loki 3.x TSDB Schema v13（`index.period: 24h`）、轻量纯 JSON vs Structured Metadata 双模式、Compactor 异步保留清理与磁盘估算、对象存储演进及标准 LogQL；
  - `adapters/platforms/docker-compose-and-proxy.md`：单机/2C4G 与同机多项目（Label 准入）及多主机集中采集（HTTPS+认证）拓扑、Docker Socket Proxy 最小只读白名单（含 `NETWORKS=1`）与多租户边界、Nginx/Caddy/宝塔可选 HTTPS + `/api/live/ws` 反代与无损回滚；
  - 更新 `adapters/registry.json`：将 `grafana-alloy`、`local-docker-jq`、`grafana-loki`、`docker-compose` 升级为 `status: "verified-contract"` 并填写对应 `doc` 路径；将规划中后续 Feature 编号按当前仓库序号同步修正（P1 为 `017`、P2 为 `018`）。
- **FR-003**: 必须在 `skills/logging/assets/` 下交付完整、中性、可复制的静态模板资产（零业务名、零明文凭据、零绝对路径）：
  - `assets/gla-stack/compose.yaml`（固定镜像版本与架构兼容摘要、独立项目名变量、仅 `socket-proxy` 挂 `:ro` socket 并显式开 `CONTAINERS`/`EVENTS`/`INFO`/`NETWORKS` 且关全部写/执行/Secrets、仅 Grafana 绑 `127.0.0.1`、fail-closed `${GRAFANA_ADMIN_PASSWORD:?}`、关匿名关注册、全组件 `mem_limit`/`cpus` 与自身 `logging` 轮转、顶层 `volumes` 不硬编码共享全局 `name:`）；
  - `assets/gla-stack/.env.example`（仅占位默认值与必要注释，密码留空待主机安全生成）；
  - `assets/gla-stack/config.alloy`（基于 `sys.env()`、`keepequal` 精确容器名匹配、`drop_malformed = true`、仅保留低基数标签 `service_name` 与 `environment`、不打印被丢弃原文）；
  - `assets/gla-stack/loki.yaml`（TSDB v13、`index.period: 24h`、`retention_period: 168h`、`reject_old_samples: true`、`compactor.retention_enabled: true`、`delete_request_store: filesystem`、`analytics.reporting_enabled: false`）；
  - `assets/gla-stack/grafana/provisioning/datasources/loki.yaml`、`dashboards/dashboards.yaml` 与 `grafana/dashboards/app-logs-overview.json`（只读 `editable: false`、固定中性数据源 UID `app-loki`、6 面板覆盖业务请求量、5xx 响应数、异常与中断数、P95 延迟、慢请求与最近错误）；
  - `assets/proxy/nginx-grafana.conf`、`assets/proxy/caddy-grafana.Caddyfile` 与 `assets/proxy/baota-grafana.conf`（覆盖 HTTPS、安全头、`/api/live/ws` WebSocket 升级转发、无静态正则抢占）；
  - `assets/queries/docker-jq-recipes.sh` 与 `assets/queries/loki-logql-recipes.logql`。
- **FR-004**: 必须在 `skills/logging/scripts/` 下实现 3 个兼容 Node.js `>= 22.13`、仅依赖 `node:*`、零 `shell: true` 的自包含只读 ESM `.mjs` 脚本：
  - `scripts/audit-project.mjs`：接受 `<targetDir>`（可选 `--json`），只读检测语言/日志库、裸打印热点、Compose `json-file` 缺失轮转配置、常见日志敏感写法（如打印 `req.headers`/`req.body`/`authorization`/`password`），输出结构化 JSON；
  - `scripts/validate-log-sample.mjs`：接受 `<filePath>` 或 `--stdin`（可选 `--max-line-bytes=<n>`），校验 NDJSON 单行合法性、基础字段存在与类型稳定性、单行体积上限（默认 16384 字节）与四类脱敏违规（敏感键名且豁免 `totalTokens` 等合法数值计数、URL 凭据、Bearer/Basic、常见密钥前缀、未转义控制字符），输出不含敏感原文的 JSON 摘要并在有违规时返回非零退出码；
  - `scripts/validate-stack-config.mjs`：接受 `<stackDir>`，离线静态核验 `compose.yaml`、`config.alloy`、`loki.yaml` 满足 12+ 项 `LG09`–`LG15` 契约（固定镜像版本/摘要、Grafana 仅绑 `127.0.0.1`、非 Grafana 服务零端口映射、Alloy 零挂 `docker.sock`、Socket Proxy 开 `CONTAINERS`/`EVENTS`/`INFO`/`NETWORKS` 且关 `POST`/`EXEC`/`SECRETS`、顶层 `volumes` 无全局硬编码 `name:`、fail-closed 管理员口令、关闭匿名与注册、全组件配 `mem_limit` 与 `logging` 轮转、Loki TSDB v13 + `24h` + `retention_enabled: true`、Alloy 使用 `sys.env()` 与 `label_keep` 低基数标签），违规时返回非零退出码。
- **FR-005**: 必须更新 `skills/logging/SKILL.md`（正文仍 `<= 260` 行）、`package.json`、`CHANGELOG.md` 与 `evals/logging/evals.json` 同步升版至 `0.2.0`：在 `SKILL.md` 中补充 `analytics-alerting.md`、3 份新 P0 适配器、模板资产目录与相对本 Skill 目录运行 3 个 `.mjs` 脚本的清晰说明（严禁硬编码 `${CLAUDE_SKILL_DIR}` 或单宿主语法）；在 `evals/logging/evals.json` 追加覆盖确定性脚本调用、GLA 模板交付与反代排查的用例（总用例数 `>= 20`）。
- **FR-006**: 必须新增 `tests/logging-scripts.test.ts` 并更新 `tests/logging-skill-compat.test.ts`：
  - `tests/logging-scripts.test.ts` 在 `os.tmpdir()` 隔离环境覆盖 3 个 `.mjs` 脚本的正/反/边界用例，并包含“复制脚本至独立临时目录脱离仓库 `node_modules` 直接通过 `execFileSync("node", ...)` 执行”的真实可移植性测试；
  - `tests/logging-skill-compat.test.ts` 更新版本断言至 `0.2.0`、验证 5 份 `verified-contract` 适配器文档真实存在且零空目录。
- **FR-007**: 必须新增独立路径过滤的 Tier 2 CI 工作流 `.github/workflows/logging-artifact-verify.yml`（`permissions: contents: read`，仅在 `skills/logging/**` 与工作流自身变更或 `workflow_dispatch` 时触发），在不影响 `frontend-init` 矩阵的前提下，于隔离临时目录脱离本仓执行 3 个 `.mjs` 脚本独立验证、对复制后的 `assets/gla-stack/` 执行 `validate-stack-config.mjs`、`docker compose config` 以及镜像内 `alloy validate` 与 `loki -verify-config`；并同步更新 `README.md` 与 `docs/roadmap.md`（反映 `0.2.0` 与 Feature 编号顺延至 `016`/`017`/`018`）。

### Key Entities

- **GLAReferenceStackAssets（`skills/logging/assets/gla-stack/`）**：可整包复制的独立日志平台配置集（Compose + `.env.example` + Alloy + Loki + Grafana Provisioning & Dashboard），全部镜像摘要固定、零业务私有耦合。
- **LoggingVerificationScripts（`skills/logging/scripts/*.mjs`）**：3 个零外依赖、纯 `node:*`、只读确定性校验 CLI 工具，输出稳定 JSON 证据。
- **LoggingTier2Workflow（`.github/workflows/logging-artifact-verify.yml`）**：独立路径过滤的 Tier 2 隔离资产与配置验证工作流。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `skills/logging/assets/gla-stack/` 经 `node skills/logging/scripts/validate-stack-config.mjs` 离线校验 100% 通过（0 失败），且脱离本仓复制到临时目录后 3 个 `.mjs` 脚本均可独立正常执行。
- **SC-002**: 新增与既有 Vitest 单元测试 100% 通过，覆盖 3 个 `.mjs` 脚本的正例、反例、脱敏不回显敏感原文、合法数值计数白名单豁免与脱离仓库独立运行。
- **SC-003**: `skills/logging/SKILL.md` 正文仍 `<= 260` 行；`skills:validate --strict`、`skills:version-sync --check`、`check-repo-integrity.mjs`、Biome、`tsc --noEmit` 与 `./specifyw integration status` 全部退出码为 `0`（0 错误 0 警告）。
- **SC-004**: `skills/logging/adapters/registry.json` 中 5 项 P0 适配器（`nodejs-typescript`、`grafana-alloy`、`local-docker-jq`、`grafana-loki`、`docker-compose`）均为 `verified-contract` 且文档全部存在，目录内零 `.gitkeep`、零空目录、零外依赖。
- **SC-005**: `evals/logging/evals.json` 版本同步为 `0.2.0` 且包含 `>= 20` 条通过 Schema 校验的用例；`.github/workflows/logging-artifact-verify.yml` 具备最小只读权限与独立路径触发。

## Assumptions

- 离线沙箱环境中若无可用 Docker daemon，Feature `016` 验收将如实记录 `validate-stack-config.mjs` 与 3 个 `.mjs` 脱离仓库独立运行已实测通过，将 `docker compose config` / 镜像内 `alloy validate` & `loki -verify-config` 标为“已纳入 Tier 2 CI 工作流，本地无 Docker 实测待验证”（若有 Docker daemon 则就地实测并记录真实结果）。
- 本 Feature 严禁触碰并行目录 `specs/015-frontend-init-audit-nextjs/`、`docs/frontend-init/`、`skills/frontend-init/` 与 `src/`。
- `assets/gla-stack/compose.yaml` 中锁定的多架构（`linux/amd64` + `linux/arm64`）官方镜像版本与摘要沿用 2026-12-21 已验证基线（`tecnativa/docker-socket-proxy:3.4`、`grafana/alloy:v1.22.1`、`grafana/loki:3.7.11`、`grafana/grafana:13.4.0`），并在文档中注明升级与摘要核验方法。
