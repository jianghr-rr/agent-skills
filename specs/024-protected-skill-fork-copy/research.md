# Phase 0 Research: 受保护工具技能另存为二改副本（024-protected-skill-fork-copy）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

## 1. 现有引擎与受保护目标判定机制调研

### Decision
复用现有 `importExternalCopy` 服务与 `external:importCopy` IPC 通道 / `skill-studio external import --name <new-name>` CLI 入口，通过精细区分“受保护项目工具技能（`speckit-*`）”与“系统受保护路径（`.system` / 系统根目录）”，在**显式提供合法非 `speckit-*` 目标名称**时放行只读派生二改副本；同时 100% 保持原目录只读、禁止 `Adopt`、禁止 `removeExternalInstallation`。

### Rationale
- `packages/engine/src/external/import-adopt-service.ts` 中的 `importExternalCopy` 已具备以下现成能力：
  1. `skillName?: string` 可选目标名参数（经 `SkillNameSchema` 严格校验）；
  2. `auditSkillDirectory` 三档安全与质量体检及 `acknowledgeSecurityRisks` 风险确认闭环；
  3. 当 `skillName !== info.detectedSkillName` 时，自动落盘为 `kind: "adapted"`（可编辑草稿）并调用 `rewriteSkillFrontmatterNameIfNeeded(sourceDir, skillName)` 重写副本 `SKILL.md` 的 `name` 字段；
  4. `copyDirectorySafeSync` 原生跳过 `.git`、`node_modules` 等目录且拒绝越界软链接，且完全不触碰原目录。
- `packages/shared/src/schemas/ipc-and-cli.ts` 中的 `IpcExternalImportCopyRequestSchema` 与 `packages/cli/src/commands/external.ts` 中的 `external import --name` 均已声明 `skillName` / `--name`，无需新增冗余 IPC 通道或重复命令。

### Alternatives Considered
- **新增独立 IPC 通道 `external:forkProtectedCopy`**：被拒绝。会与 `external:importCopy` 在安全体检、风险二次确认、写锁与落盘逻辑上产生重复代码，违背 DRY 与单一核心引擎原则。
- **放宽所有 `blocked-protected`（含 `.system` / OS 系统目录）**：被拒绝。系统级目录仍应保持绝对禁止导入，仅对 `speckit-*` 类受保护项目工具技能开放强制改名派生。

## 2. 预检审计 `expectedSkillName` 边界调研

### Decision
在 `importExternalCopy` 对原目录执行 `auditSkillDirectory(info.resolvedRealPath, ...)` 时，将 `expectedSkillName` 设为 `info.detectedSkillName`（原目录名），而非改名后的目标 `skillName`；副本复制并完成 `rewriteSkillFrontmatterNameIfNeeded(sourceDir, skillName)` 后，副本 `SKILL.md` 的 `name` 与目标 `skillName` 完全对齐。

### Rationale
原目录是只读的，其 `SKILL.md` 中的 `name` 在复制前仍为 `speckit-<xxx>`；若在复制前用改名后的 `my-spec-plan` 去比对原文件，会导致不必要的名称不一致告警。

### Alternatives Considered
- 在复制前修改原文件再审计：绝对禁止，违背只读红线。

## 3. 安全风险二次确认与目标资产类型决策

### Decision
- 若派生自 `speckit-*` 的副本未触发 `security` 风险：落盘为 `kind: "adapted"`（可自由编辑的“我的修改版”）。
- 若派生自 `speckit-*` 的副本触发 `security` 风险且用户显式勾选风险确认：沿用现有 `importExternalCopy` 安全隔离策略，先以受控只读隔离态入库或保持现有安全门禁一致（不绕过任何安全检查）。
- 无论原 `speckit-*` 是否包含 `speckit-` 前缀，**目标 `skillName` 只要以 `speckit-` 开头（忽略大小写）均硬拦截**（错误码 `PROTECTED_TARGET`），防止通过改名入口绕过全局 `speckit-*` 隔离禁令。

### Rationale
既满足用户对 `speckit-*` 进行二改的诉求，又保证现有测试 `importExternalCopy(ctx, { installPath: speckitDir })`（不传新名称时）继续抛出 `PROTECTED_TARGET`，零破坏既有契约。
