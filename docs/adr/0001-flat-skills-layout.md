# ADR-0001：采用扁平 `skills/` 目录组织

- **状态**：已采纳（2026-12-19）
- **关联**：[总体架构](../architecture.md)

## 背景

调研的仓库存在两类主要组织方式：

1. **分桶目录**：如 `mattpocock/skills` 按 `engineering/`、`productivity/`、`misc/`、`in-progress/`、`deprecated/` 分组；`openai/skills` 按 `.system/`、`.curated/` 分组。
2. **扁平目录**：`skills/<skill-name>/SKILL.md`，仅存放对外提供的 Skill。

## 决策

本仓库采用**扁平 `skills/<name>/`** 结构，且 `skills/` 下**仅存放可交付、持续维护的通用 Skill**；类别与生命周期状态记录在 `SKILL.md` 的 `metadata` 或仓库索引文档中。未成熟的实验性草稿不放入 `skills/`（可使用独立分支开发）。

同时严格将本仓库自身的开发工具 Skill 隔离在 `.agents/skills/`（及 Spec Kit 生成的 `.claude/skills/`）中。

## 理由

- 兼容 `vercel-labs/skills`（`skills.sh`）默认扫描规则，无需额外配置即可发现全部产品 Skill。
- 避免 `mattpocock/skills` 在 [ADR-0002](https://github.com/mattpocock/skills/blob/main/.agents/adr/0002-ship-as-a-claude-code-plugin.md) 中遇到的限制：Codex 插件清单 `skills` 字段仅接受单个目录路径且缓存时丢弃软链接，分桶目录无法在不复制两份源码的前提下同时兼容 Claude 与 Codex 插件分发。
- 扁平结构更符合 KISS 与单一权威源码原则。

## 影响与约束

- 所有对外 Skill 必须满足 `skills/<name>/SKILL.md` 且 frontmatter `name` 等于 `<name>`。
- 校验器必须拒绝把 `.agents/skills/` 纳入全局安装目标。
