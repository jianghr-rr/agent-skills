# ADR-0003：安全软链接生命周期与安装目标

- **状态**：已采纳（2026-12-19）
- **关联**：[总体架构](../architecture.md) · 决策 D4

## 背景

调研本机全局 Skills 目录与社区脚本后发现两类真实风险：

1. 本机 `~/.claude/skills/` 与 `~/.codex/skills/` 已存在混合来源（物理目录、指向业务仓的软链接、跨目录互链），且已出现重复副本（如 `skill-recommender`）和形态不一致（如 `chinese-writing-coach`）。
2. `mattpocock/skills` 的 `scripts/link-skills.sh` 在目标为真实目录时会直接执行 `rm -rf`，存在误删用户已有 Skill 的严重风险。

## 决策

1. **默认安装目标**：`pnpm skills:install` 默认目标为 `codex,claude`（对应 `~/.codex/skills/` 与 `~/.claude/skills/`）；通过 `--target agents` 可选支持 `~/.agents/skills/`。
2. **直链所有权判定**：直接从本仓权威源码 `skills/<name>` 软链到各目标目录，不引入容易漂移的外部安装注册表；通过 `lstat`、`readlink` 与 `realpath` 判定目标路径归属：
   - 不存在 → 创建软链接；
   - 软链接解析后指向本仓 `skills/<name>` → 幂等跳过（`already-linked`）；
   - 软链接指向其他位置，或为真实文件/目录 → **拒绝覆盖**，报冲突原因并退出非零；
   - 失效软链接 → `doctor` 区分 `stale-managed`（指向本仓 `skills/` 下已不存在的路径）与 `broken-external`（指向仓外失效路径）。
3. **无损卸载与预览**：全部变更命令支持 `--dry-run`；卸载仅删除确认指向本仓 `skills/<name>` 的软链接，禁止删除真实目录或仓外目标。

## 理由

- 与本机现有 Codex / Claude Code 目录习惯无缝兼容，不强行改写现有 `~/.agents/skills/` 结构。
- 无状态软链接判定天然与文件系统单一事实一致，绝不会出现“注册表说已装、实际没装”或误删用户文件的事故。

## 影响与约束

- 所有安装、卸载、诊断逻辑的自动化测试必须在临时隔离 `HOME` 中执行，不得修改开发者真实全局目录。
- 后续兼容 `skills.sh` 分发体系时，`skills/<name>/` 保持扁平自包含即可无摩擦接入。
