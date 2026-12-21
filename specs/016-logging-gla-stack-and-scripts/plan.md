# Implementation Plan: `logging` Skill GLA 参考架构、P0 适配器与确定性只读校验脚本（v0.2.0）

**Branch**: `feat/016-logging-gla-stack-and-scripts` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/016-logging-gla-stack-and-scripts/spec.md`

## Summary

本 Feature（`016` / `v0.2.0`）补齐 `skills/logging/` 首套完整参考实现（Grafana + Loki 3.x + Alloy）与机器可验证的确定性只读脚本：
1. 新增专题规范 `references/analytics-alerting.md` 及 3 份 P0 基础设施适配器（`collectors/grafana-alloy.md`、`storage/local-and-loki.md`、`platforms/docker-compose-and-proxy.md`），并将 `adapters/registry.json` 中 4 项 P0 设施升级为 `verified-contract`；
2. 交付零业务耦合、可直接复制部署的静态资产：`assets/gla-stack/`（Compose、`.env.example`、Alloy、Loki、Grafana Provisioning & 6 面板只读看板）、`assets/proxy/`（Nginx / Caddy / 宝塔可选反代）与 `assets/queries/`（jq & LogQL 片段库）；
3. 实现 3 个脱离管理仓可独立执行的纯 `node:*` ESM 只读校验脚本（`scripts/audit-project.mjs`、`scripts/validate-log-sample.mjs`、`scripts/validate-stack-config.mjs`），配套隔离单元测试 `tests/logging-scripts.test.ts`（含脱离 `node_modules` 独立运行实测）；
4. 同步将 `skills/logging` 升级至 `0.2.0`（更新 `SKILL.md` ≤ 260 行、`package.json`、`CHANGELOG.md`、`evals/logging/evals.json` ≥ 20 用例与 `tests/logging-skill-compat.test.ts`），新增独立路径过滤的 Tier 2 CI 工作流 `.github/workflows/logging-artifact-verify.yml`，并更新 `README.md` 与 `docs/roadmap.md`。

## Technical Context

**Language/Version**: Node.js `>= 22.13` ESM (`.mjs`), Markdown, JSON, YAML, Alloy HCL, Nginx/Caddy conf, TypeScript (`tests/*.test.ts`)

**Primary Dependencies**: 运行时零外部依赖（3 个 `.mjs` 脚本仅使用 `node:fs`、`node:path`、`node:readline`、`node:process`、`node:url`）；`skills/logging/package.json` 零 `dependencies` / `devDependencies` / `peerDependencies`

**Storage**: 纯文件系统（静态模板与只读校验，无外部存储写入）

**Testing**: Vitest 隔离单测（`tests/logging-scripts.test.ts` + `tests/logging-skill-compat.test.ts` + 全量回归）+ `biome check` + `tsc --noEmit` + `tsc -p tsconfig.build.json` + `validate --strict` + `version-sync --check` + `check-repo-integrity.mjs` + `./specifyw integration status`；Tier 2 隔离验证工作流 `.github/workflows/logging-artifact-verify.yml`

**Target Platform**: OpenAI Codex · Anthropic Claude Code · Google Antigravity（macOS / Linux / Windows，Node.js `>= 22.13`）

**Project Type**: 通用 Agent Skill 产品包扩展（`metadata.kind: guidance`，内置纯只读确定性 `.mjs` 工具与中性模板）

**Performance Goals**: 3 个 `.mjs` 脚本单次运行 `< 500 ms`（常规项目与样本），`SKILL.md` 正文保持 `<= 260` 行

**Constraints**:
- 3 个 `.mjs` 脚本严禁引用外部 npm 包、严禁使用 `shell: true`、严禁修改目标目录文件、严禁在输出中回显敏感明文；
- 测试与文档源码严禁包含触发仓级 `SECRET_PATTERNS` 扫描器的真实私钥或超长密钥字面串（单测在运行时动态拼接模拟令牌）；
- 严禁创建空目录或 `.gitkeep`；
- 严禁触碰并行目录 `specs/015-frontend-init-audit-nextjs/`、`docs/frontend-init/`、`skills/frontend-init/`、`src/` 及开发者真实全局目录。

**Scale/Scope**: 1 份新参考文档 + 3 份 P0 适配器 + 12 个中性资产文件 + 3 个自包含 `.mjs` 脚本 + 1 个新测试文件 + 1 个独立 Tier 2 CI 工作流 + 版本/文档同步

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）逐条核验：
- **I. 单一权威源码与清晰边界**：PASS —— 全部产品资产位于扁平 `skills/logging/`，零业务私有标识，不触碰 `.agents/skills/` 或并行 `015` 规格。
- **II. 可移植、自包含、依赖解耦**：PASS —— 3 个 `.mjs` 脚本仅用 `node:*`（脱离管理仓 `node_modules` 实测可独立运行），`package.json` 零外部依赖，零绝对路径或越界链接。
- **III. 规范兼容与三端一致**：PASS —— `SKILL.md` 使用“相对本 Skill 安装目录执行 `node scripts/<name>.mjs`”中立表述，零 `${CLAUDE_SKILL_DIR}` 或单宿主调用符，正文 `<= 260` 行。
- **IV. 无损生命周期与安全底线**：PASS —— 3 个脚本 100% 只读、零 `shell: true`、零明文密钥入库、不回显敏感原文，全部测试在 `os.tmpdir()` 隔离运行。
- **V. 三层质量保障严禁混淆**：PASS —— 严格区分 Tier 1（Biome/tsc/Vitest/`validate --strict`）、Tier 2（独立 `.github/workflows/logging-artifact-verify.yml` 隔离验证）、Tier 3（`evals.json` `schema-valid`，真实宿主实测如实标“待验证”）；离线环境无 Docker daemon 时不伪报镜像内验证已执行。
- **VI. KISS、DRY、YAGNI 与规格一致性**：PASS —— 仅落地已确认的 P0 闭环，零外部 YAML 解析依赖，独立 Tier 2 workflow 不拖累 `frontend-init`。

**Post-Design Re-check**: PASS（所有脚本契约、资产清单与测试均无宪章违规）。

## Project Structure

### Documentation (this feature)

```text
specs/016-logging-gla-stack-and-scripts/
├── spec.md                              # 功能规格说明
├── plan.md                              # 本实施计划
├── research.md                          # 技术与解析策略决策
├── data-model.md                        # 3 个脚本 JSON 输出与注册表升级模型
├── quickstart.md                        # 端到端验收指南
├── checklists/
│   └── requirements.md                  # 规格质量检查清单
├── contracts/
│   └── scripts-and-assets-contract.md   # 脚本 CLI/退出码与模板安全契约
└── tasks.md                             # 可执行任务清单（由 speckit-tasks 生成）
```

### Source Code (repository root)

```text
skills/logging/
├── package.json                                      # 更新：0.2.0
├── CHANGELOG.md                                      # 更新：追加 0.2.0 变更
├── SKILL.md                                          # 更新：0.2.0、增补新参考/适配器/资产与相对目录脚本调用说明（<= 260 行）
├── references/
│   └── analytics-alerting.md                         # 新增：jq/LogQL、统一统计口径、6 面板看板、低噪告警与 Logs vs Metrics
├── adapters/
│   ├── registry.json                                 # 更新：4 项 P0 设施升 verified-contract，P1/P2 编号顺延 017/018
│   ├── collectors/
│   │   └── grafana-alloy.md                          # 新增：Alloy Docker/File/Journald、过滤、checkpoint 与 Promtail 迁移
│   ├── storage/
│   │   └── local-and-loki.md                         # 新增：Docker/jq 与 Loki 3.x TSDB v13/Structured Metadata/保留清理
│   └── platforms/
│       └── docker-compose-and-proxy.md               # 新增：单机/多项目/多主机、Socket Proxy、Nginx/Caddy/宝塔与无损回滚
├── assets/
│   ├── gla-stack/
│   │   ├── compose.yaml                              # 新增：4 组件最小权限独立 Compose 栈（固定多架构摘要）
│   │   ├── .env.example                              # 新增：中性环境变量占位模板
│   │   ├── config.alloy                              # 新增：sys.env + keepequal + 低基数标签 Alloy 管道
│   │   ├── loki.yaml                                 # 新增：TSDB v13 + 24h + Compactor 保留清理
│   │   └── grafana/
│   │       ├── provisioning/
│   │       │   ├── datasources/loki.yaml             # 新增：固定 UID app-loki 数据源预置
│   │       │   └── dashboards/dashboards.yaml        # 新增：看板自动加载预置
│   │       └── dashboards/app-logs-overview.json     # 新增：6 面板只读应用日志总览看板
│   ├── proxy/
│   │   ├── nginx-grafana.conf                        # 新增：标准 Nginx HTTPS + WebSocket 反代模板
│   │   ├── caddy-grafana.Caddyfile                   # 新增：Caddy 自动 HTTPS 反代模板
│   │   └── baota-grafana.conf                        # 新增：可选宝塔 Nginx 站点适配模板
│   └── queries/
│       ├── docker-jq-recipes.sh                      # 新增：本地 Docker + jq 标准排查命令集
│       └── loki-logql-recipes.logql                  # 新增：Loki 标准 LogQL 排查与聚合查询集
└── scripts/
    ├── audit-project.mjs                             # 新增：只读项目日志盘点与风险扫描脚本（纯 node:*）
    ├── validate-log-sample.mjs                       # 新增：NDJSON 字段/体积/脱敏校验脚本（纯 node:*）
    └── validate-stack-config.mjs                     # 新增：GLA 栈离线安全与保留契约校验脚本（纯 node:*）

evals/logging/
└── evals.json                                        # 更新：0.2.0，扩充至 >= 20 条用例

tests/
├── logging-scripts.test.ts                           # 新增：3 个 .mjs 脚本正/反/边界与脱离仓库独立运行单测
└── logging-skill-compat.test.ts                      # 更新：0.2.0、5 份 verified-contract 与脚本自包含检查

.github/workflows/
└── logging-artifact-verify.yml                       # 新增：独立路径过滤 Tier 2 隔离验证工作流

README.md                                             # 更新：logging 版本 0.2.0
docs/roadmap.md                                       # 更新：反映 016（v0.2.0）交付与 017/018 顺延编号
```

**Structure Decision**: 延续扁平自包含结构，仅在本次交付文件所在子目录创建路径（零空目录），并将 Tier 2 CI 隔离在独立的 `logging-artifact-verify.yml`，避免修改 `skill-artifact-verify.yml` 导致 `logging` 变更误触 `frontend-init` 构建矩阵。

## Complexity Tracking

无宪章违规项，本表留空。
