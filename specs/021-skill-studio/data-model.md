# Phase 1 Data Model: Skill Studio (`021-skill-studio`)

**Date**: 2026-12-30  
**Spec**: [spec.md](spec.md) · **Research**: [research.md](research.md)

本文档定义 Skill Studio 的核心领域实体、四层存储归属映射、字段验证规则与关键状态转换契约。所有外部 JSON 清单与跨进程载荷均由 `@skill-studio/shared` 中的 **Zod** Schema 在运行时严格校验。

---

## 1. 四层数据存储归属总览

| 存储层级 | 物理位置（默认 / 测试可注入覆盖） | 承载的核心实体 | 版本控制与备份归属 |
| --- | --- | --- | --- |
| **L1 · 用户资产库（User Library）** | 用户选定目录 `<library-root>/` | `LibraryManifest`、`SourceRecord`、`AssetManifestEntry`、`ExternalCollectionLock`、`WorkflowSpec` 及自研/改编/组合源码文件 | 纯文本 JSON + Markdown，天然支持用户个人 Git 同步；完整纳入离线备份包 |
| **L2 · 应用受管存储（App Managed Store）** | `$SKILL_STUDIO_APPDATA_DIR/managed-store/` | `ExternalRevisionTree`（第三方原版不可变快照 + `current` 指针）、`StableSnapshotTree`（自研/改编稳定快照 + `current` 指针）、`StagingWorkspace` | 不混入用户资产库 Git；当前生效及历史快照完整纳入离线备份包 |
| **L3 · 本地个人数据（Local Personal Data）** | `$SKILL_STUDIO_APPDATA_DIR/state/personal.sqlite` | `RegisteredLibrary`、`RegisteredProject`、`PersonalMetadata`、`ReviewRecord`、`WorkflowBinding`、`UpdateCandidateState`、`ManagedLinkHint`、`OperationAuditLog` | 本机 SQLite（`node:sqlite` WAL）；其中个人知识元数据、回顾状态与依赖绑定以结构化 JSON 纳入离线备份包（不含任何凭据） |
| **L4 · 现场文件系统与独立备份包** | 各宿主全局/项目技能目录；导出 `.skillstudio-backup.tar.gz` | `HostEnablementState`（现场实时解析）、`HealthDiagnosticReport`、`OfflineBackupArchive` | 宿主链接现场实时判定（不以数据库缓存代替现场真相）；备份包严格零认证凭据 |

---

## 2. 核心领域实体与字段契约

### 2.1 资产库与多库登记（`RegisteredLibrary` & `LibraryManifest`）

- **L1 文件 `skill-studio.library.json`（`LibraryManifest`）**:
  - `schemaVersion`: `"1.0"`（固定枚举，用于向后兼容迁移）
  - `libraryId`: `lib_<ulid>`（全局唯一资产库标识）
  - `name`: 非空字符串（1–100 字符）
  - `createdAt`: ISO-8601 时间戳
- **L3 表 `registered_libraries`（`RegisteredLibrary`）**:
  - `libraryId`: 主键，与目标目录 `skill-studio.library.json` 一致
  - `rootPath`: 规范化绝对路径（唯一约束）
  - `displayName`: 显示名称
  - `isActive`: 布尔值（**全局唯一部分索引约束**：同一时刻最多且仅有一个 `is_active = 1` 的当前活动资产库，`FR-003`）
  - `isGitRepo`: 动态核验布尔标记（普通非 Git 目录为 `false`，不影响任何核心管理功能，`AC-01`）
  - `lastOpenedAt`: ISO-8601 时间戳

### 2.2 资产（`Asset`）与开发/稳定双态（`Development Asset` & `Stable Snapshot`）

- **L1 文件 `library-assets.json` 条目（`AssetManifestEntry`）**:
  - `assetId`: `ast_<ulid>`（全局唯一主键，**不以 `skillName` 作为主键**，`FR-002`）
  - `skillName`: 1–64 位 `^[a-z0-9]+(?:-[a-z0-9]+)*$`，与对应 `SKILL.md` Frontmatter `name` 一致
  - `kind`: `"native"`（自研） | `"adapted"`（本地改编） | `"external"`（第三方受管原版） | `"composite"`（组合工作流）
  - `authoringMode`: `"handwritten"` | `"visual"` | `"readonly"`（`external` 固定为 `"readonly"`）
  - `sourceRef`:
    - 对 `native` / `adapted` / `composite`：库内相对路径（首个同名资产为 `skills/<skillName>`，后续同名变体为 `variants/<assetId>/<skillName>`）
    - 对 `external`：关联 `collections.lock.json` 中的 `lockEntryId`
  - `upstreamOrigin`（可选，`adapted` / `external` 记录派生或上游溯源）：`{ sourceId?, repoUrl?, subPath?, baseRevisionSha? }`
  - `activeStableSnapshotId`（`native` / `adapted` / `composite` 适用）：当前对外生效的稳定快照 `snap_<ulid>`（未首次发布前可为空，启用稳定模式时提示或生成初始稳定快照）
  - `updatePolicy`: `"standard"` | `"cautious"` | `"locked"` | `"paused"` | `"inherit"`（默认 `"inherit"` 继承全局默认策略，`AC-14`）
  - `portableDependencies`（仅 `composite` 适用）：`PortableDependencySlot[]`
  - `createdAt` / `updatedAt`: ISO-8601 时间戳

- **L2 快照元数据（`StableSnapshot`）**:
  - `snapshotId`: `snap_<ulid>`
  - `assetId`: 归属的自研/改编/组合资产 ID
  - `versionLabel`: 用户可读版本标签（如 `v0.1.0` 或快照序号）
  - `treeSha256`: 快照目录全文件规范化内容 SHA-256 摘要
  - `note`: 发布说明（可选）
  - `publishedAt`: ISO-8601 时间戳
  - **隔离不变式（`AC-17`）**: 宿主在默认“稳定模式”下启用该资产时，软链接指向 `managed-store/snapshots/<assetId>/current/<skillName>`；用户修改 L1 开发源码目录不会改变 `current` 快照内容；仅当用户主动执行“发布稳定快照”或“回退历史快照”时原子切换 `current` 指针。作者如需实时联调开发态源码，可显式选择“开发模式（Dev Live）”将其启用至指定测试项目作用域。

### 2.3 来源、关注订阅与第三方版本锁（`SourceRecord` & `ExternalCollectionLock`）

- **L1 文件 `sources.json` 条目（`SourceRecord`）**:
  - `sourceId`: `src_<ulid>`
  - `type`: `"github"` | `"local"`
  - `locator`: GitHub 规范化仓库地址（`https://github.com/<owner>/<repo>`）或本地源目录路径
  - `defaultRef`: 分支或 Tag（可选，缺省跟随后端解析的默认分支）
  - `rootSubPath`: 仓库内扫描起始子目录（可选）
  - `followed`: 布尔值（`true` 时新发现的未收藏 Skill 进入发现列表；设为 `false` 取消关注不影响已收藏资产更新检查，`AC-07`）
  - `addedAt`: ISO-8601 时间戳

- **L1 文件 `collections.lock.json` 条目（`ExternalCollectionLock`）**:
  - `lockEntryId`: `lck_<ulid>`
  - `assetId`: 对应 `ast_<ulid>`
  - `sourceType`: `"github"` | `"local"`
  - `repoUrlOrPath`: 上游定位符
  - `skillSubPath`: 该 Skill 在上游来源中的精确相对路径
  - `skillName`: Skill 标准名称
  - `lockedCommitSha`: 上游仓库提交 SHA（本地无 Git 目录来源时为 `null`）
  - `lockedTreeSha256`: **该 Skill 子目录内容精确 SHA-256 树摘要**（用于单资产粒度更新判定与篡改检测，`AC-13`、`AC-15`）
  - `lockedAt`: ISO-8601 时间戳

### 2.4 外部发现资产与溯源评估（`DiscoveredExternalInstallation`）

- 现场扫描发现但尚未受当前或本机其他已登记资产库管理的目标对象（仅驻留扫描结果与只读核验视图，不自动写入 L1）：
  - `installPath`: 现场物理路径
  - `hostTargets`: 覆盖到的宿主列表（`codex` | `claude` | `antigravity` | `agents`）及作用域（`global` | `project`）
  - `entryKind`: `"external-symlink"` | `"external-directory"` | `"broken-external-symlink"`
  - `detectedSkillName`: 解析出的 Skill 名称
  - `provenanceConfidence`: `"verified"`（具备可核实 Git 远端/提交或第三方锁文件证据） | `"probable"`（局部线索，待人工确认） | `"unverified"`（仅名称匹配或无证据，`AC-11`）
  - `provenanceEvidence`: 证据出处摘要数组
  - `adoptableStatus`: `"eligible"` | `"blocked-protected"`（如 `speckit-*` / 系统内置） | `"blocked-unmanaged-owner"`（原管理关系无法安全解除） | `"blocked-unknown-origin"`

### 2.5 个人知识元数据与定期回顾记录（`PersonalMetadata` & `ReviewRecord`）

- **L3 表 `personal_metadata`**:
  - `assetId`: 主键
  - `libraryId`: 所属资产库 ID
  - `zhName`: 中文名称（可选，全文检索索引）
  - `purposeSummary`: 中文用途简述（可选，全文检索索引）
  - `category`: 个人自定义分类（可选）
  - `tags`: 字符串数组（JSON 存储 + 检索索引）
  - `notesMarkdown`: 个人维护备注（可选，全文检索索引）
  - `isArchived`: 布尔值（默认 `false`；归档后移出默认日常视图但保留全部内容、历史与原启用状态，`AC-05`）
  - `updatedAt`: ISO-8601 时间戳
- **L3 表 `review_records`**:
  - `assetId`: 主键
  - `collectedAt`: 收藏或创建时间
  - `lastViewedAt`: 最近详情查看时间（可空）
  - `lastUpdatedAt`: 最近内容版本变更时间（可空）
  - `lastReviewedAt`: 最近人工标记“已复核”时间（可空）
  - `verifiedInvocationState`: `"verified"` | `"unknown"`（默认 `"unknown"`，仅当宿主存在经实证的调用日志证据时才允许记录 `lastVerifiedInvokedAt`，严禁估算，`AC-04`）
  - `lastVerifiedInvokedAt`: ISO-8601 时间戳（可空）

### 2.6 组合工作流编排与依赖绑定（`WorkflowSpec` & `WorkflowBinding`）

- **L1 文件 `workflow.spec.json`（可视化模式权威源，手写模式仅使用其中的 `portableDependencies` 子集 `skill-workflow.json`）**:
  - `schemaVersion`: `"1.0"`
  - `skillName` / `description`: 生成标准 `SKILL.md` 的必填头信息
  - `portableDependencies`: `PortableDependencySlot[]`
    - `slotKey`: 稳定槽位标识（1–64 位 `a-z0-9-`）
    - `skillName`: 期望依赖的标准 Skill 名称
    - `sourceHint`（可选）：可移植来源提示（如推荐 GitHub 仓库地址，仅供跨机导入提示，不作强耦合硬编码）
  - `stages`: 有序阶段数组 `WorkflowStage[]`（至少 1 个阶段）
    - `stageId` / `title` / `order`
    - `dependencySlotKey`（可选，关联本阶段调用的子 Skill 槽位）
    - `goal`: 阶段目标说明
    - `inputs` / `outputs`: 阶段输入与交接产物契约
    - `requiresHumanConfirmation`: 布尔值（人工确认门禁）
    - `stopConditions`: 明确停止条件列表（含子阶段未获确认或宿主不支持自动子调用时的停机回退说明）
  - `generatedSkillMdSha256`: 上次由可视化配置编译产出的 `SKILL.md` 摘要（用于检测外部编辑器并发手改冲突，`AC-23`）

- **L3 表 `workflow_bindings`**:
  - `(libraryId, workflowAssetId, slotKey)` 联合主键
  - `boundTargetAssetId`: 显式绑定的本地具体 `ast_<ulid>`
  - `boundAt`: ISO-8601 时间戳
  - **校验规则（`AC-19`、`AC-20`）**:
    1. 若当前资产库存在多个 `skillName` 匹配项且未建立有效 `boundTargetAssetId`，状态为 `UNBOUND_AMBIGUOUS`，禁止静默自动绑定；
    2. 展开全部直接与间接 `boundTargetAssetId` 后，图结构必须为有向无环图（DAG，零自引用、零环路）；
    3. 仅统计 `kind === "composite"` 节点的组合嵌套深度 `compositeLayer <= 2`（普通 `native` / `adapted` / `external` 资产 `compositeLayer = 0` 不计入组合层数）；
    4. 同一目标宿主目录内，展开后的全部依赖不得出现两个不同 `assetId` 争夺同一 `skillName` 安装槽位。

### 2.7 宿主启用关系、候选更新与健康诊断报告

- **现场启用状态（`HostEnablementEvaluation`，实时文件系统评估产出）**:
  - `hostId`: `"codex"` | `"claude"` | `"antigravity"` | `"agents"`
  - `scope`: `"global"` | `"project"`
  - `projectId` / `targetDir` / `normalizedTargetDir` / `sharedHosts`: 复用多宿主路径去重模型
  - `ownership`:
    - `"managed-active-library"`（指向当前活动资产库或受管存储中归属当前活动库的生效路径，反查出精确 `assetId` 与 `mode: "stable" | "dev"`）
    - `"managed-other-library"`（指向本机 `registered_libraries` 中其他非活动已登记资产库的受管路径，`FR-003`）
    - `"external-symlink"` | `"external-directory"`
    - `"stale-managed-symlink"` | `"broken-external-symlink"`
  - `installState`: `"not-installed"` | `"installed"`
  - `enableState`: `"enabled"` | `"disabled"` | `"conflict"`
  - `hostLoadState`: `"verified-loaded"` | `"shadowed"`（如 `~/.agents/skills/<name>` 被 `~/.gemini/config/skills/<name>` 同名遮蔽） | `"unknown"`（缺乏宿主实时会话证据时强制标记 `"unknown"`，`FR-007`、`FR-024`）

- **L3 表 `update_candidates`**:
  - `assetId`: 主键
  - `currentRevisionSha` / `currentTreeSha256`
  - `candidateRevisionSha` / `candidateTreeSha256`
  - `skippedTreeSha256`（用户标记“跳过此候选版本”时记录，`AC-14`）
  - `snoozedUntil`（“稍后处理”提醒抑制截止时间，可空）
  - `lastCheckStatus`: `"up-to-date"` | `"update-available"` | `"local-modified"` | `"check-failed"`
  - `lastCheckError`: 明确错误分类（如 `RATE_LIMITED`、`NETWORK_ERROR`、`UPSTREAM_MISSING`）
  - `lastCheckedAt`: ISO-8601 时间戳

---

## 3. 关键生命周期状态机

### 3.1 外部资产纳管状态转换

```text
[现场只读扫描 Discovered (unmanaged)]
   ├── (允许只读检查 & provenance === verified) ──> [只读更新核验态 (原安装零改动)]
   ├── (执行 Import 导入) ──> [新建独立受管 Asset 副本 (原外部安装保持原状)]
   └── (执行 Adopt 接管: 非受保护 & 原关系可解除 & 用户确认迁移计划)
          ├── 无本地修改 ──> [迁入 Managed Store / Lock + 原子替换为受管软链]
          ├── 存在本地修改 ──> [默认迁入 Library 作为 adapted 资产 + 生成稳定快照 + 原子替换为受管软链]
          └── 中途任一步失败 ──> [从 staging/adopt-rollback 自动还原原现场]
```

### 3.2 第三方受管资产更新与回退状态转换

```text
[Active Revision R1]
   ──(检查上游子目录摘要变化)──> [Candidate R2]
   ──(校验更新策略 & 检测本地受管目录未篡改 & 用户确认)──>
       1. 下载 R2 至 staging/ 并校验目录边界（零脚本执行、无越界软链）
       2. 落盘至 managed-store/external/<assetId>/revisions/<R2-sha>/
       3. 原子切换 current 指针至 R2 + 更新 collections.lock.json（保留 R1 历史目录）
       4. 生成受影响组合工作流复核报告（不自动篡改工作流源码或版本）
   ──(用户请求回退 R1)──>
       核验 R1 本地历史目录或上游锁定版本摘要一致 ──> 原子切回 current 指针至 R1
```

### 3.3 自研/改编资产开发与稳定快照状态转换

```text
[L1 开发源码编辑中 (Dev Asset)]  (宿主默认绑定 Stable Asset current 指针，零受影响)
   ──(作者确认调试无误，点击“发布稳定快照”)──>
       冻结当前源码至 managed-store/snapshots/<assetId>/versions/<snap_N>/
       ──> 原子切换 snapshots/<assetId>/current 指针至 snap_N（不自动触发 Git commit/push）
   ──(稳定快照发现问题，点击“回退快照”)──>
       原子切回 snapshots/<assetId>/current 至历史 snap_(N-1)
```
