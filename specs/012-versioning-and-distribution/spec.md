# Feature Specification: 版本管理、Changesets 同步与独立分发规范闭环

**Feature Branch**: `feat/012-versioning-and-distribution`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: User description: "M5（Feature 012）：清理 .changeset/ 中已手工发版至 v0.4.0 的 3 份历史遗留 frontend-init changeset；实现 src/lifecycle/version-sync.ts 与 pnpm skills:version-sync（以 skills/<name>/package.json 为单一版本源自动同步 SKILL.md metadata.version 与 evals/<name>/evals.json version，支持 --dry-run、--check、--no-sync-evals），串联入 pnpm changeset:version；在隔离仓验证完整升版同步闭环；完善 docs/Contributing.md 版本发版、回滚与独立分发适配指南（本阶段不向外部平台发布）。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 清理已生效历史 Changesets 并防止重复发版冲突 (Priority: P1)

维护者在运行 `pnpm changeset:version` 发版时，仓库 `.changeset/` 中不再残留已手工写入 `skills/frontend-init/CHANGELOG.md`（v0.2.0 / v0.3.0 / v0.4.0）的历史变更单，避免误将 `frontend-init` 跳升至 `0.5.0` 或产生重复变更记录。

**Why this priority**: 审计发现 `AUD-06` 属于 P1 阻塞问题，当前只要运行 `pnpm changeset:version` 就会直接污染 `frontend-init` 版本号与 `CHANGELOG.md`。

**Independent Test**: 核查 `.changeset/` 下不再存在 3 份已生效的历史 `frontend-init` 变更单，且 `skills/frontend-init/package.json`、`SKILL.md`、`evals.json` 三处版本保持 `0.4.0` 一致。

**Acceptance Scenarios**:

1. **Given** `.changeset/` 曾遗留 `frontend-init-create-005.md`、`006.md`、`007.md`，**When** 清理完成，**Then** `.changeset/` 仅保留配置与说明文件（待新变更通过 `pnpm changeset` 生成），`frontend-init` 当前版本 `0.4.0` 与 `CHANGELOG.md` 保持完整无损。

---

### User Story 2 - 自动化版本同步闭环（`package.json` → `SKILL.md` / `evals.json`）(Priority: P1)

开发者通过 Changesets 升级单个或多个 Skill 版本后，无需手工逐文件同步版本号：`pnpm skills:version-sync` 以 `skills/<name>/package.json` 的 `version` 为单一版本权威源，自动同步 `skills/<name>/SKILL.md` 的 `metadata.version` 及 `evals/<name>/evals.json` 的 `version`，且已串联到 `pnpm changeset:version`，同步完成后立即可通过 `pnpm skills:validate -- --strict`。

**Why this priority**: 消除多处版本源手工同步导致的人为遗漏与 `validate --strict` 告警。

**Independent Test**: 在临时隔离仓库中修改 `skills/<name>/package.json` 版本号，验证 `version-sync --check` 检出失步、`--dry-run` 仅预览不写盘、正式执行同步 `SKILL.md` 与 `evals.json`、二次执行幂等无改写，且同步后立即通过 `validate --strict`。

**Acceptance Scenarios**:

1. **Given** 某 Skill 的 `package.json` 版本升至 `0.5.0` 而 `SKILL.md` 与 `evals.json` 仍为 `0.4.0`，**When** 运行 `version-sync --check`，**Then** 报告失步且退出码非零，零写入。
2. **Given** 同一失步状态，**When** 运行 `version-sync --dry-run`，**Then** 列出计划更新的文件且零写入；正式运行 `version-sync` 后，`SKILL.md` `metadata.version` 与 `evals.json` `version` 均更新为 `0.5.0`（保留其他全部字段与正文），随后 `validate --strict` 返回 0 错误 0 警告。
3. **Given** 传入 `--no-sync-evals`，**When** 运行 `version-sync`，**Then** 仅同步 `SKILL.md` `metadata.version`，不修改 `evals/<name>/evals.json`。
4. **Given** 版本已完全同步，**When** 再次运行 `version-sync`，**Then** 幂等跳过（状态 `up-to-date`），零文件写回。

---

### User Story 3 - 明确的版本发布、回滚与可移植独立分发操作指南 (Priority: P2)

开发者与使用者在长期文档中能找到清晰、可复现的独立版本管理流程、版本回滚步骤，以及本地软链接、`skills.sh`（`npx skills add`）与离线目录分发方式的适配说明（本阶段仅固化规范与适配检查，不直接发布到外部平台）。

**Why this priority**: 为未来持续演进多个独立通用 Skill 建立统一发版与分发契约。

**Independent Test**: 核查 `docs/Contributing.md`、`docs/architecture.md`、`docs/roadmap.md` 与 `README.md` 均准确记录 `pnpm skills:version-sync`、Changesets 串联流程、回滚与独立分发说明，且全仓 `check:repo` 零断链。

**Acceptance Scenarios**:

1. **Given** 开发者准备为某 Skill 发版或回滚，**When** 查阅 `docs/Contributing.md`，**Then** 文档给出标准 `pnpm changeset` → `pnpm changeset:version`（自动触发 `skills:version-sync`）→ `pnpm verify` 流程与可复现回滚步骤，并说明各分发渠道适配约束。

---

### Edge Cases

- 当某 Skill 尚无 `evals/<name>/evals.json` 文件时，`version-sync` 应仅同步 `SKILL.md` 并正常完成（不报错也不伪造空 `evals.json`）。
- 当某 Skill 的 `SKILL.md` 原本缺少 `metadata` 对象时，`version-sync` 应自动补齐 `metadata: { version }` 且保留其他 Frontmatter 字段与正文原文。
- 当 `package.json` 缺失或 `version` 非合法语义化版本时，`version-sync` 必须清晰报错退出，不写入半残文件。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 必须删除 `.changeset/` 中已手工发版至 `frontend-init v0.4.0` 的 3 份遗留变更单（`frontend-init-create-005.md`、`frontend-init-enhance-006.md`、`frontend-init-polish-007.md`），且不得改动 `skills/frontend-init/CHANGELOG.md` 既有内容。
- **FR-002**: 必须新增 `src/lifecycle/version-sync.ts` 并通过 `src/cli/commands.ts` 导出 `syncSkillVersions`，以 `skills/<name>/package.json` 的合法 semver `version` 为单一事实来源：
  - 将 `skills/<name>/SKILL.md` Frontmatter `metadata.version` 同步为一致版本；
  - 默认（`syncEvals: true`）同时将存在的 `evals/<name>/evals.json` 的 `version` 同步为一致版本，支持 `syncEvals: false`（`--no-sync-evals`）跳过；
  - 支持指定 `names?: string[]`、预览 `dryRun?: boolean`（`--dry-run`）与只读检查 `check?: boolean`（`--check`，存在漂移时返回 `inSync: false` 且零写入）。
- **FR-003**: `src/cli/main.ts` 必须注册 `version-sync [names...]` 子命令（支持 `--dry-run`、`--check`、`--no-sync-evals`、`--json`），在 `--check` 模式下若存在版本失步返回退出码 `1`。
- **FR-004**: `package.json` 必须新增 `"skills:version-sync": "pnpm build && node dist/cli/main.js version-sync"`，并将 `"changeset:version"` 更新为 `"changeset version && pnpm skills:version-sync"`。
- **FR-005**: 必须更新 `docs/Contributing.md`（完善版本管理、回滚与软链/`skills.sh`/离线独立分发指南）、`docs/architecture.md`、`docs/roadmap.md` 与 `README.md`；本阶段严禁向外部平台执行实际发布。

### Key Entities

- **VersionSyncAction**：描述单个 Skill 的版本同步结果（`skill`、`version`、`status`: `"up-to-date" | "updated" | "would-update" | "out-of-sync"`、`skillMdChanged`、`evalsChanged`）。
- **VersionSyncResult**：汇总 `dryRun`、`check`、`syncEvals`、`inSync` 与 `actions[]`。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `.changeset/` 下遗留的 3 份 `frontend-init-*.md` 已全部清理，真实仓库运行 `node dist/cli/main.js version-sync --check` 返回退出码 `0`。
- **SC-002**: 隔离临时仓单测 100% 覆盖：失步检测（`--check`）、预览（`--dry-run`）、正式同步（含 `SKILL.md` 与 `evals.json`）、`--no-sync-evals`、幂等重跑、缺失 `metadata` 补齐、非法 `package.json` 拦截，以及同步后通过 `validate --strict`。
- **SC-003**: 全仓 Biome、`tsc --noEmit`、Vitest 全量、`tsc -p tsconfig.build.json`、`validate --strict`、`check:repo` 与 `./specifyw integration status` 全部退出码 `0`。

## Assumptions

- `007-docker-log-stack` 已隔离在 `codex/007-docker-log-stack` 分支，其 `.changeset/docker-log-stack.md` 不在当前分支中，不会受到影响。
- 本 Feature 仅实现版本同步与分发适配规范，不向 npm、`skills.sh` 或 GitHub Releases 执行外部发布。
