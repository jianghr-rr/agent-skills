# Research & Technical Decisions: 桌面端「工作流」画布式组合编排工作台重构

**Feature**: `030-workflows-canvas-editor` | **Date**: 2026-12-31

## 1. `@xyflow/react` 版本选型与 React 19 / Vite 8 / Electron 45 兼容性

- **Decision**: 仅在 `apps/desktop/package.json` 的 `devDependencies`（或 `dependencies`，与 `@radix-ui/react-select` 同级放在 `devDependencies` 以便 `electron-vite` 打包进 renderer bundle）安装 `@xyflow/react` `^13.1.0`。
- **Rationale**:
  - 经核验 `@xyflow/react@13.1.0` 声明 `peerDependencies: { "react": ">=18", "react-dom": ">=18", "@types/react": ">=18", "@types/react-dom": ">=18" }`，原生支持当前桌面端 `react@^19.3.1`、`vite@^8.4.6`、`typescript@^7.0.2` 与 `electron@^45.8.3`。
  - 桌面端 renderer 由 `electron-vite` 独立打包，将 `@xyflow/react` 严格限定在 `apps/desktop` 内，可 100% 保证 `packages/shared`、`packages/engine`、`packages/cli` 及 `skills/` 零侵入，完全满足宪章原则 II 与技术边界约束。
  - 引入 `@xyflow/react/dist/style.css` 仅在画布组件（如 `WorkflowCanvas.tsx`）或 `WorkflowsView.tsx` 中导入（由于 `WorkflowsView` 已被 `App.tsx` 懒加载 `React.lazy`，画布依赖不会拖慢首屏「概览」页加载）。
- **Alternatives considered**:
  - **纯 SVG/DOM 手写画布**：难以稳定提供平滑缩放/平移、视口自适应居中（`fitView`）、惯性交互、无障碍控制条与平滑折线路径计算，维护成本高。
  - **引入重型自动布局库（`dagre` / `elkjs`）**：当前组合工作流在分步编排模式下为严格的线性有序步骤链（`Trigger -> Stage 1 -> Stage 2 -> ... -> Stage N`），手写模式下为单根节点二层星型拓扑（`SKILL.md -> Slot 1..K`），确定性坐标计算只需不到 30 行纯函数，无需额外引入重型图布局依赖（符合宪章原则 VI KISS/YAGNI）。

## 2. 画布主题与 `--ag-*` Design Tokens 深度融合

- **Decision**: 在 `apps/desktop/src/renderer/styles/studio.css` 中追加工作流画布与侧栏专用样式块（`.ag-wf-*` 及 `.ag-wf-canvas .react-flow` 变量覆写），全部映射至既有 `tokens.css` 的 `--ag-*` CSS 变量，并将 `<ReactFlow colorMode={resolvedTheme} />` 与当前 `html[data-theme]` 同步（或直接以 CSS 变量驱动，无需重复硬编码色值）。
- **Rationale**:
  - `@xyflow/react` 支持通过容器 CSS 自定义属性（`--xy-background-color`、`--xy-edge-stroke`、`--xy-controls-button-background-color`、`--xy-controls-button-color`、`--xy-controls-button-border-color` 等）与 `.react-flow__*` 类名无缝接入现有设计系统。
  - 将点阵 `<Background variant={BackgroundVariant.Dots} gap={20} size={1.25} color="var(--ag-border-strong)" />`、节点卡片（`var(--ag-card)` / `var(--ag-card-elevated)` / `var(--ag-card-border)`）、选中高亮边框（`var(--ag-primary)` + `var(--ag-focus-ring)`）、连接线（`var(--ag-border-strong)` / hover `var(--ag-primary)`）与左下角 `<Controls showInteractive={false} />` 统一绑定 `--ag-*`，可确保用户在顶栏切换深色/浅色/系统主题时瞬时生效、对比度符合 WCAG AA 且零样式冲突。
- **Alternatives considered**:
  - 直接沿用 `@xyflow/react` 默认亮色/暗色内置皮肤：视觉语言与 Skill Studio 的 Antigravity Indigo/Teal 风格割裂，暗色模式边框偏硬。

## 3. 线性步骤编排的节点布局、连线 `+` 插入与拖拽重排机制

- **Decision**: 采用自上而下的居中单列流式布局（固定节点宽度 `288px`，纵向步距 `136px`，顶部为起点触发器节点，下方依次为 `#1 .. #N` 步骤节点，末尾提供「+ 添加步骤」悬浮/底部操作），配合自定义 `InsertableWorkflowEdge`（基于 `getSmoothStepPath` + `<EdgeLabelRenderer />` 在每条连线中点渲染 `+` 插入按钮）及受控拖拽重排（`onNodeDragStop` 根据拖拽后节点 `position.y` 重新计算目标索引并归位）。
- **Rationale**:
  - 纵向流式布局（参考 Dify / Linear 工作流阅读动线）在占主区 60%–65% 宽度（含 960×640 小窗下左侧仅约 360px–420px 可视宽度）时仍可完整展示每张步骤卡片，不会像横向流那样频繁触发左右平移。
  - 起点节点不可拖动（`draggable: false`），所有步骤节点可垂直拖动（`draggable: true`）；用户拖动任意步骤节点松手后，将其最终 `y` 中心点与其他步骤节点的基准 `y` 坐标比较，计算出目标插入下标 `toIdx`，若 `toIdx !== fromIdx` 则调用 `reorderStages(fromIdx, toIdx)` 同步更新 `order`（`1..N`）并自动平滑归位到规范网格坐标，避免画布节点散乱漂移。
  - 同时在右侧属性面板保留「上移」「下移」按钮，确保键盘用户、触控板用户与自动化 E2E 测试均有 100% 确定性的重排路径。
- **Alternatives considered**:
  - **自由二维坐标持久化**：`WorkflowSpec` 协议中不包含 `x/y` 坐标字段（为保持协议零破坏且可移植），强行自由落点会导致刷新后坐标丢失或污染 `workflow.spec.json`。受控自动排布 + 拖拽即重排完美兼顾 Dify 交互手感与线性 `WorkflowSpec` 单一事实来源。

## 4. 子技能一键选用与「保存 + 自动绑定」串联策略

- **Decision**: 在前端维持 `pendingBindings: Record<string, AssetId>` 映射表：
  1. 当用户从技能库下拉中**明确选中某个具体技能（已知 `assetId`）**添加为子技能（无论在起点触发器面板还是在步骤节点「调用的子技能」快捷下拉中），前端立即：
     - 根据 `skillName` 生成合法且不冲突的 `slotKey`（满足 `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`，若已存在则追加 `-2`、`-3`…）；
     - 将该槽位加入 `editSlots`；
     - 在 `pendingBindings[slotKey]` 中记录用户明确选中的 `assetId`。
  2. 当用户通过「高级：手动添加未入库技能」仅填写 `skillName`（未指定具体本机 `assetId`）时，**不写入** `pendingBindings`（严禁静默猜测）。
  3. 当用户点击「保存并编译工作流」（或手写模式「保存依赖配置」）时：
     - 先调用既有 `workflow:saveSpec` 保存 `WorkflowSpec` 或 `HandwrittenWorkflowManifest`；
     - 若保存成功，遍历 `pendingBindings` 中仍在 `editSlots` 内的条目，依次调用既有 `workflow:bindDependency` 完成绑定；
     - 同时检查 `saveSpec` 返回的 `dagReport.slotResolutions`：若存在 `status === "RESOLVED_SINGLE_CANDIDATE"`（本地仅唯一候选、无歧义），引擎侧在 DAG 与启用阶段已视为就绪，前端也可按需保持或自动绑定唯一候选；若存在 `status === "UNBOUND_AMBIGUOUS"`（多同名候选且未在 `pendingBindings` 中明确指定），**绝对不自动绑定**，直接交由用户在右侧面板的候选选择器中显式选择并绑定。
- **Rationale**:
  - 零新增 IPC 通道、零破坏引擎不变量（Constitution II 多同名禁止静默自动绑定 100% 保留）。
  - 彻底消除了常规场景下「添加槽位 → 先保存 → 再点一次显式绑定」的二次割裂操作。
- **Alternatives considered**:
  - 新增后端组合 IPC `workflow:saveAndBind`：虽可一次往返，但会扩大 `packages/shared` 与 `apps/desktop/src/main/ipc/` 契约面，违背「全部现有 `workflow:*` IPC 通道向后兼容且无需改动后端」的极简原则。

## 5. 全高分栏视口与 960×640 最小窗口防溢出设计

- **Decision**: 在 `apps/desktop/src/renderer/App.tsx` 中将原 `isLibrarySplitView` 扩展为同时覆盖 `workflows` 视图（当 `activeLibrary !== null` 时应用 `.ag-viewport--split` 和 `.ag-view-section--fill`），并将 `onOpenAssetInLibrary={handleOpenAssetInLibrary}` 传入 `WorkflowsView`。
- **Rationale**:
  - `@xyflow/react` 依赖父容器具有明确的计算高度（`height: 100%; min-height: 0`）才能正确计算视口与缩放边界。
  - 采用与 `LibraryView` 一致的全高分栏框架：顶部精简工具栏 + Tab 栏固定高度不滚动，下方主体容器 `flex: 1; min-height: 0; overflow: hidden`；在「画布编排」模式下采用 CSS Grid：常规桌面宽度下为 `minmax(0, 1fr) minmax(340px, 380px)`（画布占 ~62%，侧栏约 360px–380px），在 `max-width: 1080px`（含 960×640 窗口，去掉 220px 侧导航后主内容区约 740px）响应式收紧右侧面板宽度为 `minmax(300px, 320px)`，保证画布仍有 `>= 380px` 清晰交互空间且零整页横向溢出；在「SKILL.md 预览」与「引用影响」Tab 下主体容器独立纵向滚动。
- **Alternatives considered**:
  - 给画布写死固定高度（如 `height: 520px`）并让外层整页滚动：在 960×640 下出现双层滚动条且小屏溢出，在大屏下底部留白浪费空间。

## 6. 中文默认占位文案与既有引擎协同

- **Decision**:
  - 在 `packages/engine/src/authoring/snapshot-service.ts` 的新建可视化组合工作流初始阶段生成处，将 `Initial Stage` / `Task context` / `Verified result` / 英文停止条件更新为自然中文占位文案（如 `初始步骤`、`当前任务上下文与用户输入`、`经确认的阶段产物`、`若尚未获得用户明确确认，则停止推进并等待进一步指示。`）。
  - 在桌面端 `apps/desktop/src/renderer/components/workflows/workflow-stage-defaults.ts` 中，新插入步骤同样采用自然中文默认占位（标题 `步骤 N`、目标 `明确本步骤需要完成的核心检查、处理或决策目标`、输入 `上一步骤的输出内容`、输出 `本步骤确认后的交付结果`、停止条件 `若关键条件未满足或尚未获得人工确认，请停止推进并等待指示。`）。
- **Rationale**:
  - 经检索全仓测试，没有任何引擎单元测试硬编码断言旧英文占位文案；同步更新 `snapshot-service.ts` 与前端新增步骤工厂函数，可彻底消除新建工作流初始步骤出现英文占位的遗留问题，且 `renderCompiledWorkflowMarkdown` 输出结构（`### Stage 1: ...`）与 `WorkflowSpecSchema` 校验 100% 兼容。
- **Alternatives considered**:
  - 仅在前端替换新建步骤文案而不改 `snapshot-service.ts`：会导致通过「+ 新建工作流」刚创建出的第一个步骤依然显示 `Initial Stage` / `Task context` / `Verified result`，违反规格 `FR-015` 与 `SC-003`。
