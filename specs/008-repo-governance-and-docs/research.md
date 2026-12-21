# Research & Design Decisions: Feature 008（仓库治理与文档体系去漂移）

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Decision 1: `docs/host-compatibility.md` 与 `docs/v2-upgrade/02-multi-host-compatibility.md` 的关系

- **Decision**: 新建长期维护的 `docs/host-compatibility.md` 作为三端兼容性矩阵与 Antigravity 集成规范的唯一长期事实来源；保留 `docs/v2-upgrade/02-multi-host-compatibility.md` 作为 Phase 0 调研档案（并在顶部添加指向长期文档的提示），同时让 `AGENTS.md`、`README.md`、`docs/architecture.md`、`constitution.md` 与 `ADR-0005` 统一链接至 `docs/host-compatibility.md`。
- **Rationale**: 满足宪法 `v1.1.0` Governance 章节链接指向 `docs/host-compatibility.md`，同时不删除 Phase 0 完整调研包，避免未来 M2 实测更新时出现多处同步漂移。
- **Alternatives considered**: 直接让所有权威文档指向 `docs/v2-upgrade/02-*.md`（被拒绝：升级目录属阶段性设计包，不宜作为长期文档 URL）。

## Decision 2: 如何诚实呈现当前能力 vs M2–M6 规划能力

- **Decision**: 在 `README.md` 与 `docs/architecture.md` 中严格用两栏/明确标签区分“当前已可用命令与目标（`codex`、`claude`、`agents`）”与“v2 里程碑规划能力（如 M2 `--target antigravity`/`--scope project`、M4 `--strict`、M5 `skills:version-sync`）”。
- **Rationale**: 彻底根除此前 `docs/architecture.md` 将未实现的 `--strict` 与 `release.yml` 写成既成事实的漂移问题。
- **Alternatives considered**: 提前在 `README.md` 把尚未实现的命令写成现成用法（被拒绝：违反诚实报告与文档一致性原则）。

## Decision 3: `AGENTS.md` 体积与上下文预算控制

- **Decision**: 将 `AGENTS.md` 控制在 100 行 / 5 KB 以内，聚焦硬边界、三端 Spec Kit 调用与常用验证命令，详细架构、规范与兼容性矩阵均通过相对链接按需下钻。
- **Rationale**: Google Antigravity 单条规则上限为 24 KB 且共享 20,000 token 规则总预算，精炼的 `AGENTS.md` 可保证在三端始终完整内联不被截断。
- **Alternatives considered**: 将架构图与完整兼容矩阵直接内联进 `AGENTS.md`（被拒绝：浪费常驻上下文且产生与 `docs/` 的重复维护）。
