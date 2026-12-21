# agent-skills 分阶段实施路线与验收标准

> **当前进度**：**Phase 0–5C 全部主流程已完成**（2026-12-21）；`skills/frontend-init/` 已升级至 **v0.4.0**（已通过三适配器 Tier 2 全量检查与无头 Chrome 真实页面/404 校验）。

| 阶段 | 状态 | 核心交付物 | 依赖 | 可核验验收标准 |
| --- | --- | --- | --- | --- |
| **Phase 0 · 调研与总体设计** | 已完成 | `docs/architecture.md`、`docs/adr/0001–0004`、`docs/roadmap.md`、`AGENTS.md` / `CLAUDE.md`、`README.md`、`LICENSE`、`.gitignore` | 无 | 关键架构决策 D1–D7 全部确认并落盘；本地 Git 仓初始化完成；零失效文档相对链接；未修改任何全局 Skill 与原 `oryxjs` 仓库 |
| **Phase 1 · 仓库工程骨架与 Spec Kit** | 已完成 | `package.json`、`pnpm-workspace.yaml`、`tsconfig.json`、`biome.json`、`vitest.config.ts`、`.changeset/`、`.githooks/`、`lefthook.yml`、`docs/Contributing.md`、`tools/spec-kit/`、`specifyw`、全新 `.specify/memory/constitution.md`、`.agents/skills/speckit-*` | Phase 0 | `pnpm check && pnpm typecheck && pnpm test` 通过；`./specifyw version` 与 `codex`/`claude` 双集成状态正常；宪章零 OryxJS 业务残留；Git Hooks 可在本地生效 |
| **Phase 2 · Skill 生命周期管理工具** | 已完成 | `specs/002-skill-lifecycle/`、`src/cli/`（`create`、`list`、`install`、`uninstall`、`validate` 基础、`doctor`）、`tests/`（临时隔离 `HOME` 沙箱） | Phase 1 | 覆盖 `--dry-run`、幂等重复安装、真实目录/外部软链冲突拒写、失效链接分类（`stale-managed` / `broken-external`）、只删受管链接、不暴露 `.agents/skills/`；全部 Vitest 集成用例通过，真实全局目录零改动 |
| **Phase 3 · 编写规范、质量门禁与 CI** | 已完成 | `specs/003-skill-quality-gates/`、`docs/skill-authoring.md`、完整 `src/schemas/` 与 `src/validators/`、`evals/` Schema、`fixtures/`（正/反例）、`.github/workflows/`（Tier 1 必过 CI + Tier 2/3 分离入口）、`.github/rulesets/` 模板 | Phase 2 | 正/反例夹具全覆盖（Frontmatter、双端调用策略、引用断链、绝对路径、版本失步、依赖泄漏、敏感信息）；CI 工作流 YAML 合法且只读权限最小化；Tier 1/2/3 执行边界清晰 |
| **Phase 4 · `frontend-init` 设计资产迁入** | 已完成 | `docs/frontend-init/`（迁入并适配 3 份设计文档）、`specs/004-frontend-init-foundation/`、`specs/005-frontend-init-create/`、`specs/006-frontend-init-enhance/` | Phase 1 | 原 `oryxjs` 文件零修改；修正 `.agents/skills/frontend-init/` → `skills/frontend-init/`；移除课程对照节；新仓零失效相对链接、零 OryxJS 宪章硬依赖；完整保留 React/Vue、W01–W08、G01–G10、三种交付结论与五种评估状态 |
| **Phase 5 · `frontend-init` Skill 开发** | 已完成（5A/5B/5C 均落地） | 5A：v0.1.0 标准定版；5B：v0.2.0 `plan.mjs`/`create.mjs`、三套适配器、G02/G06/G10 脚本与 CI Tier 2 矩阵；5C：v0.3.0 只读 `audit.mjs`（含指纹级对比）、受控增量 `enhance.mjs`、`fullstack-checklist.md` | Phase 3、Phase 4 | Tier 1 全通过（5 文件/20 用例，`validate` 0 错误 0 警告）；Tier 2 已实测三套适配器真实创建/安装/G02/构建/类型全通过，SPA G06/G10 全通过；OryxJS 只读审计实测通过（待补：浏览器 E2E 与 Tier 3 模型行为评估） |

## 阶段推进约定

- 每个阶段结束时必须给出**可复现的验收证据**（命令输出或检查报告），区分已实测项与未执行项。
- 涉及远端仓库创建、分支推送、全局 Skills 目录真实链接安装时，均需用户显式确认后执行。
