# Data Model & View State: 桌面端「工作流」画布式组合编排工作台重构

**Feature**: `030-workflows-canvas-editor` | **Date**: 2026-12-31

## 1. 持久化领域实体（零破坏复用）

本次重构**不修改** `@skill-studio/shared` 中任何持久化 Schema 与 IPC 载荷结构，继续以既有实体为单一事实来源：

| 实体 | 定义位置 | 角色说明 |
|------|----------|----------|
| `WorkflowSpec` | `packages/shared/src/schemas/workflow.ts` | 分步编排模式权威结构（`workflow.spec.json`），包含 `skillName`、`description`、`portableDependencies`、`stages`、`generatedSkillMdSha256` |
| `HandwrittenWorkflowManifest` | `packages/shared/src/schemas/workflow.ts` | 手写文档模式依赖清单（`skill-workflow.json`），仅包含 `schemaVersion` 与 `portableDependencies`，绝不干扰 `SKILL.md` |
| `PortableDependencySlot` | `packages/shared/src/schemas/workflow.ts` | 可移植子技能引用声明（`slotKey`、`skillName`、`sourceHint?`） |
| `WorkflowStage` | `packages/shared/src/schemas/workflow.ts` | 线性有序执行步骤（`stageId`、`order: 1..N`、`title`、`dependencySlotKey?`、`goal`、`inputs`、`outputs`、`requiresHumanConfirmation`、`stopConditions`） |
| `WorkflowBinding` | `packages/shared/src/schemas/workflow.ts` | 本机具体技能绑定记录（`workflowAssetId`、`slotKey`、`boundTargetAssetId`） |
| `WorkflowDagReportView` | 引擎 `validateWorkflowDag` 返回值 | 依赖解析状态（`RESOLVED_BOUND` / `RESOLVED_SINGLE_CANDIDATE` / `UNBOUND_AMBIGUOUS` / `MISSING_DEPENDENCY` / `BROKEN_BINDING`）、`compositeLayer`（0..2）与 `issues` |
| `WorkflowCompilePreviewView` | 引擎 `previewCompiledWorkflow` 返回值 | 实时编译的 `SKILL.md`、外部手改漂移标记（`hasExternalConflict`）、`diffText` 与 `conflictPlanDigest` |
| `WorkflowImpactReportView` | 引擎 `getWorkflowImpact` 返回值 | 任意技能或子工作流的 `directReferrers` 与 `indirectReferrers` |

---

## 2. 桌面端渲染层状态模型（View-Model）

### 2.1 顶层工作台状态

```ts
type WorkflowWorkspaceTab = "canvas" | "preview" | "impact";

type WorkflowCanvasSelection =
  | { readonly kind: "trigger" }
  | { readonly kind: "stage"; readonly stageId: string }
  | { readonly kind: "handwritten-root" }
  | { readonly kind: "handwritten-slot"; readonly slotKey: string };
```

- **默认选中规则**：
  - 切换或加载分步编排工作流时，默认 `selection = { kind: "trigger" }`；
  - 切换或加载手写文档工作流时，默认 `selection = { kind: "handwritten-root" }`；
  - 通过连线 `+` 按钮或「+ 添加步骤」新插入步骤时，自动切换为 `{ kind: "stage", stageId: created.stageId }`；
  - 删除当前选中的步骤后，自动切换至相邻步骤（优先同索引下一个，否则前一个；极端情况下回退 `{ kind: "trigger" }`）。

### 2.2 顶部精简状态徽章派生规则

| 条件 | 展示徽章文案 | 语义色 Tone |
|------|-------------|-------------|
| `doc.hasExternalSkillMdDrift === true` | `外部文件有变更` | `warning` |
| 存在未保存本地改动（`isDirty`）且存在未保存槽位 | `有待保存改动` | `neutral` |
| `dagReport?.valid === true` 且无未处理槽位 | `依赖就绪` | `success` |
| `dagReport` 存在 `UNBOUND_AMBIGUOUS` / `MISSING_DEPENDENCY` / `BROKEN_BINDING` 或 `valid === false` | `有待处理依赖` | `warning`（若存在缺失/失效/错误为 `danger`） |

### 2.3 待串联绑定映射（`pendingBindings`）

```ts
type PendingSlotBindings = Readonly<Record<string, AssetId>>;
```

- **写入时机**：
  - 用户在起点节点「从技能库添加子技能」下拉中选择具体资产 `asset` → 生成唯一 `slotKey`，写入 `editSlots`，并记录 `pendingBindings[slotKey] = asset.assetId`。
  - 用户在步骤节点「调用的子技能」中快捷选择尚未建槽位的技能库资产 `asset` → 自动生成 `slotKey`、加入 `editSlots`、记录 `pendingBindings[slotKey] = asset.assetId`，同时将当前步骤的 `dependencySlotKey` 设为该 `slotKey`。
- **禁止写入时机**：
  - 用户在「高级：手动添加未入库技能」仅填写 `skillName`（未选具体 `assetId`）时，**绝不写入** `pendingBindings`。若本地有多个同名技能，保存后必定触发 `UNBOUND_AMBIGUOUS` 并要求显式选择版本。
- **保存串联逻辑**：
  1. 执行 `workflow:saveSpec`；若返回 `EXTERNAL_SKILL_MD_MODIFIED`，立即打开外部冲突裁决弹窗并中止后续步骤。
  2. 保存成功后，收集本次需自动绑定的目标：所有 `pendingBindings[slotKey]`（仅限仍在 `editSlots` 中）依次执行 `workflow:bindDependency`。
  3. 刷新 `loadSelectedWorkflow` 与 `onDataMutated`，清空已成功提交的 `pendingBindings` 条目。

### 2.4 自动 `slotKey` 生成规则

给定目标 `skillName` 与现有 `existingSlots: readonly PortableDependencySlot[]`：
1. 将 `skillName` 规范化为合法 slug（仅保留 `[a-z0-9-]`，合并连续短横线并去除首尾短横线，最长截断至 56 字符以留出后缀空间；若为空则回退 `"skill"`）。
2. 若该 candidate 未在 `existingSlots` 中出现，直接采用；否则按 `${base}-2`、`${base}-3`… 递增直至唯一。
3. 结果必然通过 `WorkflowSlotKeySchema`（`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`，长度 `1..64`）。

---

## 3. 画布图模型派生（Canvas Graph Derivation）

### 3.1 分步编排模式（`authoringMode === "visual"`）

- **节点列表**：
  1. `trigger` 节点（`type: "workflowTrigger"`, `id: "trigger"`, `draggable: false`, `position: { x: 0, y: 0 }`）
     - `data`: `skillName`, `authoringMode: "visual"`, `description`, `dependencyCount`, `readyCount`, `hasIssues`, `selected`
  2. `stage` 节点列表（对 `orderedStages` 每一项生成 `type: "workflowStage"`, `id: stage.stageId`, `draggable: true`, `position: { x: 0, y: (idx + 1) * STAGE_VERTICAL_GAP }`）
     - `data`: `stageId`, `order`, `title`, `linkedSkillName: string | null`, `linkedSlotStatus`, `requiresHumanConfirmation`, `selected`, `isFirst`, `isLast`
- **连线列表**（`type: "insertableEdge"`）：
  1. `trigger -> stages[0].stageId`：`data.insertAtIndex = 0`（在最前面插入为新步骤 `#1`）
  2. `stages[i].stageId -> stages[i + 1].stageId`：`data.insertAtIndex = i + 1`（在 `#(i+1)` 与 `#(i+2)` 之间插入）
- **拖拽重排算法**：
  - 当 `onNodeDragStop(_, draggedNode)` 触发且 `draggedNode.type === "workflowStage"` 时：
    - 找到原下标 `fromIdx = stages.findIndex((s) => s.stageId === draggedNode.id)`；
    - 结合其余步骤的规范中心 `y` 坐标 `(i + 1) * STAGE_VERTICAL_GAP`，根据 `draggedNode.position.y` 计算目标插入下标 `toIdx`（钳制在 `[0, stages.length - 1]`）；
    - 若 `toIdx !== fromIdx`，调用 `onReorderStage(fromIdx, toIdx)` 并重排 `order: 1..N`；
    - 无论是否变更顺序，画布派生节点均立即归位到规范网格坐标，保持画面整洁。

### 3.2 手写文档模式（`authoringMode === "handwritten"`）

- **只读拓扑节点**：
  1. 主文档根节点（`type: "handwrittenRoot"`, `id: "handwritten-root"`, `draggable: false`）：居中位于顶部，展示工作流名称、「手写文档」标签、`SKILL.md` 标识、依赖总数与「前往技能库编辑正文」快捷入口。
  2. 子技能状态节点（`type: "handwrittenSlot"`, `id: "slot:" + slot.slotKey`, `draggable: false`）：位于下方水平均布（多于 3 个时自动折行），每张卡片以绿/黄/红状态指示灯与中文状态标签展示该子技能的解析状态：
     - **绿色（已就绪）**：`RESOLVED_BOUND` 或 `RESOLVED_SINGLE_CANDIDATE`
     - **黄色（待选择版本）**：`UNBOUND_AMBIGUOUS` 或草稿未保存
     - **红色（缺失或失效）**：`MISSING_DEPENDENCY` 或 `BROKEN_BINDING`
- **连线**：从 `handwritten-root` 指向每个 `slot:<slotKey>` 的只读带箭头平滑折线（无 `+` 插入按钮），连线颜色随目标节点状态语义呈现。

---

## 4. 状态校验与不变量

1. **至少保留 1 个步骤**：`stages.length <= 1` 时禁止删除步骤。
2. **序号连续单调**：每次插入、删除、上移、下移、拖拽重排后，必定重新归一化 `order = idx + 1`（`1..N`）。
3. **移除槽位级联清理**：移除 `slotKey` 时，同步清除所有 `stages` 中引用该 `slotKey` 的 `dependencySlotKey`，并删除 `pendingBindings[slotKey]`。
4. **停止条件非空**：若用户清空停止条件文本框，保存前自动回退为中文默认停止条件，保证永不触发空数组校验失败。
5. **切换工作流隔离**：`selectedWorkflowId` 变更时完整重置 `selection`、`pendingBindings`、折叠状态与冲突弹窗状态。
