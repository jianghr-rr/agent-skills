---

description: "Executable task list for Feature 012: 版本管理、Changesets 同步与独立分发规范闭环"
---

# Tasks: 版本管理、Changesets 同步与独立分发规范闭环

**Input**: Design documents from `/specs/012-versioning-and-distribution/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `contracts/version-sync-contract.md`, `quickstart.md`

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: User Story 1 - 清理已生效历史 Changesets (Priority: P1)

- [X] T001 [US1] 删除 `.changeset/frontend-init-create-005.md`、`.changeset/frontend-init-enhance-006.md`、`.changeset/frontend-init-polish-007.md`（均已手工合入 `skills/frontend-init/CHANGELOG.md` v0.2.0–v0.4.0）

---

## Phase 2: User Story 2 - 自动化版本同步闭环 (Priority: P1) 🎯 MVP

- [X] T002 [US2] 创建 `src/lifecycle/version-sync.ts`：实现 `syncSkillVersions`（以 `skills/<name>/package.json` 为单一权威版本源，同步 `SKILL.md metadata.version` 及存在的 `evals/<name>/evals.json version`，支持 `names`、`dryRun`、`check`、`syncEvals`）
- [X] T003 [US2] 更新 `src/cli/commands.ts` 与 `src/cli/main.ts`：导出 `syncSkillVersions`，注册 `version-sync [names...]` 命令与 `--check`、`--no-sync-evals`、`--dry-run`、`--json` 选项，更新帮助文案
- [X] T004 [US2] 更新 `package.json`：新增 `"skills:version-sync"` 并将 `"changeset:version"` 更新为 `"changeset version && pnpm skills:version-sync"`

---

## Phase 3: User Story 3 - 发版、回滚与独立分发规范文档 (Priority: P2)

- [X] T005 [P] [US3] 更新 `docs/Contributing.md`：完善 Changesets 发版闭环（含 `skills:version-sync`）、版本回滚步骤与独立分发适配指南（软链 / `skills.sh` / 离线目录）
- [X] T006 [P] [US3] 更新 `docs/architecture.md`、`docs/roadmap.md` 与 `README.md`：同步 `skills:version-sync` 命令并将 M5（`012`）标为已完成

---

## Phase 4: Tests & Full Verification

- [X] T007 [US2] 新建 `tests/version-sync.test.ts`：在临时隔离仓测试失步检测（`--check`）、预览（`--dry-run`）、正式同步（含 `SKILL.md` 与 `evals.json`）、`--no-sync-evals`、幂等重跑、缺失 `metadata` 补齐、非法 `package.json` 拦截、同步后通过 `validate --strict`，并验证真实仓库 `.changeset/` 洁净且 `version-sync --check` 通过
- [X] T008 运行 `specs/012-versioning-and-distribution/quickstart.md` 全量验证（Biome、`tsc --noEmit`、Vitest 全量、`tsc -p tsconfig.build.json`、`version-sync --check`、`validate --strict`、`check-repo-integrity.mjs`、`./specifyw integration status`）
