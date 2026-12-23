---

description: "Executable task list for Feature 016: G02 现代架构边界与 G06 逐路由产物棘轮升级"
---

# Tasks: `frontend-init` G02 现代架构边界与 G06 逐路由产物棘轮升级

- [X] T001 [P] 更新 `skills/frontend-init/assets/shared/engineering/policy.json`：向后兼容新增 `budgets.maxChunkGzipBytes`、`budgets.ratchetSlackBytes`、`boundaries.entryMode` 与 `boundaries.serverEntryPatterns`
- [X] T002 [US1] 升级 `skills/frontend-init/assets/shared/scripts/check-boundaries.mjs`：合并解析 `package.json#imports`（`#/*`）与 `tsconfig.json#paths`，支持 `entryMode: "barrel" | "direct"`、无 `src/` 根目录布局、`layerAliases` 与 `serverEntryPatterns`（`app/api/`）
- [X] T003 [US2] 升级 `skills/frontend-init/assets/shared/scripts/check-dist.mjs`：新增 `--route-manifest=<path>` 逐叶子路由 `preloads` 并集统计与预算校验，以及 `--write-baseline`、`--ratchet`、`--baseline=<path>` 防劣化棘轮
- [X] T004 [US1] [US2] 扩展 `tests/frontend-init.test.ts`：覆盖 `#/*` 别名、`entryMode: "direct"`、Next.js 根目录布局 + `app/api/` 服务端边界、多路由逐叶子首屏统计与 `--write-baseline` / `--ratchet` 正反例
- [X] T005 [P] [US3] 更新 `skills/frontend-init/SKILL.md`、`skills/frontend-init/references/gates-v1.md`、`skills/frontend-init/package.json`、`skills/frontend-init/CHANGELOG.md`、`evals/frontend-init/evals.json`、`evals/frontend-init/reports/0.6.0-readiness.md` 与 `tests/frontend-init-compat.test.ts` 至 `0.6.0`
- [X] T006 执行全量验证门禁（Biome、`tsc`、Vitest 全量、Build、`validate --strict`、`version-sync --check`、`check-repo-integrity.mjs`、`./specifyw integration status`）
