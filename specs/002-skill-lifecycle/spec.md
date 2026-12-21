# Feature Specification: Skill 生命周期管理工具

**Feature Branch**: `feat/skill-lifecycle`（规格 `002`）  
**Created**: 2026-12-19  
**Status**: Approved · Phase 2 实施  
**Input**: [总体架构](../../docs/architecture.md) · [ADR-0001](../../docs/adr/0001-flat-skills-layout.md) · [ADR-0002](../../docs/adr/0002-per-skill-versioning-and-runtime-decoupling.md) · [ADR-0003](../../docs/adr/0003-safe-symlink-lifecycle-and-targets.md)

## User Scenarios & Testing

### User Story 1 - 按规范创建新 Skill 骨架 (Priority: P1)

维护者通过 `pnpm skills:create <name>` 一键生成符合 `agentskills.io`、`codex` 与 `claude` 双端约定以及评估目录分离原则的新 Skill 骨架。

- **Acceptance Scenarios**:
  1. 给定合法名称，生成 `skills/<name>/{SKILL.md,package.json,references/,scripts/,assets/}` 与 `evals/<name>/evals.json`。
  2. 指定 `--user-invoked` 时，同步生成 `disable-model-invocation: true` 与 `agents/openai.yaml`（`policy.allow_implicit_invocation: false`）。
  3. 目标已存在时拒绝覆盖并退出非零；`--dry-run` 不写入任何文件。

### User Story 2 - 安全、幂等地安装与卸载软链接 (Priority: P1)

维护者通过 `pnpm skills:install` 与 `pnpm skills:uninstall` 管理全局软链接，确保绝不覆盖或误删用户已有文件。

- **Acceptance Scenarios**:
  1. 默认目标为 `codex,claude`（`~/.codex/skills/`、`~/.claude/skills/`）；支持 `--target agents` 可选管理 `~/.agents/skills/`。
  2. 支持指定单个/多个 Skill 名称或 `--all`；支持 `--dry-run`。
  3. 重复安装已指向本仓 `skills/<name>` 的目标时幂等跳过（`already-linked`）。
  4. 目标为真实文件/目录或指向仓外的软链接时，拒绝覆盖并返回非零退出码。
  5. 卸载仅移除确认指向本仓 `skills/<name>` 的软链接（含失效但明确指向本仓 `skills/<name>` 的 `stale-managed` 链接），禁止删除真实目录或仓外链接。
  6. 禁止将 `.agents/skills/` 中的仓库工具型 Skill 纳入安装或卸载目标。

### User Story 3 - 查看列表、基础校验与环境巡检 (Priority: P2)

维护者通过 `list`、`validate`、`doctor` 掌握所有 Skill 状态及全局目录健康情况。

- **Acceptance Scenarios**:
  1. `list` 展示每个 Skill 的名称、版本、调用模式及各目标目录安装状态（支持 `--json`）。
  2. `validate` 检查 Frontmatter 结构、`name` 与目录一致性、`package.json` 版本同步、仓级 `devDependencies` 禁漏、`disable-model-invocation` 与 `agents/openai.yaml` 同步、基础相对引用存在性。
  3. `doctor` 默认只读，报告 `linked-managed`、`stale-managed`、`broken-external`、外部软链接、真实目录及跨目标重复/形态不一致项（支持 `--json`）。

## Functional Requirements

- **FR-001**: 提供 `create`、`list`、`install`、`uninstall`、`validate`、`doctor` 六个子命令。
- **FR-002**: 所有权判定必须直接基于 `lstat`、`readlink` 与 `realpath`（含 macOS `/var` → `/private/var` 归一化），不依赖外部注册表文件。
- **FR-003**: 全部核心函数支持注入 `repoRoot` 与 `homeDir`，确保测试可在临时隔离目录运行，绝不触碰开发者真实全局目录。
- **FR-004**: Skill 名称必须满足 `^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$` 且不含连续连字符或路径分隔符。
- **FR-005**: CLI 退出码明确：成功或仅含只读告警时 `0`，发生冲突、参数错误或校验失败时 `1`。

## Success Criteria

- **SC-001**: 在隔离临时 `HOME` 与临时 `repoRoot` 中覆盖全部六条命令与边界场景（非法名称、重跑幂等、冲突拒写、失效链接分类、跨目标重复检测、`--dry-run` 零写入）。
- **SC-002**: 真实 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/` 在测试与开发全程零改动。
- **SC-003**: `pnpm verify`（`biome check` → `tsc --noEmit` → `vitest run`）全部通过。
