# Tasks: 桌面端「工作流」画布式组合编排工作台重构

**Input**: Design documents from `/specs/030-workflows-canvas-editor/`

**Prerequisites**: `plan.md` (required), `spec.md` (required for user stories), `research.md`, `data-model.md`, `contracts/workflow-ui-contract.md`, `quickstart.md`

**Tests**: 本特性明确要求同步更新并跑通隔离沙箱端到端测试（`e2e-06-workflows.spec.ts`、`e2e-12-ui-theme-and-workspace.spec.ts`）以及静态检查、类型检查与构建验证，已纳入最终验证阶段。

**Organization**: 任务按用户故事（US1–US5）优先级分组组织，确保每个故事可独立交付与验证。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（涉及不同文件，无未完成前置依赖）
- **[Story]**: 所属用户故事标签（`[US1]`–`[US5]`）
- 每条任务均包含精确文件路径与数据/契约约束

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 安装桌面端画布依赖、补充轻量图标并打通应用壳层全高分栏与技能库跳转回调

- [X] T001 Install `@xyflow/react` (`^13.1.0`) exclusively in `apps/desktop/package.json` (`pnpm --filter @skill-studio/desktop add -D @xyflow/react`) and verify it does not appear in `packages/shared/package.json`, `packages/engine/package.json`, `packages/cli/package.json`, or any `skills/*/package.json`
- [X] T002 [P] Add lightweight vector icons (`copy`, `arrow-up`, `arrow-down`, `pause`, `external-link`, `play`) to `apps/desktop/src/renderer/components/StudioIcons.tsx`
- [X] T003 [P] Add optional `readonly onOpenAssetInLibrary?: (assetId: AssetId) => void` to `WorkflowsViewProps` in `apps/desktop/src/renderer/views/WorkflowsView.tsx`, extend full-height split-viewport detection (`.ag-viewport--split` & `.ag-view-section--fill` when `activeLibrary !== null`) to include `activeNav === "workflows"`, and pass `onOpenAssetInLibrary={handleOpenAssetInLibrary}` into `WorkflowsView` in `apps/desktop/src/renderer/App.tsx`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 统一新建步骤中文默认占位、渲染层核心类型/纯函数工具与深浅主题一致的三区画布样式基座

**⚠️ CRITICAL**: 所有用户故事阶段均依赖本阶段完成

- [X] T004 Replace legacy English initial visual workflow stage defaults (`Initial Stage`, `Task context`, `Verified result`, English stop condition) with natural Chinese defaults (`初始步骤`, `当前任务上下文与用户输入`, `经确认的阶段产物`, `若尚未获得用户明确确认，则停止推进并等待进一步指示。`) in `packages/engine/src/authoring/snapshot-service.ts`
- [X] T005 [P] Create workflow view-model types (`WorkflowWorkspaceTab`, `WorkflowCanvasSelection`, `PendingSlotBindings`), plain-Chinese status/copy maps (strictly excluding forbidden jargon), deterministic unique `slotKey` generator (`1..64` chars matching `/^[a-z0-9]+(?:-[a-z0-9]+)*$/` with `-2`/`-3` deduplication), natural-Chinese new stage factory, stage insert/reorder/renumber (`order: 1..N`) helpers, and top status-badge derivation in `apps/desktop/src/renderer/components/workflows/workflow-types.ts`
- [X] T006 [P] Add `.ag-wf-*` three-pane workspace layout styles (top slim toolbar, `minmax(0, 1fr) minmax(340px, 380px)` main split with `<= 1080px` compact `minmax(300px, 320px)` drawer for `960×640` zero-overflow), node card & mid-edge `+` button styles, and `.ag-wf-canvas .react-flow` `--ag-*` dark/light theme variable overrides in `apps/desktop/src/renderer/styles/studio.css`

**Checkpoint**: 依赖隔离、中文初始步骤、纯函数工具与 `--ag-*` 画布样式基座已就绪，可开始各用户故事实施

---

## Phase 3: User Story 1 - 三区工作台与可视化画布分步编排 (Priority: P1) 🎯 MVP

**Goal**: 交付 Dify 风格「顶部精简工具栏 + 新建弹窗 + 左侧交互式节点画布 + 右侧固定属性配置面板」三区工作台，实现可视化分步编排、连线中点 `+` 插入、步骤排序重排与去黑话中文文案

**Independent Test**: 打开「工作流」页，通过弹窗新建分步编排工作流，在画布验证起点节点与中文初始步骤节点（卡片内无表单输入框），通过连线 `+` 与「+ 添加步骤」插入新步骤，选中不同节点在右侧面板编辑并上移/下移或拖拽重排，确认 `1..N` 序号实时同步且主文案零技术黑话

### Implementation for User Story 1

- [X] T007 [P] [US1] Create the「+ 新建工作流」modal component (`role="dialog"`, `aria-label="新建组合工作流"`) with workflow name input, `StudioSelect` authoring mode picker (`分步编排` / `手写文档`), plain-Chinese description input, Escape/backdrop dismiss, and `asset:createNative` submit handling in `apps/desktop/src/renderer/components/workflows/WorkflowCreateModal.tsx`
- [X] T008 [P] [US1] Create custom visual canvas node components (`WorkflowTriggerNode` with `data-testid="workflow-node-trigger"` showing workflow name, `分步编排` badge, description summary, and sub-skill count; `WorkflowStageNode` with `data-testid="workflow-node-stage-<stageId>"` showing minimal `#N` badge, title, linked skill chip, `⏸ 人工确认` badge, and zero `input`/`textarea`/`select` elements) in `apps/desktop/src/renderer/components/workflows/WorkflowCanvasNodes.tsx`
- [X] T009 [P] [US1] Create custom smooth-step edge component (`WorkflowInsertableEdge` using `getSmoothStepPath` + `EdgeLabelRenderer` with `nodrag nopan` mid-edge `+` insert button and clear `aria-label`) in `apps/desktop/src/renderer/components/workflows/WorkflowInsertableEdge.tsx`
- [X] T010 [US1] Create interactive `@xyflow/react` canvas component (importing `@xyflow/react/dist/style.css`, static module-level `NODE_TYPES` & `EDGE_TYPES`, theme-reactive `<Background variant={BackgroundVariant.Dots} />`, `<Controls showInteractive={false} />`, `+ 添加步骤` canvas action, automatic `fitView` sync, and `onNodeDragStop` vertical drag-to-reorder normalizing `order: 1..N`) in `apps/desktop/src/renderer/components/workflows/WorkflowCanvas.tsx`
- [X] T011 [US1] Create fixed right-side Inspector Drawer (`role="complementary"`, `aria-label="节点属性配置"`, `data-testid="workflow-inspector"`) for Trigger Node editing (plain-Chinese trigger description + bottom `TechnicalDetailsDisclosure` containing workflow ID, sourceDir, SHA-256, composite layer, and validation details) and Stage Node editing (title, goal, human confirmation toggle, progressively disclosed collapsible/compact inputs/outputs/stopConditions with Chinese non-empty fallback, and move up/down/delete buttons with delete disabled when `stages.length <= 1`) in `apps/desktop/src/renderer/components/workflows/WorkflowInspectorDrawer.tsx`
- [X] T012 [US1] Refactor `apps/desktop/src/renderer/views/WorkflowsView.tsx` into the three-pane workspace shell (top slim toolbar with `StudioSelect` workflow switcher, `+ 新建工作流` button, concise status badge, `保存并编译工作流` & `前往应用工具开启` buttons, top `tablist` for `画布编排` / `SKILL.md 预览` / `引用影响`, empty-library and empty-workflow guidance cards, canvas + inspector state wiring, and clean state reset on workflow switch)

**Checkpoint**: User Story 1（MVP）完整可运行，三区画布编排体验可独立演示与验收

---

## Phase 4: User Story 2 - 子技能一键选用、平滑绑定与多同名显式确认 (Priority: P1)

**Goal**: 打通起点节点与步骤节点的「技能库一键选用子技能 + 保存时自动串联绑定」最短路径，同时严守多同名禁止静默自动绑定、两层嵌套上限与环路拦截安全底线

**Independent Test**: 在含唯一技能与两个同名技能的隔离库中验证：(a) 从起点或步骤面板一键选用唯一技能并保存直接呈现「依赖就绪」；(b) 通过「高级：手动添加未入库技能」添加指向多同名技能的依赖并保存，确认系统不静默猜测、显示版本选择下拉，显式绑定后变为「依赖就绪」；(c) 三层嵌套保存被明确中文提示拦截

### Implementation for User Story 2

- [X] T013 [US2] Implement Trigger Node「用到的子技能」management in `apps/desktop/src/renderer/components/workflows/WorkflowInspectorDrawer.tsx`: one-click `StudioSelect` library skill picker (auto-generating unique `slotKey` and recording `pendingBindings[slotKey] = assetId`), per-slot plain-Chinese resolution status badges (`已选定版本` / `已自动匹配` / `多个同名技能，请手动选择版本` / `技能库中暂未收录` / `所选版本已失效，请重新选择`), explicit version candidate `StudioSelect` + `确认使用此版本` button for ambiguous/broken slots, cascade slot removal clearing referencing stages, and collapsible「高级：手动添加未入库技能」section (never writing `pendingBindings`)
- [X] T014 [US2] Enhance Stage Node「调用的子技能」`StudioSelect` in `apps/desktop/src/renderer/components/workflows/WorkflowInspectorDrawer.tsx` to support both selecting an already-added workflow dependency slot and quick-picking any library skill directly to auto-create its dependency slot, record `pendingBindings`, and link the stage in one action
- [X] T015 [US2] Implement `pendingBindings` save-and-bind orchestration in `apps/desktop/src/renderer/views/WorkflowsView.tsx`: execute `workflow:saveSpec` first, then automatically run `workflow:bindDependency` for each explicitly chosen `assetId` in `pendingBindings` still present in `editSlots` (while letting single-candidate manual entries resolve naturally as `RESOLVED_SINGLE_CANDIDATE` and strictly leaving unresolved multi-candidate `UNBOUND_AMBIGUOUS` slots unbound for manual choice), refresh DAG/preview state, clear committed `pendingBindings`, and surface clear Chinese error banners on 2-layer ceiling or cycle blocks

**Checkpoint**: User Story 1 与 User Story 2 均已打通，核心可视化编排与依赖安全流闭环

---

## Phase 5: User Story 3 - 手写模式只读依赖拓扑与技能库直达编辑 (Priority: P2)

**Goal**: 为手写文档模式工作流提供清晰的只读依赖拓扑画布（绿/黄/红状态一目了然）、原样保留 `SKILL.md` 的依赖配置保存，以及一键直达「技能库」编辑正文的引导入口

**Independent Test**: 新建手写模式工作流并配置不同状态的依赖，确认画布渲染「主文档（`SKILL.md`）→ 各子技能节点（绿/黄/红）」只读拓扑，点击「保存依赖配置」后磁盘 `SKILL.md` 逐字节不变，点击「前往技能库编辑正文」跳转至「技能库」并选中该工作流

### Implementation for User Story 3

- [X] T016 [P] [US3] Add read-only handwritten topology node components (`HandwrittenRootNode` displaying workflow name, `手写文档` badge, `SKILL.md` label, dependency count, and「前往技能库编辑正文」action; `HandwrittenSlotNode` displaying green/yellow/red status indicator, skill name, and plain-Chinese resolution label) in `apps/desktop/src/renderer/components/workflows/WorkflowCanvasNodes.tsx`
- [X] T017 [US3] Extend `apps/desktop/src/renderer/components/workflows/WorkflowCanvas.tsx` to render the read-only two-tier star topology (`handwritten-root` -> horizontally distributed `handwritten-slot` nodes with status-colored edges, `nodesDraggable={false}`, no `+` insert buttons) when `authoringMode === "handwritten"`
- [X] T018 [US3] Wire handwritten mode primary action（「保存依赖配置」with `compileSkillMd: false`）, right-drawer dependency management & explicit binding (rendering consistently for both `handwritten-root` and `handwritten-slot` selections, and highlighting/focusing the matching sub-skill card when a specific `handwritten-slot` node is selected), and「前往技能库编辑正文」（calling `onOpenAssetInLibrary(doc.asset.assetId)`）in `apps/desktop/src/renderer/components/workflows/WorkflowInspectorDrawer.tsx` and `apps/desktop/src/renderer/views/WorkflowsView.tsx`

**Checkpoint**: 分步编排与手写文档双轨工作流在统一画布心智模型下全部可用

---

## Phase 6: User Story 4 - SKILL.md 实时预览、复制与外部修改冲突裁决 (Priority: P2)

**Goal**: 将实时 `SKILL.md` 预览收敛至顶部「SKILL.md 预览」标签页并提供刷新与一键复制，完整保留外部编辑器并发手改冲突检测与三选一差异裁决弹窗

**Independent Test**: 切换至「SKILL.md 预览」Tab 验证最新步骤预览、刷新与复制；外部修改磁盘 `SKILL.md` 后点击保存，确认磁盘未被覆盖且弹出差异裁决弹窗，显式确认后按所选策略执行

### Implementation for User Story 4

- [X] T019 [P] [US4] Create `apps/desktop/src/renderer/components/workflows/WorkflowPreviewTab.tsx` rendering the `标准 SKILL.md 预览` region with live compiled Markdown code block,「刷新预览」button, one-click「复制内容」button with transient「已复制」state, and external `SKILL.md` drift warning banner triggering conflict resolution
- [X] T020 [US4] Integrate `WorkflowPreviewTab` into the「SKILL.md 预览」top tab and retain the external edit diff resolution modal (`role="dialog"`, `aria-label="外部编辑器修改冲突裁决"` with `暂不覆盖（保留现场）` / `采纳外部手改并转为手写模式` / `按分步编排重新生成覆盖` invoking `workflow:resolveExternalConflict`) across both save and preview-refresh triggers in `apps/desktop/src/renderer/views/WorkflowsView.tsx`

**Checkpoint**: 预览、复制与外部并发修改防覆盖安全闭环完整可用

---

## Phase 7: User Story 5 - 按需引用影响分析与深浅主题一致的自适应布局 (Priority: P3)

**Goal**: 将底层技能引用影响分析收敛进顶部「引用影响」标签页（支持空值重置），并确保整个工作流工作台在深浅主题与 960×640 最小窗口下清晰美观、无横向溢出、零原生下拉框

**Independent Test**: 切换至「引用影响」Tab 选择任意技能核对直接/间接引用工作流并重置回空选项；在深色/浅色主题与 960×640 窗口下检查画布点阵、节点、连线、控制条及侧栏无溢出且对比度清晰

### Implementation for User Story 5

- [X] T021 [P] [US5] Create `apps/desktop/src/renderer/components/workflows/WorkflowImpactTab.tsx` (`role="region"`, `aria-label="引用影响分析"`) with `StudioSelect` (`aria-label="选择技能查看引用影响"`, supporting empty sentinel `""` reset to `（请选择技能查看引用方）`) rendering direct and indirect referring workflows in plain Chinese
- [X] T022 [US5] Integrate `WorkflowImpactTab` into the「引用影响」top tab (accessible even when no composite workflow exists yet) in `apps/desktop/src/renderer/views/WorkflowsView.tsx` and polish dark/light theme tokens and `960×640` overflow guards across canvas, controls, inspector drawer, tabs, and modals in `apps/desktop/src/renderer/styles/studio.css`

**Checkpoint**: 全部 5 个用户故事独立功能均已就位

---

## Phase 8: Polish, Cleanup & Sandboxed Verification

**Purpose**: 清理旧组件、审计文案去黑话规范、同步更新隔离沙箱端到端测试并跑通全套质量门禁

- [X] T023 Verify zero remaining references to `WorkflowStageBuilder` across the repository, delete `apps/desktop/src/renderer/components/WorkflowStageBuilder.tsx`, and audit all user-facing strings in `apps/desktop/src/renderer/views/WorkflowsView.tsx` and `apps/desktop/src/renderer/components/workflows/*` against the forbidden jargon & English placeholder list in `specs/030-workflows-canvas-editor/contracts/workflow-ui-contract.md`
- [X] T024 Update sandboxed Electron E2E suite `tests/studio-e2e/e2e-06-workflows.spec.ts` to cover the refactored three-pane canvas workspace (modal workflow creation, Chinese defaults, zero form inputs inside canvas stage nodes, one-click library skill pick + save auto-binding, advanced manual multi-candidate explicit binding, mid-edge `+` insertion & reorder, 2-layer ceiling block, whole-set deduplicated enablement, handwritten read-only topology + jump to skill library, `SKILL.md 预览` tab & copy, `引用影响` tab, and external hand-edit SHA-256 conflict pause & resolution)
- [X] T025 Update sandboxed Electron E2E suite `tests/studio-e2e/e2e-12-ui-theme-and-workspace.spec.ts` to switch to the「引用影响」tab first, assert the updated plain-Chinese combobox label `选择技能查看引用影响` and empty-value sentinel option `（请选择技能查看引用方）` round-trip, and add `960×640` zero-overflow, zero-native-`<select>`, and dark/light theme canvas color synchronization checks for `WorkflowsView`
- [X] T026 Execute full validation suite per `specs/030-workflows-canvas-editor/quickstart.md`: `pnpm --filter @skill-studio/desktop build`, `pnpm check`, `pnpm typecheck`, `pnpm test`, and Playwright Electron E2E (`tests/studio-e2e/e2e-06-workflows.spec.ts` and `tests/studio-e2e/e2e-12-ui-theme-and-workspace.spec.ts`), verifying `@xyflow/react` dependency isolation and zero real-home side effects

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup: T001–T003)**: 无前置依赖，T002 与 T003 可与 T001 并行。
- **Phase 2 (Foundational: T004–T006)**: 依赖 Phase 1 完成（特别是 T001 安装 `@xyflow/react`）；T004、T005、T006 分别修改不同文件，可并行执行。**阻塞所有后续用户故事。**
- **Phase 3 (US1 MVP: T007–T012)**: 依赖 Phase 2；T007、T008、T009 可并行，随后串联 T010 → T011 → T012。
- **Phase 4 (US2: T013–T015)**: 依赖 US1 的侧栏与视图壳层（T011、T012），按 T013 → T014 → T015 顺序推进。
- **Phase 5 (US3: T016–T018)**: 依赖 US1 画布与侧栏基座（T008、T010、T011、T012）；T016 可先独立完成，随后 T017 → T018。
- **Phase 6 (US4: T019–T020)**: 依赖 US1 视图壳层（T012）；T019 可独立创建，随后 T020 集成。
- **Phase 7 (US5: T021–T022)**: 依赖 US1 视图壳层（T012）；T021 可独立创建，随后 T022 集成。
- **Phase 8 (Polish & Verification: T023–T026)**: 依赖所有用户故事完成；T024 与 T025 各自修改独立 E2E 文件，可并行更新，最后统一执行 T026 验收。

### Parallel Opportunities

```bash
# Phase 2 并行示例：
Task T004: "packages/engine/src/authoring/snapshot-service.ts 中文初始步骤占位"
Task T005: "apps/desktop/src/renderer/components/workflows/workflow-types.ts 类型与纯函数"
Task T006: "apps/desktop/src/renderer/styles/studio.css 三区画布与主题变量样式"

# Phase 3 (US1) 并行示例：
Task T007: "WorkflowCreateModal.tsx 新建弹窗"
Task T008: "WorkflowCanvasNodes.tsx 自定义节点卡片"
Task T009: "WorkflowInsertableEdge.tsx 带 + 按钮的平滑折线"

# Phase 5–7 独立子组件并行示例（完成 US1 后）：
Task T016: "HandwrittenRootNode & HandwrittenSlotNode"
Task T019: "WorkflowPreviewTab.tsx"
Task T021: "WorkflowImpactTab.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 + User Story 2)

1. 完成 Phase 1（安装 `@xyflow/react` 仅至 `apps/desktop`、补充图标、扩展全高分栏）与 Phase 2（中文默认占位、核心类型/纯函数、主题样式）。
2. 完成 Phase 3（US1：三区工作台 + 交互画布 + 属性侧栏）与 Phase 4（US2：子技能一键选用 + 保存串联绑定 + 多同名显式保护）。
3. 此时分步编排核心闭环已完整可用，可先本地编译并验证核心画布体验。

### Incremental Delivery

4. 叠加 Phase 5（US3：手写模式只读拓扑 + 技能库直达）、Phase 6（US4：SKILL.md 预览复制 + 冲突裁决）与 Phase 7（US5：引用影响 Tab + 深浅主题/960×640 细节打磨）。
5. 最后执行 Phase 8（删除旧 `WorkflowStageBuilder.tsx`、文案去黑话复核、更新并跑通 `e2e-06` 与 `e2e-12`、通过全量 `build` / `check` / `typecheck` / `test`）。
