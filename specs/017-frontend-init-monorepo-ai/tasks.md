---

description: "Executable task list for Feature 017: Monorepo 子应用初始化、模块化增量补齐与 2026 现代工程基线"
---

# Tasks: `frontend-init` Monorepo 子应用初始化、模块化增量补齐与 2026 现代工程基线

- [X] T001 [US1] 更新 `skills/frontend-init/scripts/plan.mjs` 与 `skills/frontend-init/scripts/create.mjs`：新增 `--workspace` 与 `--port=<n>` 支持（工作区根探测、同仓端口扫描与无冲突分配、`WORKSPACE_ROOT_NOT_FOUND` / `PORT_CONFLICT` 报错、清理子目录锁文件/`.git`/子包 `packageManager`、写入端口、汇报浮动依赖与工作区根级 `nextSteps`）
- [X] T002 [P] [US2] 新建 `skills/frontend-init/assets/shared/modules/` 下 4 个可选中性模块模板（`agents/AGENTS.md`、`ci/frontend-quality.yml`、`hooks/lefthook.yml`、`env/.env.example`、`env/src/shared/env.ts`）
- [X] T003 [US2] 更新 `skills/frontend-init/scripts/enhance.mjs`：新增 `--modules=core,agents,ci,hooks,env`（默认 `core` 保持兼容，非法模块报 `INVALID_MODULE`，多应用 `ci` 严守单应用隔离写入 `engineering/ci-workflow.yml`，保持冲突拒写与幂等重跑）
- [X] T004 [P] [US3] 新建 `skills/frontend-init/references/modern-patterns-v1.md`，并更新 `skills/frontend-init/SKILL.md`、`skills/frontend-init/package.json`、`skills/frontend-init/CHANGELOG.md`、`evals/frontend-init/evals.json`、`evals/frontend-init/reports/0.7.0-readiness.md`、`docs/roadmap.md` 与 `docs/frontend-init/v0.5-optimization-design.md` 至 `0.7.0`
- [X] T005 [US1] [US2] [US3] 扩展 `tests/frontend-init.test.ts`、`tests/frontend-init-enhance.test.ts` 与 `tests/frontend-init-compat.test.ts`：覆盖 `--workspace` 端口避让/冲突/清理、`--modules` 全量模块补齐/隔离/幂等与 `0.7.0` 兼容断言
- [X] T006 执行全量验证门禁并收口 `017` 规格与任务状态
