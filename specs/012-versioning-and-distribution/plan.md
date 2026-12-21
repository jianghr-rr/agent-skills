# Implementation Plan: 版本管理、Changesets 同步与独立分发规范闭环

**Branch**: `feat/012-versioning-and-distribution` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/012-versioning-and-distribution/spec.md`

## Summary

本 Feature（M5 / `012`）闭环每 Skill 独立语义化版本管理与分发规范：
1. 清理 `.changeset/` 中已手工合入 `frontend-init v0.4.0` 的 3 份历史变更单；
2. 实现 `src/lifecycle/version-sync.ts` 与 CLI `version-sync` 子命令（`pnpm skills:version-sync`），以 `skills/<name>/package.json` 的 `version` 为单一权威源同步 `SKILL.md` `metadata.version` 与 `evals/<name>/evals.json` `version`，并串联入 `package.json` 的 `changeset:version`；
3. 补齐隔离单测（`tests/version-sync.test.ts`）与版本升级/回滚/独立分发指南文档。

## Technical Context

**Language/Version**: TypeScript `^7.0.2`, Node.js `>= 22.13` ESM

**Primary Dependencies**: 复用现有 `zod`、`yaml` 与 `src/lib/frontmatter.ts`，零新增依赖

**Storage**: 纯文件系统（`skills/<name>/package.json`、`SKILL.md`、`evals/<name>/evals.json`）

**Testing**: Vitest `^5.1.1`（新增 `tests/version-sync.test.ts`）+ 真实仓库 `version-sync --check`

**Target Platform**: 跨平台 Node.js

**Project Type**: CLI & lifecycle module

**Constraints**: 绝不向外部平台执行实际发布；不改动既有 `skills/frontend-init/CHANGELOG.md` 历史正文

**Scale/Scope**: 删除 3 个遗留 changeset、新增 `src/lifecycle/version-sync.ts`、更新 `src/cli/commands.ts` / `main.ts` / `package.json`、新增 `tests/version-sync.test.ts`、同步更新文档

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）：
- **I–II. 单一源码与依赖解耦**：PASS（不引入新依赖，保持 `skills/<name>/package.json` 极简）
- **III–IV. 规范兼容与无损安全**：PASS（支持 `--dry-run` 与 `--check` 只读预览；不触碰真实全局目录）
- **V–VI. 质量保障与 KISS/DRY**：PASS（串联 Changesets 与严格校验，消除多处手工改版本号漂移）

**Post-Design Re-check**: PASS。

## Project Structure

```text
.changeset/                          # 删除已生效的 frontend-init-create-005 / enhance-006 / polish-007.md
src/
├── lifecycle/
│   └── version-sync.ts              # 新增：syncSkillVersions (package.json -> SKILL.md / evals.json)
└── cli/
    ├── commands.ts                  # 导出 syncSkillVersions 与相关类型
    └── main.ts                      # 新增 version-sync 子命令与 --check / --no-sync-evals
package.json                         # 新增 skills:version-sync，串联 changeset:version
tests/
└── version-sync.test.ts             # 新增：完整隔离同步/检查/预览/幂等/异常单测
docs/
├── Contributing.md                  # 完善版本发布、回滚与独立分发适配指南
├── architecture.md                  # 更新 version-sync 为已实现
└── roadmap.md                       # 标记 M5 (012) 已完成
```

## Complexity Tracking

无宪章违规项，本表留空。
