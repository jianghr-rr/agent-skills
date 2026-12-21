---

description: "Executable task list for Feature 008: 仓库治理、Spec Kit 三端规范与文档体系去漂移"
---

# Tasks: 仓库治理、Spec Kit 三端规范与文档体系去漂移

**Input**: Design documents from `/specs/008-repo-governance-and-docs/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`, `.specify/memory/constitution.md` (v1.1.0)

**Organization**: 按 `spec.md` 的 3 个用户故事（US1/US2/US3）分阶段组织，每个任务均包含明确文件路径与验收目标。本 Feature 不修改 `src/`、`skills/`、`tests/` 与历史 `docs/adr/0001..0004`。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可与其他任务并行执行（不同文件、无未完成依赖）
- **[Story]**: 对应 `spec.md` 的用户故事（`US1`、`US2`、`US3`）

---

## Phase 1: Setup（前置核对）

**Purpose**: 确认分支环境、宪章版本与目标文档基线就绪

- [X] T001 确认当前分支为 `feat/008-repo-governance-and-docs`、`.specify/memory/constitution.md` 为 `v1.1.0` 且 `CLAUDE.md -> AGENTS.md` 软链完整

---

## Phase 2: Foundational（长期兼容性文档与 ADR 转正）

**Purpose**: 先落盘被其他治理文档共同引用的长期目标文档，防止后续更新产生临时断链

- [X] T002 [P] 新建长期权威三端宿主兼容性文档 `docs/host-compatibility.md`（基于 Phase 0 调研沉淀官方来源、概念澄清、19 项兼容性矩阵、Antigravity 前置实测清单与状态图例）
- [X] T003 [P] 将 `docs/adr/0005-multi-host-adapter-and-antigravity-support.md` 状态由“拟议”更新为“已采纳（2026-12-21）”，并将关联文档链接指向 `../host-compatibility.md`
- [X] T004 [P] 将 `docs/adr/0006-speckit-three-host-coexistence-and-parallel-features.md` 状态由“拟议”更新为“已采纳（2026-12-21）”
- [X] T005 在 `docs/v2-upgrade/02-multi-host-compatibility.md` 顶部补充“已沉淀为长期文档 `../host-compatibility.md`”的归档导航提示（保留原文不删）

**Checkpoint**: 长期兼容性文档与 ADR-0005/0006 就绪，可并行更新各入口与长期治理文档

---

## Phase 3: User Story 1 - 三端 Agent 协作指令单一事实来源 (Priority: P1) 🎯 MVP

**Goal**: 让 Codex、Claude Code、Google Antigravity 在启动会话时读取到准确、精炼、无矛盾的协作规范

**Independent Test**: 核查 `AGENTS.md` 体积 `< 6 KB`、`CLAUDE.md` 软链有效、零过时阶段声明、零失效相对链接

### Implementation for User Story 1

- [X] T006 [US1] 更新仓库根 `AGENTS.md`：移除“当前处于 Phase 0”与“Phase 1 建好 Spec Kit 后”等过时表述；升级为 Codex / Claude Code / Google Antigravity 三端协作单一事实来源；纳入 `~/.gemini/config/skills/` 与 `~/.gemini/config/skills.json` 保护边界、三端 Spec Kit 调用约定、并行 Feature 环境变量与精炼文档导航（体积控制 `< 6 KB`）

**Checkpoint**: US1 独立完成并可验收

---

## Phase 4: User Story 2 - 使用者与贡献者单一事实来源文档体系 (Priority: P1)

**Goal**: 消除 `README.md`、`docs/architecture.md`、`docs/roadmap.md`、`docs/Contributing.md` 的漂移与互相矛盾，明确当前已实现能力与 M2–M6 规划能力边界

**Independent Test**: 逐项核对 4 份文档与代码/配置一致性，确认零矛盾、零未实现伪声明、零断链

### Implementation for User Story 2

- [X] T007 [P] [US2] 更新 `README.md`：移除“规划中的生命周期命令（Phase 2 交付）”；如实呈现当前可用 Skill（`frontend-init` v0.4.0）、当前可用生命周期命令与三端支持现状（明确区分当前支持与 M2 规划项）、完善文档导航（含 `docs/host-compatibility.md`、`docs/Contributing.md`、`docs/skill-authoring.md`、ADR 0001–0006）
- [X] T008 [P] [US2] 更新 `docs/architecture.md`：升级为当前生效 + v2 演进架构文档；修正不存在路径引用（`artifact-check.yml` → `skill-artifact-verify.yml`、移除虚构 `release.yml`/根 `CHANGELOG.md`/`specs/001-repo-foundation`）；如实标注 `--strict`、`--target antigravity`、`--scope project` 归属 M2–M4 规划；补充 ADR-0005/0006 索引与文档单一事实分工表
- [X] T009 [P] [US2] 更新 `docs/roadmap.md`：保留原 Phase 0–5C 作为历史已完成归档；新增独立的 v2 工程化升级里程碑表（M1–M6 / Feature 008–013）与验收标准，明确 M1（008）实施中与 M2–M6 待推进状态
- [X] T010 [P] [US2] 更新 `docs/Contributing.md`：对齐 `pnpm verify` 实际 5 步检查；移除“Phase 2/3 将补充”等未来时表述；补充 Changesets 纪律（严禁手工改版本号留置未消费变更单）与 Spec Kit 三端协作工作流导航

**Checkpoint**: US1 与 US2 全部完成，核心使用者与维护者文档全面去漂移

---

## Phase 5: User Story 3 - Spec Kit 三端共存与多 Feature 并行规范 (Priority: P2)

**Goal**: 固化 `specify-cli==1.2.5` 下 Codex + Claude Code + Antigravity 三端零冲突共存规范与多 Feature 并行隔离用法

**Independent Test**: 核对 `tools/spec-kit/README.md` 并运行 `./specifyw integration status`，确认受管文件 0 修改 0 缺失

### Implementation for User Story 3

- [X] T011 [US3] 更新 `tools/spec-kit/README.md`：说明 `codex` + `claude` 双集成与 Antigravity 原生共享 `.agents/skills/speckit-*` 的原因与三端调用提示；明确禁止 `integration install agy --force`；补充多 Agent/多 Worktree 并行使用 `SPECIFY_FEATURE_DIRECTORY` 与 `SPECIFY_FEATURE_NO_PERSIST=1` 的命令示例；补充 `speckit-checklist` / `speckit-converge` 按需启用说明及 Spec Kit 研发依赖边界

**Checkpoint**: 全部 3 个用户故事独立完成

---

## Phase 6: Polish & Verification（全量验收与范围守卫）

**Purpose**: 执行 `quickstart.md` 全部验收步骤并复核宪章与范围红线

- [X] T012 移除 `.specify/memory/constitution.md` 顶部临时 Sync Impact Report 注释（或核对宪章与文档互链一致）
- [X] T013 执行 `specs/008-repo-governance-and-docs/quickstart.md` 全量检查：验证 `AGENTS.md` 体积与 `CLAUDE.md` 软链、全仓 Markdown 相对链接 0 断链、范围守卫（`src/`/`skills/`/`tests/`/`ADR-0001..0004`/`requirements.txt` 0 改动）、Biome/TS/Vitest/build/validate 全绿、`./specifyw integration status` 报告 `OK`

---

## Dependencies & Execution Order

- **Phase 1 (T001)** → **Phase 2 (T002–T005 并行)** → **Phase 3 (T006) & Phase 4 (T007–T010 并行) & Phase 5 (T011)** → **Phase 6 (T012–T013)**。
- T002（创建 `docs/host-compatibility.md`）是 T003、T006、T007、T008、T010 的前置依赖，确保引用 `docs/host-compatibility.md` 时始终零断链。

## Implementation Strategy

- 先完成 Phase 2（建立 `docs/host-compatibility.md` 并转正 ADR-0005/0006），随后一次性并行更新 US1/US2/US3 的 6 份权威治理文档，最后执行 Phase 6 全量确定性验收与范围守卫。
