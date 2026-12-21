---

description: "Executable task list for Feature 013: frontend-init 最小兼容迁移、四级跨宿主验收与新 Skill 研发就绪"
---

# Tasks: `frontend-init` 最小兼容迁移、四级跨宿主验收与新 Skill 研发就绪

**Input**: Design documents from `/specs/013-frontend-init-compat-and-readiness/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: User Story 1 - `frontend-init` 最小化兼容迁移 (Priority: P1) 🎯 MVP

- [X] T001 [P] [US1] 更新 `skills/frontend-init/SKILL.md`：补齐 `metadata.kind: scaffold`，在三种操作工作流顶部明确所有 `scripts/*.mjs` 均相对本 Skill 目录执行，泛化第 45 行 `@oryxjs/*` 文本残留
- [X] T002 [P] [US1] 更新 `skills/frontend-init/references/baseline-v1.md`：泛化第 15、45 行的 `@oryxjs/*` 来源仓命名，完整保留 W01–W08 / G01–G10 工程标准
- [X] T003 [P] [US1] 对齐 `skills/frontend-init/package.json` `description` 与 `skills/frontend-init/agents/openai.yaml` `short_description` 为与 `SKILL.md` 一致的描述
- [X] T004 [P] [US1] 删除 `skills/frontend-init/references/.gitkeep`、`skills/frontend-init/scripts/.gitkeep`、`skills/frontend-init/assets/.gitkeep`

---

## Phase 2: User Story 2 - 四级跨宿主验收报告与隔离兼容性测试 (Priority: P1)

- [X] T005 [P] [US2] 新建 `tests/frontend-init-compat.test.ts`：在隔离环境验证 `frontend-init` 的 `list`（`kind: scaffold`）、`validate --strict`、`version-sync --check`、零 `.gitkeep`、三端全局 `--all-targets` 安装/卸载以及项目级 `--scope project --all-targets` 去重安装/卸载
- [X] T006 [P] [US2] 新建 `evals/frontend-init/reports/0.4.0-readiness.md`：如实记录 L1 静态兼容、L2 隔离多宿主回归、L3 生成物验证（Tier 2）与 L4 真实宿主/Tier 3 状态（未实测项明确标注待验证）

---

## Phase 3: User Story 3 - 新 Skill 标准研发手册与 `logging` 启动准备 (Priority: P2)

- [X] T007 [P] [US3] 新建 `docs/new-skill-playbook.md`：交付新通用 Skill 标准 6 步流程、Spec Kit 工作流指引、发布前质量核对清单与可直接复用的 `logging` Skill 启动准备 Prompt（不进入 `logging` 正式开发）
- [X] T008 [P] [US3] 更新 `README.md` 与 `docs/roadmap.md`：新增 `docs/new-skill-playbook.md` 导航链接并标记 v2 里程碑 M1–M6 全部完成

---

## Phase 4: Final Verification（v2 全量总验收）

- [X] T009 运行 `specs/013-frontend-init-compat-and-readiness/quickstart.md` 全量验证（零 `.gitkeep`、Biome、`tsc --noEmit`、Vitest 全量、`tsc -p tsconfig.build.json`、`version-sync --check`、`validate --strict`、`check-repo-integrity.mjs`、`./specifyw integration status`）
