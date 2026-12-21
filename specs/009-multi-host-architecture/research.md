# Research & Design Decisions: Feature 009（多宿主基础架构与 Antigravity 集成）

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Decision 1: Antigravity 安装方式采用直连软链接（ADR-0005 方案 A）

- **Evidence（2026-12-21 零触碰本机实证）**：
  - 只读检查 `/Users/jianghaoran/.gemini/config/skills/` 发现：`open-code-review -> ../../../.agents/skills/open-code-review` 与 `open-code-review-delegate -> ../../../.agents/skills/open-code-review-delegate` 均为**目录软链接**；
  - 本次真实 Antigravity 会话的系统技能列表直接加载了 `/Users/jianghaoran/.gemini/config/skills/open-code-review/SKILL.md` 与 `open-code-review-delegate/SKILL.md`，且优先级高于 `~/.agents/skills/` 中的物理副本。
- **Decision**: `antigravity` 目标采用与 `codex`、`claude` 完全一致的无状态软链接（`~/.gemini/config/skills/<name> -> <repoRoot>/skills/<name>`）与 `lstat + readlink + realpath` 归属判定；不触碰用户 `~/.gemini/config/skills.json`。
- **Rationale**: 零配置文件写入风险、完全无状态、与既有安全生命周期模型 100% 统一。
- **Alternatives considered**: 写入 `~/.gemini/config/skills.json` `inherits` 片段（保留在 ADR-0005 作为未来若平台变化时的兜底方案，当前 YAGNI 无需实现）。

## Decision 2: `--all-targets` 展开为一等三宿主（`codex`, `claude`, `antigravity`），不含 `agents`

- **Decision**: 定义 `PRIMARY_HOST_TARGETS = ["codex", "claude", "antigravity"]`；`--all-targets` 展开为这 3 个一等宿主；`agents`（`~/.agents/skills/`）继续作为跨工具共享兼容目标，通过 `--target agents` 显式启用。
- **Rationale**: 若 `--all-targets` 同时写入 `~/.gemini/config/skills/` 与 `~/.agents/skills/`，会在本机人为制造 Antigravity 双份重名遮蔽。让 `--all-targets` 精准覆盖三个一等宿主、同时让 `doctor` 默认巡检全部 4 个目标（含 `agents`）最干净安全。
- **Alternatives considered**: `--all-targets` 展开为全部 4 个目标（被拒绝：必然导致 `~/.gemini/config/skills/` 与 `~/.agents/skills/` 冗余重复）。

## Decision 3: 项目级作用域（`--scope project`）同路径去重与管理仓自保

- **Decision**:
  1. `resolveUniqueTargetDirs(targets, ctx)` 对每个目标解析路径后通过 `normalizeRealPath` 归一化并按物理路径去重：保留首个命中的 `target` 为主标识，同时附带 `sharedTargets: HostId[]`（例如项目级 `codex` + `antigravity` 共用 `<project>/.agents/skills`）；
  2. 在 `scope === "project"` 时，若解析后的目标项目目录等于或位于管理仓 `repoRoot` 内部（或解析后的目标技能目录落入 `repoRoot` 内部），立即抛错拒绝，防止将产品 Skill 安装进本仓 `.agents/skills/` 与 `speckit-*` 混放。
- **Rationale**: 彻底杜绝 macOS `/var` vs `/private/var` 差异导致的重复操作、假冲突或误污染本仓开发工具目录。
- **Alternatives considered**: 放任 `install` 对同一路径循环两次，第二次命中 `already-linked`（被拒绝：dry-run 会输出两条互相矛盾的 `would-link` 计划，且 `uninstall` 第二次会报 `not-installed`，语义混乱）。
