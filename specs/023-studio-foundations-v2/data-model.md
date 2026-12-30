# Phase 1 Data Model: Skill Studio 核心基础管理模块完善与通俗化体验升级

**Feature**: `023-studio-foundations-v2` · **Date**: 2026-12-30

---

## 1. 标识符与资产清单扩展（`@skill-studio/shared`）

### 1.1 `PresetId`（常用组合唯一主键）

- **格式**: `prs_<26位大写Crockford-Base32-ULID>`（扩展 `ID_PREFIXES = ["lib", "ast", "src", "snap", "lck", "prs"]`）
- **用途**: 在用户技能库 `presets.json` 中唯一标识一个常用技能组合。

### 1.2 `AssetManifestEntry` 向后兼容可选字段扩展（L1 `library-assets.json`）

| 字段 | 类型 | 约束与默认值 | 说明 |
| --- | --- | --- | --- |
| `securityRiskAcknowledgedAt` | `IsoDateTime \| undefined` | 可选；仅 `kind === "external"` 允许存在 | 当外部技能检出 `security` 风险且用户显式勾选风险知情确认入库时记录确认时间戳；存在该字段时卡片、`Doctor` 与开启预检持续呈现红色安全风险警示 |

---

## 2. 三档安全与质量体检模型（`SkillAuditReport`）

- **运行时计算与按需校验**（不向外部只读包目录写入任何污染文件）：

### 2.1 枚举定义

- **`SkillAuditTier`**: `"fatal" | "security" | "compat"`
- **`SkillAuditHighestLevel`**: `"pass" | "compat" | "security" | "fatal"`
- **`NativeTemplateId`**: `"guidance" | "scaffold" | "automation"`

### 2.2 `SkillAuditIssue`

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `ruleId` | `string` | 非空短横线标识 | 确定性规则编码（如 `missing-skill-md`、`escaping-symlink`、`hardcoded-secret`、`dangerous-remote-exec`、`broken-relative-link`、`single-host-syntax`） |
| `tier` | `"fatal" \| "security" \| "compat"` | 必填 | 三档风险分级 |
| `severity` | `"error" \| "warning"` | 必填 | `fatal` 与 `security` 固定为 `"error"`；`compat` 区分规范错误（如断链/脚本外部依赖）与兼容提醒（如单工具变量/超长正文） |
| `file` | `string` | 技能包内相对路径 | 触发该问题的文件（如 `"SKILL.md"`、`"scripts/run.mjs"`） |
| `line` | `number \| undefined` | 正整数（可选） | 命中的起始行号（便于用户定位） |
| `title` | `string` | 通俗中文简短标题 | 例如 `"发现疑似硬编码密钥"`、`"内部说明文档链接已失效"` |
| `message` | `string` | 通俗中文详细原因 | 面向普通开发者可读的问题解释 |
| `remediation` | `string` | 通俗中文修复建议 | 具体可操作的处置建议 |

### 2.3 `SkillAuditReport`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `skillName` | `string` | 检测到的技能名称（若头部损坏则取目录名） |
| `highestLevel` | `"pass" \| "compat" \| "security" \| "fatal"` | 本次体检最高风险等级 |
| `canCollectExternal` | `boolean` | 无需额外风险确认即可作为第三方只读资产入库（`pass` 或 `compat`） |
| `requiresSecurityAcknowledgement` | `boolean` | 是否检出 `security` 且无 `fatal`（外部入库须用户显式勾选风险确认） |
| `canPublishNative` | `boolean` | 自研/修改版零错误可直接保存正式版 |
| `canPublishNativeWithWarnings` | `boolean` | 自研/修改版无 `fatal`/`security`/错误级 `compat`，仅含可确认豁免的建议提醒 |
| `compatLabels` | `string[]` | 提炼后的温和兼容标签（如 `"含 Claude Code 专属变量"`、`"文档篇幅较长"`） |
| `issues` | `SkillAuditIssue[]` | 全部检出明细 |

---

## 3. L1 便携式常用组合清单（`<library-root>/presets.json`）

缺省文件不存在时自动视作 `{ schemaVersion: "1.0", presets: [] }`，向后兼容所有既有资产库。

### 3.1 `PresetItem` & `SkillPreset`

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `presetId` | `PresetId` (`prs_...`) | 必填唯一 | 常用组合唯一 ID |
| `name` | `string` | `1..80` 字符，去首尾空白，同库内名称不重复 | 常用组合中文显示名称（如 `"前端新项目常用包"`） |
| `description` | `string \| undefined` | `<= 240` 字符（可选） | 一句话组合用途说明 |
| `items` | `Array<{ assetId: AssetId; skillName: SkillName }>` | `1..100` 项；同一组合内 `assetId` 唯一且 `skillName` 唯一 | 绑定的技能成员列表（保留 `skillName` 以便成员被移除后仍能给出可读缺失提示） |
| `createdAt` | `IsoDateTime` | 必填 | 创建时间 |
| `updatedAt` | `IsoDateTime` | 必填 | 更新时间 |

### 3.2 `PresetEnablementPlan`（按组合增量开启 / 批量关闭计划）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `action` | `"enable" \| "disable"` | `"enable"` 为增量合并开启（不关闭非组合技能）；`"disable"` 为批量关闭组合内技能 |
| `libraryId` | `LibraryId` | 当前技能库 ID |
| `presetId` | `PresetId` | 目标常用组合 ID |
| `presetName` | `string` | 常用组合名称 |
| `mode` | `"stable" \| "dev"` | 开启模式（全局固定 `"stable"`） |
| `allowSwitchConflict` | `boolean` | 是否允许替换目标位置已有同名受管变体 |
| `missingItems` | `Array<{ assetId: AssetId; skillName: string }>` | 组合中记录但当前技能库已不存在的缺失项 |
| `resolvedAssetIds` | `AssetId[]` | 本次实际纳入计划的有效资产 ID 列表 |
| `canExecute` | `boolean` | 是否存在少なくとも 1 项有效资产且无硬阻断冲突 |
| `items` | `EnablementPlanItem[]` | 按目标物理路径与资产展开并去重后的具体操作项 |
| `warnings` | `string[]` | 通俗中文提示列表（含缺失项提示、共享目录提示、风险包提示） |
| `planDigest` | `Sha256Hex` | 两阶段确认防漂移摘要 |

---

## 4. 原位分级开关、工具探测与结构化技能概览

### 4.1 `EnablementPlan` 扩展字段

- `requiresConfirmation: boolean` — 是否必须弹出确认框（`false` 时支持原位单点直达生效）
- `confirmationReasons: string[]` — 触发确认框的通俗中文原因列表（如 `"该项目下 OpenAI Codex 与 Google Antigravity 共用同一技能文件夹，开启后将同时生效"`、`"将替换当前正在使用的另一同名版本"`、`"该技能带有安全风险标记"`）

### 4.2 `DetectedStudioHostInfo`（扩展 `HostEnablementMatrixResult.hosts`）

- 在原有 `{ id, displayName, isPrimaryHost }` 基础上补充：
  - `detectedOnMachine: boolean`（主工具检测 `ctx.homeDir` 下 `.codex` / `.claude` / `.gemini` 是否存在；`agents` 共享目录恒为 `true`）
  - `statusHint: string | null`（未检测到时为 `"暂未检测到此工具（仍可提前配置）"`）

### 4.3 `AssetStructuredOverview`（随 `asset:getDetail` 返回）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `summary` | `string` | 优先取个人用途说明，其次取 `SKILL.md` Frontmatter `description` |
| `invocationMode` | `"auto" \| "explicit"` | `"auto"`（AI 按需自动调用）或 `"explicit"`（需手动点名调用） |
| `invocationLabel` | `string` | 通俗中文标签 |
| `referenceFiles` | `string[]` | `references/` 下相对文件路径清单 |
| `scriptFiles` | `string[]` | `scripts/` 下相对文件路径清单 |
| `resourceFiles` | `string[]` | `assets/`、`adapters/` 等配套资源文件清单 |
| `totalFileCount` | `number` | 包内文件总数 |
| `audit` | `SkillAuditReport` | 当前生效内容（或草稿）的三档安全与质量体检摘要 |

---

## 5. 去隐私分享包与外部包/锁清单导入模型

### 5.1 `ExportShareZipResult`

- `exported: boolean`
- `outputZipPath: string`
- `skillCount: number`
- `exportedSkills: Array<{ assetId: AssetId; skillName: string; entryCount: number }>`
- `privacyStripped: true`（保证零 L3 个人知识、零本机路径、零凭据）

### 5.2 `ShareImportSourceKind` & `ImportPackagePlan`

- `sourceKind: "zip" | "skills-lock"`
- `sourcePath: string`
- `candidates: Array<{ skillName: string; subPath: string; originLabel: string; treeSha256: string; sameNameExistingAssetIds: AssetId[]; audit: SkillAuditReport }>`
- `canExecute: boolean`（无 `fatal`，且无未确认的 `security`）
- `requiresSecurityAcknowledgement: boolean`
- `warnings: string[]`
- `planDigest: Sha256Hex`

---

## 6. 健康检查扩展分类（`DoctorIssueCategory`）

在原有 6 类只读环境诊断基础上，新增第 7 类内容安全与质量风险巡检（向后兼容保留前 6 类枚举值）：
- `"skill-security-or-integrity-risk"`（技能存在已确认入库的高危安全风险或草稿/快照结构损坏提醒）
