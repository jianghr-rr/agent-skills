# Feature Specification: 仓库治理、Spec Kit 三端规范与文档体系去漂移

**Feature Branch**: `feat/008-repo-governance-and-docs`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: User description: "M1（Feature 008）：消除全仓文档漂移，按单一事实来源矩阵更新 AGENTS.md、README.md、docs/architecture.md、docs/Contributing.md、docs/roadmap.md；转正 docs/host-compatibility.md 与 ADR-0005/0006（不改写 ADR-0001..0004）；更新 tools/spec-kit/README.md 固化三端 Spec Kit 共存规范与多 Feature 并行防冲突变量。不修改 src/ 业务代码、不修改 skills/ 内容、不升级 specify-cli 版本、不触碰 007-docker-log-stack。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - AI Agent 在三端宿主中读取到准确、无矛盾的协作规范 (Priority: P1)

当开发者在 OpenAI Codex、Anthropic Claude Code 或 Google Antigravity 中打开 `agent-skills` 仓库时，Agent 自动加载的协作指令文件准确反映仓库真实演进阶段、三端兼容目标、目录边界、Spec-First 工作流以及安全禁区，不再出现“当前处于 Phase 0”等误导性声明。

**Why this priority**: 协作指令文件在每次 Agent 会话启动时注入上下文，过时信息会直接导致 AI Agent 拒绝正常推进或采用错误路径与双端假设。

**Independent Test**: 通读仓库根协作说明文件并核对其中每一条状态声明、命令、路径及引用链接，确认与当前仓库代码、宪章 `v1.1.0` 和实际目录 100% 一致且零断链。

**Acceptance Scenarios**:

1. **Given** 开发者在 Codex、Claude Code 或 Antigravity 打开本仓库，**When** Agent 读取根协作指令文件，**Then** 指令明确声明仓库同时面向 Codex、Claude Code 与 Google Antigravity、反映当前 M1–M6 演进状态、列出正确的受保护全局目录（含 `~/.gemini/config/skills/` 与 `~/.gemini/config/skills.json`）及三端 Spec Kit 调用约定。
2. **Given** 开发者阅读协作指令中的导航链接，**When** 校验所有相对链接，**Then** 全部目标文档存在且无死链。

---

### User Story 2 - 使用者与贡献者通过单一事实来源文档快速掌握现状、三端兼容与开发流程 (Priority: P1)

当使用者或贡献者查阅仓库入口文档、总体架构、多宿主兼容性矩阵、实施路线与协作规范时，每一份文档各司其职、互不冲突，能够清晰区分“当前已落地能力”“规划中的后续里程碑”“官方支持”与“真实宿主已验证”。

**Why this priority**: 文档与代码脱节会直接阻碍后续 M2–M6 的 Spec Kit 实施，也会误导使用者误用尚未交付的命令参数或误认未验证能力已就绪。

**Independent Test**: 逐一核对入口文档、架构文档、兼容性文档、协作文档、路线图与 ADR，验证零内部矛盾、零失效相对链接、零未实现的伪造命令声明。

**Acceptance Scenarios**:

1. **Given** 使用者打开仓库入口文档，**When** 查看可用 Skill、生命周期命令与文档导航，**Then** 所有已交付命令均标记为当前可用（不再标注“Phase 2 规划中”），安装与调用说明保持三端中立，且导航直达兼容性矩阵与贡献规范。
2. **Given** 架构师或开发者查阅长期架构文档与兼容性文档，**When** 检查三端宿主兼容矩阵与架构决策记录，**Then** 存在正式的长期宿主兼容性文档与已采纳的新增架构决策记录，历史架构决策原文保持未改动，且所有“官方支持 / 实际验证通过 / 需要适配 / 不支持 / 尚未确认”状态区分清晰。
3. **Given** 维护者查看实施路线文档，**When** 核对历史阶段与当前升级计划，**Then** 历史 Phase 0–5C 作为已完成归档保留，同时清晰列出 v2 演进里程碑 M1–M6 及 Feature 008–013 依赖与当前状态。

---

### User Story 3 - 开发者在三端宿主中无冲突使用 Spec Kit 并安全并行推进多 Feature (Priority: P2)

当开发者交替在 Codex、Claude Code 与 Google Antigravity 中开展 Spec-Driven Development，或多个 Agent / 工作区并行推进不同 Feature 时，能够按照清晰的官方集成与环境变量隔离规范操作，不破坏受管文件校验和，也不会互相覆写当前 Feature 上下文指针。

**Why this priority**: M2–M6 的全部后续 Feature 都必须严格走 Spec Kit 流程，三端共存与并行隔离规范是稳定推进的前提。

**Independent Test**: 查阅 Spec Kit 使用说明与协作规范，并运行只读集成状态诊断命令，确认现有受管文件 0 修改、0 缺失，且三端调用与并行隔离指引完整可执行。

**Acceptance Scenarios**:

1. **Given** 仓库采用项目内隔离的 Spec Kit 环境，**When** 开发者按说明在 Codex、Claude Code 或 Antigravity 中触发工作流，**Then** 文档清晰说明为什么保持双集成共享策略、禁止强制覆盖安装，并给出三端对应的调用方式。
2. **Given** 两个工作会话同时处理不同 Feature，**When** 开发者按文档传入只读目录覆盖变量，**Then** 文档给出可直接复制的环境变量用法，明确保护共享状态文件不被并发写坏。

---

### Edge Cases

- 当某项能力在 M2–M6 中尚未落地（如 `--target antigravity`、`--strict`、`--scope project`、`skills:version-sync`）时，文档如何避免被读者误解为当前已实现？→ 必须在长期架构与入口文档中显式标注“当前已支持”与“规划中（对应 Feature 编号）”。
- 当历史 ADR（0001–0004）与最新三端演进存在背景演变时如何处理？→ 严格保留历史 ADR 原文不改写，通过新增 ADR（0005、0006）以“演进/补充”方式建立追溯关系。
- 当 `CLAUDE.md` 为指向 `AGENTS.md` 的软链接时，更新协作指令不得破坏该软链接关系。
- 当验证链接完整性时，代码块与行内代码中的示例路径不得被误判，但正文所有本地 Markdown 相对链接必须 100% 指向真实文件。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 仓库根协作指令文档（`AGENTS.md`）必须更新为当前三端（Codex、Claude Code、Google Antigravity）协作单一事实来源，移除“当前处于 Phase 0”等过时声明，保持精炼（远低于 24 KB 规则上限），并保留 `CLAUDE.md -> AGENTS.md` 软链接完好。
- **FR-002**: 仓库入口文档（`README.md`）必须更新为面向使用者的准确入口，移除“规划中的生命周期命令（Phase 2 交付）”等过时措辞，如实反映当前已交付的通用 Skill、已可用的生命周期命令、三端支持现状（明确区分已支持与 M2 规划项）与完整文档导航。
- **FR-003**: 总体架构文档（`docs/architecture.md`）必须更新为与当前仓库及 v2 目标架构一致的长期权威文档，修正不存在的文件引用（如 `artifact-check.yml`、`release.yml`、根 `CHANGELOG.md`、`specs/001-repo-foundation/`），明确区分当前实现与 M2–M6 目标演进，并关联新增架构决策。
- **FR-004**: 实施路线文档（`docs/roadmap.md`）必须保留历史 Phase 0–5C 已完成归档，同时新增独立的 v2 工程化升级里程碑（M1–M6 / Feature 008–013）与验收标准，避免阶段编号混淆。
- **FR-005**: 协作规范文档（`docs/Contributing.md`）必须更新日常质量门禁说明（与实际 `pnpm verify` 5 步命令一致）、Changesets 流程约束（严禁手工改版本号留置未消费变更单）以及 Spec Kit 三端研发工作流指引，移除所有已过时的“Phase 2/3 将补充”未来时表述。
- **FR-006**: 必须建立长期维护的多宿主兼容性文档（`docs/host-compatibility.md`），基于 Phase 0 官方调研成果提供完整三端兼容性矩阵、Antigravity 与 Gemini CLI 概念澄清、Antigravity 集成前置实测清单及状态图例。
- **FR-007**: 必须将 `docs/adr/0005-multi-host-adapter-and-antigravity-support.md` 与 `docs/adr/0006-speckit-three-host-coexistence-and-parallel-features.md` 状态由“拟议（Proposed）”正式转为“已采纳（Accepted）”，且严禁修改历史 `docs/adr/0001..0004` 原文。
- **FR-008**: 必须更新 `tools/spec-kit/README.md`，固化三端 Spec Kit 共存策略（保持 `codex` + `claude` 双集成、Antigravity 原生共享 `.agents/skills/`、禁止 `--force` 破坏清单）及多 Feature 并行隔离环境变量（`SPECIFY_FEATURE_DIRECTORY`、`SPECIFY_FEATURE_NO_PERSIST=1`）操作规范。
- **FR-009**: 本次变更必须严格遵守范围边界：严禁修改 `src/` 下管理代码、严禁修改 `skills/` 下产品 Skill、严禁升级 `specify-cli` 版本、严禁改动任何真实用户全局 Skill 目录，且不得影响现有全部自动化检查通过。

### Key Entities

- **单一事实来源文档集（Canonical Governance Docs）**：由 `AGENTS.md`、`README.md`、`.specify/memory/constitution.md`、`docs/architecture.md`、`docs/host-compatibility.md`、`docs/roadmap.md`、`docs/Contributing.md`、`docs/adr/` 与 `tools/spec-kit/README.md` 构成，每份文档承担不重叠的唯一职责。
- **宿主兼容性矩阵（Host Compatibility Matrix）**：记录 Codex、Claude Code、Google Antigravity 在 19 项核心能力上的真实状态（严格区分官方支持、实际验证通过、需要适配、不支持、尚未确认）。
- **架构决策记录（ADR）**：追加式不可变历史记录（0001–0004 历史已采纳；0005–0006 本次正式采纳）。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 覆盖审计发现 `AUD-07` 与 `AUD-08` 中列出的全部 5 处文档漂移点与 Spec Kit 三端共存缺口，复核矛盾项为 `0`。
- **SC-002**: 仓库全部核心治理与设计文档（`README.md`、`AGENTS.md`、`.specify/memory/constitution.md`、`docs/**/*.md`、`tools/spec-kit/README.md`）中的本地 Markdown 相对链接失效率为 `0%`（0 断链）。
- **SC-003**: `AGENTS.md` 文件体积保持在 6 KB 以内（远低于 24 KB 单文件规则上限），且 `CLAUDE.md` 保持指向 `AGENTS.md` 的有效软链接。
- **SC-004**: 现有全部确定性验证（代码格式与 Lint、类型检查、全部单元测试、构建、Skill 静态校验）及 Spec Kit 集成状态检查（`Modified managed files: 0`、`Missing managed files: 0`）100% 通过。
- **SC-005**: 变更差异核查确认 `src/`、`skills/`、`tests/`、`tools/spec-kit/requirements.txt` 与 `docs/adr/0001..0004` 零改动。

## Assumptions

- 宪章 `.specify/memory/constitution.md` 已按用户批准完成 `1.0.0 → 1.1.0` MINOR 修订，作为本 Feature 实施的治理基线。
- 未提交的 `007-docker-log-stack` 已安全隔离保存在独立分支 `codex/007-docker-log-stack`，本 Feature 在基于干净 `main` 切出的 `feat/008-repo-governance-and-docs` 上独立推进。
- `docs/v2-upgrade/` 作为 Phase 0 完整审计与升级设计包保留供 M1–M6 实施参照，同时将长期维护的多宿主兼容性内容正式独立沉淀至 `docs/host-compatibility.md` 并建立清晰引用，避免双份长期漂移。
