# Phase 1 Interface Contracts: Engine, CLI & Desktop IPC

**Feature**: `023-studio-foundations-v2` · **Date**: 2026-12-30

---

## 1. 向后兼容原则

1. **CLI `--json` 信封与既有命令契约保持 100% 向后兼容**：`CliJsonEnvelopeSchema`（`{ ok, command, dryRun, activeLibraryId, data, warnings, errors }`）及退出码 `CLI_EXIT_CODES` 不做破坏性删除；仅在既有响应对象上新增可选/扩展字段（如 `EnablementPlan.requiresConfirmation`、`AssetDetail.overview`），并在人类可读 `humanText` 中全面切换为通俗自然中文。
2. **IPC 两步确认护栏延续**：所有批量或带外部输入的落盘操作（Preset 批量启停、外部 `.zip` / `skills-lock.json` 导入、带风险确认的外部收藏）均严格走 `plan*`（零副作用 + `planDigest`）→ `execute*`（校验 `planDigest`）协议。

---

## 2. 新增与扩展 Desktop IPC 通道契约（`@skill-studio/shared`）

### 2.1 原有通道兼容扩展

| 通道 | 扩展入参 | 扩展出参 |
| --- | --- | --- |
| `dialog:pickFile` *(新增辅助)* | `{ title?: string; filters?: Array<{ name: string; extensions: string[] }> }` | `{ canceled: boolean; filePath: string \| null }` |
| `dialog:saveFile` *(新增辅助)* | `{ title?: string; defaultPath?: string; filters?: Array<{ name: string; extensions: string[] }> }` | `{ canceled: boolean; filePath: string \| null }` |
| `asset:getDetail` | 不变 | 新增 `overview: AssetStructuredOverview` |
| `asset:createNative` | 新增可选 `templateId?: "guidance" \| "scaffold" \| "automation"` | 不变（按所选中文模板生成初始目录树） |
| `collect:plan` / `collect:execute` | 新增可选 `acknowledgeSecurityRisks?: boolean`（默认 `false`） | `CollectPlanItem` 新增 `audit: SkillAuditReport`；`CollectPlan` 新增 `canExecute: boolean`、`requiresSecurityAcknowledgement: boolean` |
| `external:importCopy` / `external:planAdopt` / `external:executeAdopt` | 新增可选 `acknowledgeSecurityRisks?: boolean`（默认 `false`） | 计划与结果附带 `audit: SkillAuditReport` |
| `snapshot:publish` | 新增可选 `allowCompatWarnings?: boolean`（默认 `false`） | 若存在 `fatal` / `security` / 错误级 `compat` 则抛出 `VALIDATION_FAILED` 并附带通俗中文体检明细 |
| `enablement:plan` | 不变 | 新增 `requiresConfirmation: boolean`、`confirmationReasons: string[]` |
| `host:listMatrix` | 不变 | `hosts[]` 新增 `detectedOnMachine: boolean`、`statusHint: string \| null` |

### 2.2 新增业务通道

| 通道名称 | 请求 Schema 关键字段 | 响应摘要 |
| --- | --- | --- |
| `audit:run` | `{ assetId?: AssetId; externalInstallPath?: string }` | `SkillAuditReport`（纯只读体检） |
| `editor:createEntry` | `{ assetId: AssetId; relativePath: string; entryType: "file" \| "directory"; content?: string }` | `{ created: true; relativePath: string; entryType: "file" \| "directory" }` |
| `editor:renameEntry` | `{ assetId: AssetId; fromRelativePath: string; toRelativePath: string }` | `{ renamed: true; fromRelativePath: string; toRelativePath: string }` |
| `editor:deleteEntry` | `{ assetId: AssetId; relativePath: string }` | `{ deleted: true; relativePath: string }` |
| `preset:list` | `{}` | `SkillPreset[]` |
| `preset:save` | `{ presetId?: PresetId; name: string; description?: string; assetIds: AssetId[] }` | `{ preset: SkillPreset }` |
| `preset:delete` | `{ presetId: PresetId }` | `{ deleted: true; presetId: PresetId }` |
| `preset:planEnablement` | `{ action: "enable" \| "disable"; presetId: PresetId; targets: StudioHostId[]; scope?: StudioHostScope; projectDir?: string; mode?: "stable" \| "dev"; allowSwitchConflict?: boolean }` | `PresetEnablementPlan` |
| `preset:executeEnablement` | 上述字段 + `{ planDigest: Sha256Hex }` | `{ executed: boolean; plan: PresetEnablementPlan; changedInstallPaths: string[] }` |
| `share:exportZip` | `{ outputZipPath: string; assetIds?: AssetId[]; presetId?: PresetId }` | `ExportShareZipResult` |
| `share:planImport` | `{ sourcePath: string; skillNames?: string[]; acknowledgeSecurityRisks?: boolean }` | `ImportPackagePlan`（自动识别 `.zip` 或 `skills-lock.json`） |
| `share:executeImport` | `{ sourcePath: string; skillNames?: string[]; acknowledgeSecurityRisks?: boolean; planDigest: Sha256Hex }` | `{ imported: boolean; plan: ImportPackagePlan; assets: AssetManifestEntry[] }` |
| `assistant:installToLibrary` | `{}` | `{ installed: boolean; updated: boolean; asset: AssetManifestEntry }`（一键将内置“技能管家”同步至当前技能库） |

---

## 3. 新增与扩展 CLI 命令契约（`@skill-studio/cli`）

所有命令均支持全局 `--library <dir>`、`--json`、`--dry-run`：

1. **安全与质量体检**：
   - `skill-studio audit [<asset-id>] [--dir <path>]`
   - 输出指定技能或当前技能库全部技能的三档体检结果；若存在 `fatal` 或未确认的 `security` 问题且传入 `--strict` 时返回 `VALIDATION_FAILED` 退出码。
2. **模板创建与外部风险确认**：
   - `skill-studio asset create <skill-name> [--template <guidance|scaffold|automation>] [--description <str>]`
   - `skill-studio collect <source> --skill <name> [--acknowledge-security-risks]`
   - `skill-studio snapshot publish <asset-id> [--label <v>] [--allow-compat-warnings]`
3. **常用组合（Presets）**：
   - `skill-studio preset list`
   - `skill-studio preset save --name <str> --assets <ast_1,ast_2,...> [--id <prs_id>] [--description <str>]`
   - `skill-studio preset delete <prs_id>`
   - `skill-studio preset enable <prs_id> --target <hosts> [--scope global|project] [--project <dir>] [--switch] [--dry-run]`
   - `skill-studio preset disable <prs_id> --target <hosts> [--scope global|project] [--project <dir>] [--dry-run]`
4. **去隐私分享导出与包/清单导入**：
   - `skill-studio share export --out <file.zip> [--asset <ast_id>... | --preset <prs_id>]`
   - `skill-studio share import <file.zip|skills-lock.json> [--skill <name>...] [--acknowledge-security-risks] [--dry-run]`
5. **配套“技能管家”助手同步**：
   - `skill-studio assistant install [--dry-run]`

---

## 4. 桌面端通俗化文案与无障碍契约（`@skill-studio/desktop`）

1. **禁止裸露黑话清单**（主视图默认折叠态）：
   - 严禁出现：`幂等跳过`、`实际底层物理操作数`、`底层物理写入数`、`一步原子切换`、`悬空软链接`、`外部实体目录`、`目标受管资产`；
   - 主选择器与列表卡片展示格式：`{中文名称 || skillName}` + 辅助徽章 `{我写的 | 我的修改版 | GitHub 原版 | 工作流}`（同名多变体时补充直观来源简写，如 `来自 obra/superpowers`），不再在默认标题拼接 `ast_01...`。
2. **技术详情统一折叠组件（`TechnicalDetailsDisclosure`）**：
   - 默认收起，触发按钮固定文案为 `查看技术详情`（展开态为 `收起技术详情`）；
   - 内部使用等宽字体展示本地文件夹路径、版本/树校验值与内部资产 ID，并提供一键复制。
3. **无障碍与自动化定位兼容**：
   - 保留 `data-testid="skill-studio-shell"`、`nav-*`、`view-*`、`library-master-list`、`library-inspector-pane`、`theme-switcher` 等全部既有 `data-testid` 及核心区域 `aria-label`，确保辅助技术与端到端回归稳定定位。
