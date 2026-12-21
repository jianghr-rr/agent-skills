# Changesets

本仓库使用 Changesets 管理每个通用 Skill（`skills/*`）的独立语义化版本与变更记录。

- 添加变更记录：`pnpm changeset`
- 应用版本更新：`pnpm version`（Phase 3 会接入 `SKILL.md` `metadata.version` 同步校验）
- 本阶段尚未创建对外 Skill，暂不启用远端发布配置。
