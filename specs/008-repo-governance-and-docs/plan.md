# Implementation Plan: 仓库治理、Spec Kit 三端规范与文档体系去漂移

**Branch**: `feat/008-repo-governance-and-docs` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/008-repo-governance-and-docs/spec.md`

## Summary

本 Feature（M1 / `008`）聚焦仓库治理与文档单一事实来源建设：基于已完成的宪章 `v1.1.0` 修订与 Phase 0 调研成果，全面消除 `AGENTS.md`、`README.md`、`docs/architecture.md`、`docs/roadmap.md`、`docs/Contributing.md` 与 `tools/spec-kit/README.md` 的内容漂移，正式沉淀长期文档 `docs/host-compatibility.md`，并将 `ADR-0005`、`ADR-0006` 转为已采纳状态。严格零改动 `src/`、`skills/`、`tests/`、历史 `docs/adr/0001..0004` 与 `specify-cli` 版本。

## Technical Context

**Language/Version**: Markdown（GitHub Flavored Markdown + Mermaid），校验辅助使用仓库既有 Node.js `>= 22.13`、Biome、TypeScript、Vitest 与 Spec Kit (`specify-cli==1.2.5`)

**Primary Dependencies**: 无新增依赖；仅复用现有仓库验证工具与 `./specifyw`

**Storage**: 纯 Git 仓库 Markdown 文件（无运行时数据存储）

**Testing**: 全仓 Markdown 相对链接只读校验脚本 + `biome check .` + `tsc --noEmit` + `vitest run` + `skills:validate` + `./specifyw integration status` + `git diff` 范围守卫

**Target Platform**: 跨平台 Git 仓库，同时面向 OpenAI Codex、Anthropic Claude Code 与 Google Antigravity 宿主阅读与协作

**Project Type**: 工程化仓库文档与治理基线更新（Documentation & Governance）

**Performance Goals**: `AGENTS.md` 保持在 6 KB 以内（远低于 Google Antigravity 24 KB 单文件规则上限）

**Constraints**: 零修改 `src/`、`skills/`、`tests/`、`docs/adr/0001..0004`、`tools/spec-kit/requirements.txt`；保持 `CLAUDE.md -> AGENTS.md` 软链完整；保持 `./specifyw integration status` 受管文件零修改零缺失；零破坏性全局目录操作

**Scale/Scope**: 涉及 9 个核心治理/文档文件（更新 6 个现有文档 + 新建 1 个长期文档 `docs/host-compatibility.md` + 2 份 ADR 状态转正）

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）逐条核验：

| 宪章原则 | 检查结果 | 核验依据 |
| --- | --- | --- |
| **I. 单一权威源码与清晰边界** | PASS | 不修改 `skills/` 与 `.agents/skills/`，在 `AGENTS.md` 与 `docs/architecture.md` 重申三层边界 |
| **II. 可移植、自包含、依赖解耦** | PASS | 不引入任何管理仓或 Skill 运行时依赖 |
| **III. 规范兼容与三端一致** | PASS | 将三端兼容矩阵正式沉淀为 `docs/host-compatibility.md`，明确区分 Antigravity 与 Gemini CLI，正文示例三端中立 |
| **IV. 无损生命周期与安全底线** | PASS | `AGENTS.md` 与文档明确纳入 `~/.gemini/config/skills/` 与 `~/.gemini/config/skills.json` 保护边界；全过程只读诊断，零触碰用户真实 `HOME` |
| **V. 三层质量保障严禁混淆** | PASS | 文档中严格区分“官方支持 / 实际验证通过 / 尚未确认”以及 Tier 1/2/3 与跨宿主 L1–L4 实测状态 |
| **VI. KISS、DRY、YAGNI 与规格一致性** | PASS | 明确单一事实来源矩阵，消除跨文档重复维护；中文文档；不超范围改动代码 |

**Post-Design Re-check**: PASS（零违规项，无需复杂度豁免）。

## Project Structure

### Documentation (this feature)

```text
specs/008-repo-governance-and-docs/
├── checklists/
│   └── requirements.md  # 需求质量检查清单（16/16 已通过）
├── spec.md              # Feature 008 需求规格
├── plan.md              # 本技术实施计划
├── research.md          # Phase 0 文档单一事实与链接收敛决策
├── quickstart.md        # 端到端验证步骤
└── tasks.md             # 由 speckit-tasks 生成的可执行任务清单
```

### Target Files Touched in Repository

```text
AGENTS.md                                                   # 更新：三端协作单一事实来源（保持 CLAUDE.md 软链）
README.md                                                   # 更新：使用者入口，移除过时 Phase 2 声明
docs/
├── architecture.md                                         # 更新：当前生效架构 + v2 目标架构与文档分工
├── host-compatibility.md                                   # 新增：长期维护的三端宿主兼容性权威文档
├── roadmap.md                                              # 更新：保留 Phase 0-5C 归档 + 新增 v2 M1-M6 里程碑
├── Contributing.md                                         # 更新：精确 verify 门禁、Changesets 纪律与 Spec Kit 三端流程
└── adr/
    ├── 0005-multi-host-adapter-and-antigravity-support.md  # 更新状态：拟议 -> 已采纳，修正指向长期文档的链接
    └── 0006-speckit-three-host-coexistence-and-parallel-features.md # 更新状态：拟议 -> 已采纳
tools/spec-kit/README.md                                    # 更新：三端共存规则与多 Feature 并行隔离变量
```

**Structure Decision**: 本 Feature 为纯治理与文档演进，跳过 `data-model.md` 与 `contracts/`（无运行时数据模型或外部接口变更）；`docs/v2-upgrade/` 完整保留作为 Phase 0 审计与升级参考档案，长期演进内容沉淀至 `docs/host-compatibility.md` 与既有权威文档，消除重复维护。

## Complexity Tracking

无宪章违规项，本表留空。
