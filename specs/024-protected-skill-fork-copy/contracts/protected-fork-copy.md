# Interface Contracts: 受保护工具技能另存为二改副本（024-protected-skill-fork-copy）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

## 1. Engine Contract (`@skill-studio/engine`)

### `importExternalCopy(ctx, input)`
路径：`packages/engine/src/external/import-adopt-service.ts`

- **Input**:
  ```ts
  {
    installPath: string;
    skillName?: string;
    acknowledgeSecurityRisks?: boolean;
    nowIso?: string;
  }
  ```
- **Protected Target Validation Rules**:
  1. 若目标位于 `.system` 或操作系统受保护根目录：无论是否提供 `skillName`，一律抛出 `StudioError("PROTECTED_TARGET")`。
  2. 若目标为受保护研发工具（`speckit-*`）：
     - 若未提供 `skillName`（或去空格后为空）或 `skillName` 以 `speckit-` 开头（忽略大小写）：抛出 `StudioError("PROTECTED_TARGET", ...)`，提示必须指定不以 `speckit-` 开头的新技能名。
     - 若提供了合法非 `speckit-*` 的 `skillName`：允许继续执行三档安全体检与独立副本复制，强制落盘为可编辑二改副本（未触发安全隔离时 `kind = "adapted"`）并重写副本 `SKILL.md` 的 `name` 字段。
  3. 任何路径均不得将新资产命名为 `speckit-*`（防御性校验，即使从非受保护目录导入也不允许改名为 `speckit-*`）。

### 不变式（Hard Invariants）
- `planAdopt` / `executeAdopt`：对所有 `blocked-protected` 目标继续抛出 `PROTECTED_TARGET`。
- `removeExternalInstallation`：对所有 `speckit-*` 目标继续抛出 `CONFLICT_BLOCKED`。

## 2. IPC Contract (`@skill-studio/shared` & Desktop Main)

复用现有通道 `external:importCopy`（`IpcExternalImportCopyRequestSchema`）：
```ts
{
  installPath: string;
  skillName?: string; // 1..64 lowercase [a-z0-9-]
  acknowledgeSecurityRisks?: boolean;
}
```
无需新增 IPC 通道；`apps/desktop/src/main/ipc/us5-external-handlers.ts` 已透传 `skillName` 与 `acknowledgeSecurityRisks`。

## 3. CLI Contract (`@skill-studio/cli`)

复用现有命令 `skill-studio external import`：
```bash
skill-studio external import <install-path> [--name <new-skill-name>] [--acknowledge-security-risks] [--dry-run] [--json]
```
- 新增可选参数 `--acknowledge-security-risks`（便于 CLI 与桌面端在安全风险确认上保持完全一致）。
- 对 `speckit-*` 未传 `--name` 或传 `--name speckit-foo`：返回非零退出码（`PROTECTED_TARGET`）并输出清晰中文提示。
- 对 `speckit-*` 传 `--name my-spec-plan`：成功创建独立二改副本，原目录零变更。

## 4. Desktop UI Contract (`ExternalInstallationsPanel`)

路径：`apps/desktop/src/renderer/components/ExternalAdoptModal.tsx`

- 当 `item.adoptableStatus === "blocked-protected"` 且 `item.entryKind !== "broken-external-symlink"` 且 `item.detectedSkillName.startsWith("speckit-")`：
  - **隐藏**「预览并纳管...」「删除快捷连接 / 删除原有文件夹」「复制副本到技能库」；
  - **显示**「另存为二改副本...」按钮；
  - 点击弹出确认弹窗（`role="dialog"`, `aria-label="另存为二改副本"`）：
    - 明确告知「原项目中的 `speckit-*` 保持 100% 只读不动，仅复制为新名字的个人修改版」；
    - 提供新技能英文名输入框（默认建议值为将 `speckit-` 替换为 `custom-`，如 `custom-plan`），实时校验格式与非 `speckit-` 前缀；
    - 提交调用 `external:importCopy`（携带 `skillName`）；若命中安全风险，复用现有居中安全风险确认弹窗并保留已填 `skillName` 重试提交。
