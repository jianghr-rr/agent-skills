# Data Model: 受保护工具技能另存为二改副本（024-protected-skill-fork-copy）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

本特性复用 Skill Studio 既有四层存储模型与领域实体，不新增 SQLite 表，也不变更现有清单文件格式。

## 1. 实体与约束关系

### 1.1 Protected External Installation（受保护外部技能条目）
- **来源**：`scanInstallations` + `inspectExternalProvenance` 只读扫描结果（`DiscoveredExternalInstallation`）。
- **关键属性**：
  - `installPath: string`（项目内 `.agents/skills/speckit-*` 或 `.claude/skills/speckit-*` 路径）
  - `detectedSkillName: string`（以 `speckit-` 开头）
  - `adoptableStatus: "blocked-protected"`（始终保持不可原地纳管、不可外部删除）
  - `entryKind: "external-directory" | "external-symlink" | "broken-external-symlink"`
- **派生准入判定规则**：
  - 允许只读派生二改副本的条件（全部满足）：
    1. `entryKind !== "broken-external-symlink"` 且 `resolvedRealPath` 存在；
    2. 属于受保护工具名称前缀（`speckit-*`），且**不**位于 `.system` 或操作系统受保护根目录（`/System`、`/usr` 等）；
    3. 调用方显式提供 `skillName`，通过 `SkillNameSchema`（1–64 位 `[a-z0-9-]`），且 `!skillName.toLowerCase().startsWith("speckit-")`。

### 1.2 Forked Adapted Asset（二改副本资产）
- **存储位置**：
  - L1 用户资产库：`<libraryRoot>/skills/<allocated-dir>/` 及 `library-assets.json`
  - L3 本地个人数据：SQLite `review_records` 与 `operation_logs`
- **关键属性**：
  - `assetId: AssetId`（新生成的独立 `ast_<ulid>`）
  - `skillName: string`（用户指定的非 `speckit-*` 合法名称）
  - `kind: "adapted"`（当未触发高风险隔离时；可自由编辑草稿、发布稳定快照）
  - `authoringMode: "handwritten"`
  - `upstreamOrigin`: 若原目录处于 Git 仓库中则保留只读溯源线索（`repoUrl`、`subPath`、`baseRevisionSha`），否则省略
  - `activeStableSnapshotId: null`（初始为草稿态，等待用户编辑并保存为正式版）

## 2. 状态转换

```text
[项目内受保护 speckit-* (只读)]
   │
   ├─(未指定新名 / 新名以 speckit- 开头 / 属于 .system 路径)──▶ 拒绝 (PROTECTED_TARGET)，原目录 & 资产库 0 变更
   ├─(缺少 SKILL.md / 越界软链)──────────────────────────────▶ 拒绝 (VALIDATION_FAILED)，原目录 & 资产库 0 变更
   ├─(命中 security 风险且未确认)────────────────────────────▶ 暂停 (VALIDATION_FAILED + requiresSecurityAcknowledgement)
   └─(合法非 speckit-* 新名 + 体检通过/已确认)───────────────▶ 复制至 L1 资产库 + 重写副本 SKILL.md name
                                                                ──▶ 新独立资产 (ast_<ulid>, kind="adapted")
                                                                ──▶ 原 speckit-* 100% 保持原样
```
