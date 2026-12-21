# Research & Design Decisions: Feature 012

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Decision 1: `package.json` 作为每 Skill 单一版本权威源

- **Decision**: Changesets 原生更新 `skills/<name>/package.json` 与 `skills/<name>/CHANGELOG.md`，因此确定以 `skills/<name>/package.json` 的 `version` 为单一版本源，由 `skills:version-sync` 单向同步到 `SKILL.md` `metadata.version` 与 `evals/<name>/evals.json` `version`。
- **Rationale**: 彻底消除“三处手改版本号容易失步”的根源，且与 `pnpm changeset:version` 天然衔接。

## Decision 2: 默认同步 `evals.json` + 提供 `--no-sync-evals` 与 `--check`

- **Decision**: 默认 `syncEvals = true`，同时支持 `--no-sync-evals` 跳过 `evals.json` 与 `--check` 只读检查模式（存在任意漂移时退出码 `1`，可用于 CI 或发布前复核）。
- **Rationale**: 在 `validate --strict` 门禁下，`evals.json` 版本滞后会触发 warning 阻断，默认同步可保证 `pnpm changeset:version` 后直接通过 `pnpm verify`。
