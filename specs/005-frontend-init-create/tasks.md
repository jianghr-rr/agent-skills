# Tasks: frontend-init 双框架工程创建与持续门禁（005）

- [x] T001 核实 `create-vite` 与 `@tanstack/cli` 上游版本并编写 `specs/005-frontend-init-create/{plan,tasks}.md`
- [x] T002 创建 `skills/frontend-init/assets/shared/` 中性资源与脱离 Skill 可运行的 G02/G06/G10 脚本
- [x] T003 创建 `adapters/registry.json` 与 `react-vite`、`vue-vite`、`react-start` 适配器契约和叠层模板
- [x] T004 实现自包含 `scripts/plan.mjs` 与 `scripts/create.mjs`（含参数校验、并发锁、独占暂存、清单摘要、幂等重跑与结构化报告）
- [x] T005 升级 `skills/frontend-init` 至 `0.2.0`（同步 `package.json`、`SKILL.md`、`evals/frontend-init/evals.json` 与 Changeset）
- [x] T006 编写 `tests/frontend-init.test.ts`（Tier 1 全覆盖：规划/冲突/锁/双框架隔离/G02/G06/G10 正反例）
- [x] T007 执行 `pnpm verify` 验收全部 Tier 1 门禁（0 错误 0 警告）
- [x] T008 在隔离临时目录执行 Tier 2 实测（`react-vite`、`vue-vite`、`react-start` 真实上游创建、`install`、`G02`、`build`、`tsc`/`vue-tsc` 全通过；SPA `G06` 与 `A->B->A` `G10` 全通过；浏览器 E2E 与 `react-start` `dist/client` 检查待补）
- [x] T009 同步 `docs/roadmap.md`、`README.md` 与规格状态
