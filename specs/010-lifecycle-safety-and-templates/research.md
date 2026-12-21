# Research & Design Decisions: Feature 010（生命周期事务安全与模板升级）

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Decision 1: 两阶段原子预检默认开启 + `--partial` 显式逃生舱

- **Decision**: `installSkills` 默认 `allowPartial = false`：先完成全部 `(skill, resolvedTarget)` 只读巡检，若任意项非 `missing`/`linked-managed`（即存在冲突或失效链接），整组中止零写入，冲突项标 `conflict`，其余本可新建项标 `aborted`；显式传入 `--partial` / `allowPartial: true` 时允许部分安装非冲突项。
- **Rationale**: 防止用户执行 `skills:install my-skill --all-targets` 时因某一端冲突而悄悄把另外两端装成半残状态。
- **Alternatives considered**: 始终部分安装（被拒绝：破坏多宿主一致性，审计项 AUD-05 核心问题）。

## Decision 2: 写入阶段可测试的最小回滚机制

- **Decision**: 在 `InstallSkillsOptions` 提供可选内部测试注入点 `platform?: NodeJS.Platform` 与 `createSymlink?: (target, path, type) => void`（默认使用 `process.platform` 与 `fs.symlinkSync`）；写入循环用 `createdLinks: string[]` 记录本批次新建路径，catch 到异常后逆序 `fs.unlinkSync()` 清理并抛出含回滚明细的错误。
- **Rationale**: 无需引入复杂 mock 库即可在 Vitest 中 100% 确定性验证中途 I/O 异常回滚与 Windows `junction` 分支。

## Decision 3: 4 类 Skill 模板零 `.gitkeep` 设计

- **Decision**:
  - `guidance`（默认）：`SKILL.md` + `package.json` + `agents/openai.yaml` + `references/guide.md` + `evals/<name>/evals.json`
  - `audit`：`SKILL.md`（含只读边界红线）+ `package.json` + `agents/openai.yaml` + `references/checklist.md` + `evals/<name>/evals.json`（含只读断言）
  - `scaffold`：`SKILL.md` + `package.json` + `agents/openai.yaml` + `references/baseline.md` + `scripts/plan.mjs`（最小自包含 Node `>= 22.13` ESM 骨架）+ `evals/<name>/evals.json`
  - `automation`：`SKILL.md`（含预检/dry-run/回滚红线）+ `package.json` + `agents/openai.yaml` + `references/runbook.md` + `scripts/run.mjs`（最小自包含 ESM 骨架）+ `evals/<name>/evals.json`
- **Rationale**: 每个创建出来的目录都包含有真实价值的起始文件且被 `SKILL.md` 正确链接，零空 `.gitkeep` 污染，创建即 0 错误 0 警告通过 `skills:validate`。
