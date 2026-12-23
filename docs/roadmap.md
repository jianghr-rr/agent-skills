# agent-skills 分阶段实施路线与验收标准

> **当前进度（2026-12-23）**：
> - **v1 历史基线（Phase 0–5C）**：主流程全部完成，`skills/frontend-init/` 已交付至 **v0.4.0**。
> - **v2 工程化升级（M1–M6）**：**M1–M6（Feature `008`–`013`）已全部完成验收**（见 [v2 升级设计包](v2-upgrade/04-speckit-and-roadmap.md) 与 [新增通用 Skill 标准开发手册](new-skill-playbook.md)），仓库已全面就绪支撑 Codex / Claude Code / Google Antigravity 三端通用 Skill 长期持续研发。
> - **`frontend-init` 深度演进（Feature `015`–`017` → `v0.7.0`）**：Phase 1–3 全部完成验收——落地 Next.js App Router 全链路、现代/存量工具链探测与 5 类反例诊断（`015`）、G02 `#/*`/反 barrel/根目录布局与 G06 逐叶子路由棘轮（`016`）、Monorepo `--workspace` 子应用创建 + 模块化 `--modules` 增量补齐 + 2026 现代工程准则（`017`）（见 [v0.5 优化总体设计](frontend-init/v0.5-optimization-design.md)）。
> - **通用 `logging` Skill（Feature `014`、`016`–`018`）**：Phase 0 架构设计（[docs/logging/](logging/README.md)）已完成并获确认，**Feature `014`（`v0.1.0` 核心基线）与 Feature `016`（`v0.2.0` GLA 参考栈 + 3 个确定性只读 `.mjs` 校验脚本 + Tier 2 CI，顺延避开并行 `015`）已交付验收**，后续按 `017`（多语言 + K8s）→ `018`（异构存储与全栈扩展）渐进演进。
> - **前置需求探索、方案比选与 PRD 技能集（Feature `019` → `v0.1.0`）**：基于已确认的 [前置需求技能集设计](upstream-req-skills-design.md) 完成 `brainstorming`（`model-invoked`）、`grill-with-docs`（`user-invoked`）、`to-prd`（`user-invoked`）三个通用 `guidance` 技能的工程化适配、MIT 溯源、35 条评估基线与隔离多宿主回归验收（Tier 1 全部通过；Tier 2 不适用；三端真实宿主 Tier 3 待验证）。

---

## 0. 通用 `logging` Skill 演进路线（Feature `014`、`016`–`018`）

> 详细架构与验收标准见 [logging 设计包](logging/README.md) 与 [实施路线规划](logging/08-roadmap-and-speckit-plan.md)。

| Feature | 目标版本 | 状态 | 核心交付物 | 依赖 |
| --- | --- | --- | --- | --- |
| `014-logging-core-foundation` | `v0.1.0` | 已完成（Tier 1 通过；三端真实宿主 Tier 3 待验证） | `skills/logging/SKILL.md`（9 模式/3 权限层）、6 份核心参考文档、`adapters/registry.json`、`adapters/languages/nodejs-typescript.md`、`evals/logging/evals.json`、隔离回归测试与 ADR-0007/0008 转正 | v2 基线（M1–M6） |
| `016-logging-gla-stack-and-scripts` | `v0.2.0` | 已完成（Tier 1 + 脱离仓库隔离脚本实测通过；Docker 镜像内验证已接入 Tier 2 CI；三端真实宿主 Tier 3 待验证） | `analytics-alerting.md`、3 份 P0 基础设施适配器（Alloy/Loki/Compose+Proxy）、`assets/`（GLA 栈、Nginx/Caddy/宝塔反代、jq/LogQL）、3 个纯 `node:*` 只读 `.mjs` 校验脚本、`tests/logging-scripts.test.ts` 与 `.github/workflows/logging-artifact-verify.yml` | `014` |
| `017-logging-polyglot-and-k8s` | `v0.3.0` | 规划中 | Python / Go / Java 适配器、Fluent Bit / OTel Collector、Kubernetes DaemonSet 与多主机采集 | `016` |
| `018-logging-enterprise-backends` | `v0.4.0` | 规划中 | Elasticsearch / OpenSearch / ClickHouse / 云托管日志、.NET / PHP / Rust / 前端受控上报、`systemd/journald` | `017` |

---

## 0B. 前置需求探索、方案比选与 PRD 技能集（Feature `019`）

> 设计依据、上游快照 SHA 与配套能力取舍见 [前置需求技能集设计](upstream-req-skills-design.md) 与 [specs/019-upstream-req-skills/](../specs/019-upstream-req-skills/spec.md)。

| Feature | 目标版本 | 状态 | 核心交付物 | 依赖 |
| --- | --- | --- | --- | --- |
| `019-upstream-req-skills` | `v0.1.0`（每包独立记版） | 已完成（Tier 1 严格校验与隔离多宿主回归通过；Tier 2 纯 `guidance` 不适用；Tier 3 `cases-defined` & `schema-valid`，三端真实宿主会话实测待验证） | `skills/brainstorming/`（`model-invoked`：动机探索、2–3 方案强制比选、分节确认、四项规格自检 + Builder Check）、`skills/grill-with-docs/`（`user-invoked`：查证先行决策树追问、默认只读、受控纯领域词典与三重门槛 ADR）、`skills/to-prd/`（`user-invoked`：零重访 9 节 PRD 综合、测试接缝核对、四要素受控可选发布）、每包独立 MIT `LICENSE` 与 `upstream-attribution.md`、`evals/{brainstorming,grill-with-docs,to-prd}/evals.json` 及 `tests/upstream-req-skills-compat.test.ts` | v2 基线（M1–M6） |
| 后续可选配套能力（未占号） | 待规划 | 留待后续独立 Feature 评估 | `to-tickets`（纵向拆票）、`zoom-out`（只读代码领域导览）、`improve-codebase-architecture`（模块深化与架构评审）、`research`、`to-questionnaire`、`handoff` | `019` |

---

## 1. v2 工程化升级里程碑（当前主线：M1–M6 / Feature `008`–`013`）

> 为避免与历史 Phase 0–5C 编号混淆，v2 架构升级采用独立里程碑 **M1–M6**，Feature 编号自 **`008`** 起编（保留 `007` 给独立分支 `codex/007-docker-log-stack`）。

| 里程碑 | Feature | 状态 | 核心交付物 | 依赖 | 可核验验收标准 |
| --- | --- | --- | --- | --- | --- |
| **M0 · 架构审计与总体设计** | Phase 0 设计包 | 已完成 | `docs/v2-upgrade/01–04`、拟议 `ADR-0005/0006` | v1 基线 | 全仓代码/配置/运行实证审计完成；三端官方规范调研与 19 项兼容矩阵落盘；关键架构决策获用户确认 |
| **M1 · 项目治理与文档去漂移** | `008-repo-governance-and-docs` | 已完成 | 宪章 `v1.1.0`、`docs/host-compatibility.md`、转正 `ADR-0005/0006`、更新 `AGENTS.md`/`README.md`/`docs/architecture.md`/`docs/roadmap.md`/`docs/Contributing.md`/`tools/spec-kit/README.md` | M0 | 全仓文档零漂移、零相对断链；`AGENTS.md < 6 KB` 且 `CLAUDE.md` 软链完好；`src/`/`skills/`/`tests/`/`ADR-0001..0004` 零改动；`pnpm verify` 与 `./specifyw integration status` 全绿 |
| **M2 · 多宿主基础架构** | `009-multi-host-architecture` | 已完成 | Antigravity 目录软链零触碰实证、`src/hosts/`、`src/core/discovery.ts`、`--target antigravity`、`--all-targets`、`--scope global\|project` 及同路径去重与管理仓自保拦截 | M1 | 隔离 `HOME` + 临时项目目录测试覆盖 4 目标与同路径去重；Antigravity 实证回填 `docs/host-compatibility.md`；默认目标向后兼容 |
| **M3 · 生命周期安全与模板** | `010-lifecycle-safety-and-templates` | 已完成 | 拆分 `src/lifecycle/`、安装前校验 + 两阶段预检 + 失败原子回滚 + Windows `junction`、`create --kind` + `yaml.stringify` + 去 `.gitkeep`、`doctor` Antigravity 遮蔽检测与 `--fail-on-issues`、更新 `docs/skill-authoring.md` | M2 | 模拟多宿主部分冲突与中途 I/O 异常回滚单测通过；4 类 `--kind` 骨架零 `.gitkeep` 且零警告通过校验；零破坏真实目录 |
| **M4 · 质量门禁与 CI 升级** | `011-quality-gates-and-ci` | 已完成 | 校验器全文本扫描/孤儿目录/内部软链/`**/scripts/**` 检查/禁外部运行时依赖/`--strict`/单宿主语法检测；`scripts/check-repo-integrity.mjs`（文档断链/Spec Kit SHA-256/密钥）接入 `ci.yml` 与 `pnpm audit`；`skill-artifact-verify.yml` PR 路径自动触发；`evals/README.md` 与 `REPORT_TEMPLATE.md` | M3 | 正/反例夹具覆盖全部新增规则（含 `.conf`/`.ts`/`.vue` 密钥与绝对路径拦截）；`validate --strict`、`check:repo` 与全量测试通过 |
| **M5 · 版本与分发闭环** | `012-versioning-and-distribution` | 已完成 | 清理 3 份已手工发版的历史 `frontend-init` changeset；实现 `src/lifecycle/version-sync.ts` 与 `pnpm skills:version-sync`（支持 `--dry-run`/`--check`/`--no-sync-evals`）串联 `changeset:version`；完善发版/回滚/独立分发指南 | M4 | 隔离仓测试 `version-sync` 自动同步 `package.json`、`SKILL.md`、`evals.json` 且通过 `validate --strict`，真实仓 `.changeset/` 洁净且 `version-sync --check` 通过 |
| **M6 · 存量迁移与新 Skill 就绪** | `013-frontend-init-compat-and-readiness` | 已完成 | `frontend-init` 最小兼容迁移（`metadata.kind: scaffold`、相对目录脚本说明、去 `@oryxjs/*` 文本残留与 `.gitkeep`、描述对齐）、`tests/frontend-init-compat.test.ts`、`evals/frontend-init/reports/0.4.0-readiness.md`、`docs/new-skill-playbook.md`（含 `logging` 启动 Prompt） | M4、M5 | `frontend-init` 既有 10 条测试 + 新增三端兼容回归全通过；`validate --strict`、`version-sync --check`、`check:repo` 全绿；四级实测与待验证状态如实记录 |

---

## 2. v1 历史实施阶段归档（Phase 0–5C，已全部完成）

| 阶段 | 状态 | 核心交付物 | 依赖 | 历史验收摘要 |
| --- | --- | --- | --- | --- |
| **Phase 0 · 调研与总体设计** | 已完成 | `docs/architecture.md`、`docs/adr/0001–0004`、`docs/roadmap.md`、`AGENTS.md` / `CLAUDE.md`、`README.md`、`LICENSE`、`.gitignore` | 无 | 架构决策 D1–D7 落盘，本地 Git 仓初始化完成 |
| **Phase 1 · 仓库工程骨架与 Spec Kit** | 已完成 | `package.json`、`pnpm-workspace.yaml`、`tsconfig.json`、`biome.json`、`vitest.config.ts`、`.changeset/`、`.githooks/`、`lefthook.yml`、`docs/Contributing.md`、`tools/spec-kit/`、`specifyw`、`.specify/memory/constitution.md`、`.agents/skills/speckit-*` | Phase 0 | `pnpm check && pnpm typecheck && pnpm test` 通过；`./specifyw` 与 `codex`/`claude` 双集成状态 `OK` |
| **Phase 2 · Skill 生命周期管理工具** | 已完成 | `specs/002-skill-lifecycle/`、`src/cli/`（`create`、`list`、`install`、`uninstall`、`validate` 基础、`doctor`）、`tests/lifecycle.test.ts` | Phase 1 | 临时隔离 `HOME` 覆盖 `--dry-run`、幂等安装、冲突拒写、失效链接分类与只删受管链接 |
| **Phase 3 · 编写规范、质量门禁与 CI** | 已完成 | `specs/003-skill-quality-gates/`、`docs/skill-authoring.md`、`src/schemas/`、`src/validators/`、`fixtures/`、`.github/workflows/`、`.github/rulesets/` | Phase 2 | 正/反例夹具覆盖 Frontmatter、策略同步、断链、绝对路径、版本失步、敏感信息与 CI 最小权限 |
| **Phase 4 · `frontend-init` 设计资产迁入** | 已完成 | `docs/frontend-init/`、`specs/004-frontend-init-foundation/`、`specs/005-frontend-init-create/`、`specs/006-frontend-init-enhance/` | Phase 1 | 保留 React/Vue、W01–W08、G01–G10 与诚实评估状态，零失效相对链接 |
| **Phase 5 · `frontend-init` Skill 开发** | 已完成（5A–5C + v0.4.0） | v0.1.0 标准定版；v0.2.0 `plan.mjs`/`create.mjs`、三适配器与独立门禁脚本；v0.3.0 只读 `audit.mjs` 与增量 `enhance.mjs`；v0.4.0 根入口直连、隐私安全观测与 `--ssr-client` | Phase 3、Phase 4 | Tier 1 全通过；Tier 2 三适配器创建/构建/类型/产物检查通过（Tier 3 模型评估与 Antigravity 三端实测待 M6 补齐归档） |

---

## 3. 阶段推进约定

- 每个 Feature 严格执行 Spec Kit 完整流程（`speckit-specify → clarify → plan → tasks → analyze → implement → 验收与总结`），禁止跳过规格直接改代码。
- 每个阶段结束时必须给出**可复现的验收证据**，严格区分已实测项与未执行项。
- 涉及远端仓库推送、全局 Skills 目录真实链接安装或清理时，均需用户显式确认后执行。
