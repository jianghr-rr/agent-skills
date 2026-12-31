# Implementation Plan: 桌面端「工作流」画布式组合编排工作台重构

**Branch**: `030-workflows-canvas-editor` | **Date**: 2026-12-31 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/030-workflows-canvas-editor/spec.md`

## Summary

基于 `@xyflow/react`（仅安装于 `apps/desktop` 桌面渲染层）重构 Skill Studio 桌面端「工作流」页面（`apps/desktop/src/renderer/views/WorkflowsView.tsx`），将原有的纵向长表单堆叠改造为 Dify 风格的「顶部精简工具栏 + 左侧交互式节点画布 + 右侧固定属性配置面板」三区工作台，并将「SKILL.md 预览」与「引用影响」收敛进顶部模式切换标签页。同时支持手写模式只读依赖拓扑图与「前往技能库编辑正文」直达、子技能一键从技能库选用并在保存时自动衔接绑定、全中文去黑话文案与自然中文默认步骤占位，严格保持既有 `WorkflowSpec`、两层嵌套上限、多同名禁止静默绑定、外部手改冲突保护及全部 `workflow:*` IPC 通道 100% 向后兼容。

## Technical Context

**Language/Version**: TypeScript 7.0.2（`strict: true`、`noUncheckedIndexedAccess: true`、`verbatimModuleSyntax: true`）、Node.js >= 22.13、ESM

**Primary Dependencies**: React 19.3.1、Vite 8.4.6、Electron 45.8.3、`@radix-ui/react-select` ^2.5.3、新增 `@xyflow/react` ^13.1.0（严格限定在 `apps/desktop`）；既有内部包 `@skill-studio/shared`、`@skill-studio/engine`（零依赖新增）

**Storage**: 复用既有本地优先存储（用户资产库 `workflow.spec.json` / `skill-workflow.json` / `SKILL.md` 与本地 SQLite 绑定记录），零 Schema 变更

**Testing**: Vitest 5.1.1（核心引擎单测）、Playwright Electron 1.66.1（隔离沙箱桌面端 E2E：`e2e-06-workflows.spec.ts`、`e2e-12-ui-theme-and-workspace.spec.ts`）、Biome 2.6.9

**Target Platform**: Skill Studio 桌面端（macOS / 跨平台 Electron 桌面应用，支持 `>= 960×640` 窗口尺寸及深色/浅色/系统外观主题）

**Project Type**: Local-first desktop application（pnpm monorepo 下的 `apps/desktop` 渲染层重构 + `packages/engine` 初始中文占位微调）

**Performance Goals**: 常规工作流（1–15 个步骤节点）画布渲染与节点切换响应即时无卡顿（< 100ms 交互反馈），懒加载 `WorkflowsView` 不增加应用启动首屏体积

**Constraints**:
- `@xyflow/react` 严禁进入 `packages/shared`、`packages/engine`、`packages/cli` 或 `skills/`；
- 全部现有 `workflow:*` IPC 通道、`WorkflowSpec` / `HandwrittenWorkflowManifest` 协议、两层嵌套拦截、多同名禁止静默绑定及外部手改冲突保护 100% 向后兼容；
- 渲染层全面接入 `tokens.css` 的 `--ag-*` 语义变量，零原生 `<select>`，960×640 下零整页横向溢出；
- 严禁触碰开发者真实 `~/.codex` / `~/.claude` / `~/.agents` / `~/.gemini` 目录。

**Scale/Scope**: 聚焦桌面端「工作流」视图模块化拆分（画布、节点、连线、侧栏、新建弹窗、预览/影响标签页）、配套样式表、应用壳层全高分栏适配、初始步骤中文占位对齐及 2 套 E2E 测试适配。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 宪章原则 | Pre-Design 检查 | Post-Design 复核 |
|---------|----------------|------------------|
| **I. 软件与资产分离、独立资产身份与四层数据归属** | PASS — 本重构仅作用于桌面管理端 UI 与新建初始步骤中文占位，不改变四层数据归属，不触碰 `skills/` 存量目录与 `.agents/skills/`。 | PASS — 设计未新增任何资产存储文件或跨层污染；所有工作流继续使用独立 `AssetId`。 |
| **II. 可移植自包含、依赖解耦与第三方原版只读边界** | PASS — `@xyflow/react` 严格隔离于 `apps/desktop`，标准导出 `SKILL.md` 与 `workflow.spec.json` 零框架耦合；多同名显式绑定、两层嵌套与 DAG 无环规则保持引擎强制校验。 | PASS — `research.md` 与 `data-model.md` 确认自动绑定仅限用户明确选定具体资产（`pendingBindings`），对未指定具体资产的多同名槽位严禁静默猜测；`WorkflowSpec` 不混入画布 `x/y` 坐标。 |
| **III. 规范兼容、三端一致与未核实能力诚实标注** | PASS — 编译出的 `SKILL.md` 维持宿主中立开放规范，不引入单宿主语法；页面同步清理「宿主」「纳管」等黑话。 | PASS — `contracts/workflow-ui-contract.md` 明确了文案去黑话白名单与禁用词清单。 |
| **IV. 无损生命周期、显式变更与受控接管安全底线** | PASS — 外部编辑器手改 `SKILL.md` 冲突检测、差异对比弹窗与 `planDigest` 校验完整保留；手写模式永不覆盖 `SKILL.md`；测试全程在 `StudioSandbox` 隔离目录执行。 | PASS — 外部冲突裁决流在顶部保存与「SKILL.md 预览」刷新两条路径下均受保护；未确认前磁盘文件零写入。 |
| **V. 分层质量保障、外部行为验收边界与真实环境零污染** | PASS — 计划覆盖 Tier 1（`pnpm check`、`pnpm typecheck`、`pnpm test`、`pnpm --filter @skill-studio/desktop build`）与隔离桌面 E2E（`e2e-06`、`e2e-12`），测试仅断言用户可观察状态与文件系统结果。 | PASS — `quickstart.md` 与 `contracts/workflow-ui-contract.md` 均以可访问角色、标签和真实磁盘结果为验收接缝。 |
| **VI. 本地优先、双入口统一引擎与克制演进** | PASS — 无云端/AI 依赖，不重复实现引擎业务规则，不引入多余布局库（如 `dagre`/`elkjs`），复用既有 `StudioSelect` 与 `TechnicalDetailsDisclosure`。 | PASS — 仅引入 `@xyflow/react` 单一必要依赖，前端仅做清晰的状态编排与 IPC 串联。 |

**Gate 结论**: 全部 6 项宪章原则均通过，无任何豁免或违规项。

## Project Structure

### Documentation (this feature)

```text
specs/030-workflows-canvas-editor/
├── plan.md                             # 本实施计划
├── research.md                         # Phase 0 技术选型与架构决策
├── data-model.md                       # Phase 1 渲染状态模型与图派生规则
├── quickstart.md                       # Phase 1 端到端验证指南
├── contracts/
│   └── workflow-ui-contract.md         # Phase 1 IPC/文案/无障碍/主题契约
├── checklists/
│   └── requirements.md                 # 规格质量检查清单
└── tasks.md                            # Phase 2 任务清单（由 /speckit-tasks 生成）
```

### Source Code (repository root)

```text
apps/desktop/
├── package.json                                        # 仅在此处新增 @xyflow/react 依赖
└── src/renderer/
    ├── App.tsx                                         # 将 workflows 纳入全高分栏视口并传递 onOpenAssetInLibrary
    ├── styles/
    │   └── studio.css                                  # 新增 .ag-wf-* 三区工作台与 @xyflow/react --ag-* 主题适配样式
    ├── views/
    │   └── WorkflowsView.tsx                           # 重构为三区工作台编排容器（工具栏 + Tab + 弹窗 + 状态串联）
    └── components/
        ├── StudioIcons.tsx                             # 按需补充少量轻量矢量图标（如 copy / arrow-up / arrow-down / pause / external-link）
        ├── WorkflowStageBuilder.tsx                    # 移除旧纵向长表单组件（确认无其他引用后清理）
        └── workflows/                                  # 工作流画布与侧栏模块化子组件目录
            ├── workflow-types.ts                       # 渲染层视图类型、文案映射与默认中文步骤/slotKey 工具纯函数
            ├── WorkflowCreateModal.tsx                 # 「+ 新建工作流」模态弹窗
            ├── WorkflowCanvas.tsx                      # @xyflow/react 交互画布（分步编排 + 手写只读拓扑、点阵、缩放控制、拖拽重排）
            ├── WorkflowCanvasNodes.tsx                 # 自定义节点（TriggerNode / StageNode / HandwrittenRootNode / HandwrittenSlotNode）
            ├── WorkflowInsertableEdge.tsx              # 自定义平滑折线连线（带中点 + 插入步骤按钮）
            ├── WorkflowInspectorDrawer.tsx             # 右侧固定属性配置面板（Trigger 配置 / Stage 配置 / 手写依赖配置）
            ├── WorkflowPreviewTab.tsx                  # 「SKILL.md 预览」Tab（实时预览、刷新、一键复制、外部漂移提示）
            └── WorkflowImpactTab.tsx                   # 「引用影响」Tab（按需选择底层技能查看直接/间接引用工作流）

packages/engine/
└── src/authoring/
    └── snapshot-service.ts                             # 新建可视化工作流初始步骤默认占位改为自然中文

tests/studio-e2e/
├── e2e-06-workflows.spec.ts                            # 同步适配三区画布工作台（弹窗创建、一键选用、连线插入、重排、手写拓扑、预览复制、多同名绑定、三层拦截、冲突裁决）
└── e2e-12-ui-theme-and-workspace.spec.ts               # 同步适配「引用影响」Tab 路径并补充工作流画布深浅主题及 960×640 零溢出核验
```

**Structure Decision**: 沿用既有 `apps/desktop/src/renderer/` 目录组织，将原近千行单文件 `WorkflowsView.tsx` + `WorkflowStageBuilder.tsx` 拆分为 `components/workflows/` 下职责单一的高内聚模块（画布、节点、连线、侧栏、新建弹窗、预览 Tab、影响 Tab 与纯函数工具），既降低单文件复杂度，又方便维护与按需懒加载。唯一触及引擎层的变更为 `packages/engine/src/authoring/snapshot-service.ts` 中 4 行初始中文占位文案，零 Schema/接口改动。

## Key Design Details & Risk Mitigations

1. **React Flow 节点/连线渲染稳定性**：
   - 将 `nodeTypes` 与 `edgeTypes` 定义为模块级静态常量对象（`const NODE_TYPES = ...`、`const EDGE_TYPES = ...`），避免 React 重渲染时触发 React Flow 节点重建闪烁。
   - 在工作流切换或步骤数变化后合理触发 `fitView({ padding: 0.22, maxZoom: 1, duration: 180 })`（通过内部子组件调用 `useReactFlow()`），保证不同屏幕尺寸下节点始终居中可读。
   - 为避免 Playwright/自动化点击节点或连线中点按钮被 React Flow 拖拽拦截，自定义节点与连线按钮使用标准语义 `<button>` 并加上 `nodrag nopan` 类名，确保点击即响应。
2. **多同名候选保护与一键选用共存**：
   - 在起点节点「从技能库选择子技能」和步骤节点「调用的子技能」下拉中，每个选项按具体 `assetId` 展示（含技能名与区分来源的简洁描述，重名时清晰标出来源差异），用户点选后记录 `pendingBindings[slotKey] = asset.assetId`；保存工作流后自动调用 `workflow:bindDependency`。
   - 若用户通过「高级：手动添加未入库技能」只填 `skillName`（如 E2E-06 中测试本地有两个同名 `code-reviewer` 的场景），不写入 `pendingBindings`，保存后引擎精确返回 `UNBOUND_AMBIGUOUS`，界面以黄色状态提示「多个同名技能，请手动选择版本」并提供候选选择器与「确认使用此版本」按钮，100% 守住安全红线。
3. **E2E-12c 兼容性保障**：
   - `e2e-12-ui-theme-and-workspace.spec.ts` 第 6 步会在「工作流」页验证「引用影响」下拉的空值哨兵往返（选择 `alpha-skill` 再重置回 `""`）。重构后该下拉收纳在顶部「引用影响」Tab 内，因此 `e2e-12` 只需先点击「引用影响」Tab 即可完成相同验证，同时新增工作流页面在 960×640 及深浅主题下的画布零溢出与色值检查。
4. **旧组件清理**：
   - 先全局检索 `WorkflowStageBuilder` 引用，确认仅被 `WorkflowsView.tsx` 使用后移除，避免死代码残留。

## Complexity Tracking

*无宪章违规项，无需填写豁免记录。*
