---

description: "Executable task list for Feature 016: logging Skill GLA 参考架构、P0 适配器与确定性只读校验脚本（v0.2.0）"
---

# Tasks: `logging` Skill GLA 参考架构、P0 适配器与确定性只读校验脚本（v0.2.0）

**Input**: Design documents from `/specs/016-logging-gla-stack-and-scripts/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/scripts-and-assets-contract.md`, `quickstart.md`

**Tests**: 本 Feature 明确要求新增 `tests/logging-scripts.test.ts`（含脱离管理仓独立运行测试）并更新 `tests/logging-skill-compat.test.ts` 与 `evals/logging/evals.json`（`FR-005`、`FR-006`），已编入对应 User Story 阶段。

**Organization**: 任务按 User Story（`US1`–`US3`）分组，操作独立文件的任务标记 `[P]` 支持高并发执行。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（操作不同文件、无未完成前置依赖）
- **[Story]**: 对应 `spec.md` 中的 User Story（`US1` / `US2` / `US3`）

---

## Phase 1: User Story 1 - 首套非强制 GLA 参考架构的专题规范、P0 适配器与中性资产 (Priority: P1) 🎯 MVP

**Goal**: 交付 `analytics-alerting.md`、3 份 P0 基础设施适配器（Alloy / Local+Loki / Docker Compose+Proxy）、更新 `adapters/registry.json`，并交付完整中性可复制的 `assets/gla-stack/`、`assets/proxy/` 与 `assets/queries/`

**Independent Test**: 将 `skills/logging/assets/gla-stack/` 复制至临时目录，通过 `validate-stack-config.mjs` 验证全部 14 项安全与保留契约（0 失败），且全目录零业务私有残留、零明文凭据、零空目录

### 专题规范与 P0 基础设施适配器

- [X] T001 [P] [US1] 新增 `skills/logging/references/analytics-alerting.md`：覆盖本地/Docker `jq` 排查、LogQL 精确与聚合查询、防误计统计口径（仅计规范访问事件、排除 `/health` 与 `/assets/*`、过滤 `__error__=""`、无样本不等于零错误）、标准 6 面板看板设计、低噪告警规则与降噪策略，以及 Logs vs Metrics 职责边界（对齐 `FR-001`）
- [X] T002 [P] [US1] 新增 `skills/logging/adapters/collectors/grafana-alloy.md`：满足采集器适配器 6 项必含契约，覆盖 Docker/File/Journald 采集、`sys.env()`、`keepequal` 字面容器名匹配、`stage.template` + `stage.drop` 反向过滤、`stage.label_keep` 低基数收口、`--storage.path` checkpoint 持久化、背压与 Promtail（2026-03-02 EOL）向 Alloy 迁移指引（`alloy convert --source-format=promtail`）（对齐 `FR-002`）
- [X] T003 [P] [US1] 新增 `skills/logging/adapters/storage/local-and-loki.md`：满足存储适配器 5 项必含契约，覆盖 Docker `json-file` 轮转 + `jq` 本地查询、Loki 3.x TSDB Schema v13（`index.period: 24h`）、轻量纯 JSON 模式 vs Structured Metadata 模式、Compactor 异步保留清理与磁盘估算、对象存储演进及标准 LogQL（对齐 `FR-002`）
- [X] T004 [P] [US1] 新增 `skills/logging/adapters/platforms/docker-compose-and-proxy.md`：满足平台适配器 4 项必含契约，覆盖单机/2C4G、同机多项目（Docker Label 准入）与多主机集中采集（HTTPS+认证）拓扑、Docker Socket Proxy 最小只读白名单（含 `NETWORKS=1`）与不可信多租户禁止挂载 socket 边界、Nginx/Caddy/宝塔可选 HTTPS + `/api/live/ws` WebSocket 反代与无损回滚铁律（对齐 `FR-002`）
- [X] T005 [US1] 更新 `skills/logging/adapters/registry.json`：将 `grafana-alloy`（`adapters/collectors/grafana-alloy.md`）、`local-docker-jq` 与 `grafana-loki`（`adapters/storage/local-and-loki.md`）、`docker-compose`（`adapters/platforms/docker-compose-and-proxy.md`）升级为 `status: "verified-contract"`；将 P1/P2 的 `plannedFeature` 顺延修正为 `017` / `018`（依赖 T002–T004）（对齐 `FR-002`、`SC-004`）

### 中性可复制资产（`assets/gla-stack/`、`assets/proxy/`、`assets/queries/`）

- [X] T006 [P] [US1] 创建 `skills/logging/assets/gla-stack/compose.yaml` 与 `skills/logging/assets/gla-stack/.env.example`：固定 4 组件多架构版本与 SHA-256 摘要（`tecnativa/docker-socket-proxy:3.4`、`grafana/alloy:v1.22.1`、`grafana/loki:3.7.11`、`grafana/grafana:13.4.0`）、独立项目名 `${COMPOSE_PROJECT_NAME:-app-logs}`、仅 `socket-proxy` 挂 `:ro` socket 并显式开 `CONTAINERS=1`/`EVENTS=1`/`INFO=1`/`NETWORKS=1` 且关全部写/执行/Secrets、仅 Grafana 绑 `127.0.0.1:${GRAFANA_PORT:-3030}:3000`、fail-closed `${GRAFANA_ADMIN_PASSWORD:?}`、关匿名/注册/Viewer 编辑、4 组件配 `mem_limit`/`cpus` 与自身 `logging` 轮转、顶层 `volumes` 不硬编码共享全局 `name:`（对齐 `FR-003`、`SC-001`）
- [X] T007 [P] [US1] 创建 `skills/logging/assets/gla-stack/config.alloy` 与 `skills/logging/assets/gla-stack/loki.yaml`：`config.alloy` 使用 `sys.env()`、`keepequal` 精确容器名匹配、`drop_malformed = true`、`stage.template` + `stage.drop` 进程/开发事件过滤、`stage.label_keep` 仅留 `service_name` 与 `environment`、零原文回显；`loki.yaml` 配置 `store: tsdb`、`schema: v13`、`period: 24h`、`retention_period: 168h`、`reject_old_samples: true`、`compactor.retention_enabled: true`、`delete_request_store: filesystem` 与 `analytics.reporting_enabled: false`（对齐 `FR-003`、`SC-001`）
- [X] T008 [P] [US1] 创建 `skills/logging/assets/gla-stack/grafana/provisioning/datasources/loki.yaml`、`skills/logging/assets/gla-stack/grafana/provisioning/dashboards/dashboards.yaml` 与 `skills/logging/assets/gla-stack/grafana/dashboards/app-logs-overview.json`：数据源固定中性 UID `app-loki` 指向 `http://loki:3100`；只读看板（`editable: false`）含 6 面板（业务请求量、5xx 响应数、异常与中断数、P95 延迟、慢请求列表、最近错误），统一按访问事件统计并过滤 `/health`、`/assets/*` 与 `__error__=""`（对齐 `FR-003`）
- [X] T009 [P] [US1] 创建 `skills/logging/assets/proxy/nginx-grafana.conf`、`skills/logging/assets/proxy/caddy-grafana.Caddyfile` 与 `skills/logging/assets/proxy/baota-grafana.conf`：统一使用中性域名占位 `logs.example.com` 与上游 `127.0.0.1:3030`，覆盖 HTTPS、安全头与 `/api/live/ws` WebSocket 升级转发，移除任何抢占 Grafana 静态 JS/CSS/图片的正则 location（对齐 `FR-003`）
- [X] T010 [P] [US1] 创建 `skills/logging/assets/queries/docker-jq-recipes.sh` 与 `skills/logging/assets/queries/loki-logql-recipes.logql`：提供按 `traceId`、按 `release`、按 5xx/错误、按慢请求及分位数聚合的标准中性查询模板（含 `fromjson? | objects`、`__error__=""` 与禁止 `docker logs -t` 注释）（对齐 `FR-003`）

**Checkpoint**: 全部 P0 基础设施适配器与中性可复制资产就位

---

## Phase 2: User Story 2 - 三个自包含纯 `node:*` 确定性只读校验脚本与隔离单测 (Priority: P1)

**Goal**: 交付零外部依赖、零 `shell: true`、100% 只读且不回显敏感原文的 3 个 `.mjs` 脚本，并通过 Vitest 隔离单测与脱离仓库独立运行验证

**Independent Test**: 运行 `npx vitest run tests/logging-scripts.test.ts`，确认 3 个脚本的正/反/边界用例与“复制至脱离 `node_modules` 的临时目录直接运行”测试 100% 通过

- [X] T011 [P] [US2] 实现 `skills/logging/scripts/audit-project.mjs`：纯 `node:*` ESM 只读项目扫描脚本，按 `data-model.md` §1 与 `contracts/scripts-and-assets-contract.md` §1.1 探测技术栈、日志库、裸 `console.*` 热点（`LG01`）、疑似记录 `req.headers`/`req.body`/`req.cookies`/`process.env`/`password`/`authorization` 的调用（`LG07`）与 Compose `json-file` 缺失轮转上限（`LG12`），输出 `ProjectAuditReport` JSON（支持 `--fail-on-error`），严禁修改目标文件与使用 `shell: true`（对齐 `FR-004`）
- [X] T012 [P] [US2] 实现 `skills/logging/scripts/validate-log-sample.mjs`：纯 `node:*` ESM NDJSON 校验脚本，支持 `<filePath>` 与 `--stdin` 及 `--max-line-bytes=16384`，按 `data-model.md` §2 与 `contracts/scripts-and-assets-contract.md` §1.2 校验 JSON 合法性与无 ANSI（`LG02`）、时间/等级存在与跨行字段类型稳定（`LG03`）、递归敏感键名（豁免 `totalTokens` 等合法数值计数）与字符串敏感模式及控制字符（`LG07`，**绝不回显命中的敏感原文**）、单行字节上限（`LG08`），违规返回退出码 `1`（对齐 `FR-004`）
- [X] T013 [P] [US2] 实现 `skills/logging/scripts/validate-stack-config.mjs`：纯 `node:*` ESM 离线配置契约校验脚本，按 `data-model.md` §3 与 `contracts/scripts-and-assets-contract.md` §1.3 对 `<stackDir>` 的 `compose.yaml`、`config.alloy`、`loki.yaml` 执行全部 14 项 `LG09`–`LG15` 静态契约校验（镜像摘要、Grafana 仅回环、内部服务零端口、Alloy 零挂 socket、Socket Proxy 最小白名单含 `NETWORKS=1`、卷隔离、Grafana 安全加固、全组件资源与自身轮转、Loki TSDB v13 + `24h` + Compactor + 关遥测、Alloy `sys.env()` + `drop_malformed` + `label_keep` 低基数），违规返回退出码 `1`（对齐 `FR-004`、`SC-001`）
- [X] T014 [US2] 新增 `tests/logging-scripts.test.ts`：在 `os.tmpdir()` 隔离环境中测试 3 个 `.mjs` 脚本的正/反/边界用例（含运行时动态拼接模拟长令牌验证 `validate-log-sample.mjs` 拦截且输出 JSON 不含敏感原文、`totalTokens: 120` 合法豁免、`validate-stack-config.mjs` 通过 `skills/logging/assets/gla-stack` 并精准拦截各类破契约反例、以及将 `scripts/` 与 `assets/gla-stack/` 复制至脱离仓库 `node_modules` 的独立临时目录直接 `execFileSync("node", ...)` 运行）（依赖 T006–T008、T011–T013）（对齐 `FR-006`、`SC-001`、`SC-002`）

**Checkpoint**: 3 个自包含脚本及其隔离/脱仓测试全部绿灯

---

## Phase 3: User Story 3 - `logging` v0.2.0 升级、Tier 2 独立 CI 工作流与全仓同步 (Priority: P2)

**Goal**: 完成 `skills/logging` `0.2.0` 版本同步、`SKILL.md` 导航升级、评估集扩充、独立路径过滤 Tier 2 工作流与仓库文档更新

**Independent Test**: `validate --strict`、`version-sync --check`、`check-repo-integrity.mjs` 与 `tests/logging-skill-compat.test.ts` 全部通过，`SKILL.md` 正文 `<= 260` 行

- [X] T015 [US3] 更新 `skills/logging/SKILL.md`、`skills/logging/package.json` 与 `skills/logging/CHANGELOG.md` 同步升级至 `0.2.0`：在 `SKILL.md` 中补充 [analytics-alerting.md](../../skills/logging/references/analytics-alerting.md)、3 份 P0 基础设施适配器、`assets/` 目录导航及“相对本 Skill 目录执行 3 个 `scripts/*.mjs`”的中立调用说明（保持正文 `<= 260` 行、零单宿主硬编码语法、零跨目录越界链接）（依赖 T001–T013）（对齐 `FR-005`、`SC-003`）
- [X] T016 [P] [US3] 更新 `evals/logging/evals.json`：版本同步至 `0.2.0`，追加覆盖 GLA 完整模板交付、确定性脚本校验（`audit-project`/`validate-log-sample`/`validate-stack-config`）与 Grafana HTTPS/WebSocket 反代排查的用例，使总用例数 `>= 20`（对齐 `FR-005`、`SC-005`）
- [X] T017 [P] [US3] 更新 `tests/logging-skill-compat.test.ts`：同步版本断言为 `0.2.0`、断言 `adapters/registry.json` 有 5 项 `verified-contract` 且文档全部存在、`evals/logging/evals.json` 含 `>= 20` 条用例、`skills/logging/scripts/*.mjs` 全部存在且无外部导入或 `shell: true`（对齐 `FR-006`、`SC-003`、`SC-004`）
- [X] T018 [P] [US3] 新增 `.github/workflows/logging-artifact-verify.yml`：最小只读权限 `permissions: contents: read`，仅监听 `skills/logging/**` 与工作流自身（及 `workflow_dispatch`），在临时隔离目录脱离仓库执行 3 个 `.mjs` 脚本独立验证、对复制的 `assets/gla-stack/` 运行 `validate-stack-config.mjs`、`docker compose config` 与镜像内 `alloy validate` & `loki -verify-config`（对齐 `FR-007`、`SC-005`）
- [X] T019 [P] [US3] 更新 `README.md`（Skills 表格 `logging` 版本升级至 `0.2.0`）与 `docs/roadmap.md`（更新 `016-logging-gla-stack-and-scripts` `v0.2.0` 完成状态并将后续多语言/异构存储 Feature 顺延标注为 `017` / `018`，保持与并行 `015` 零冲突）（对齐 `FR-007`、`SC-003`）

---

## Phase 4: Polish & Final Verification（全量确定性验收）

**Purpose**: 执行 `quickstart.md` 全部 Tier 1 与本地隔离 Tier 2 验收步骤，诚实记录 Docker 镜像内实测可用性，确保零触碰并行目录与既有 Skill

- [X] T020 运行 `specs/016-logging-gla-stack-and-scripts/quickstart.md` 全部验证：Biome、`tsc --noEmit`、`tsc -p tsconfig.build.json`、全量 Vitest、隔离 `HOME` 下 `list`、`validate --strict`、`version-sync --check`、`check-repo-integrity.mjs`、`./specifyw integration status`、脱离仓库临时目录运行 3 个 `.mjs` 脚本，以及（若宿主机 Docker 可用则运行）Compose 配置展开检查，并核查 `git status` 未触碰 `specs/015-frontend-init-audit-nextjs/`、`docs/frontend-init/`、`skills/frontend-init/` 与 `src/`（对齐 `SC-001`–`SC-005`）

---

## Dependencies & Execution Order

- **Phase 1（US1：T001–T010）**：T001–T004、T006–T010 互不依赖可高并发编写；T005 依赖 T002–T004。
- **Phase 2（US2：T011–T014）**：T011–T013 可并行实现（可与 Phase 1 同步进行）；T014 依赖 T006–T008 与 T011–T013。
- **Phase 3（US3：T015–T019）**：T015 依赖 T001–T013；T016、T018、T019 可并行；T017 依赖 T005、T011–T013、T015、T016。
- **Phase 4（Verification：T020）**：依赖 T001–T019 全部完成。
