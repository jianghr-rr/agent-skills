# UI Interaction, Accessibility & Compatibility Contract: 桌面端「工作流」画布式工作台

**Feature**: `030-workflows-canvas-editor` | **Date**: 2026-12-31

## 1. IPC 通道向后兼容契约（零破坏）

`WorkflowsView` 及子组件**仅调用**以下既有 IPC 通道，不新增、不修改、不删除任何主进程 IPC 签名或 Zod Schema：

| IPC 通道 | 用途 | 备注 |
|----------|------|------|
| `asset:list` | 拉取当前活动技能库未归档资产（含所有组合工作流与可选子技能） | 既有 |
| `asset:createNative` | 在「新建工作流」弹窗中创建分步编排或手写文档组合工作流 | 既有 |
| `workflow:getSpec` | 加载工作流文档、分步编排配置、手写依赖清单与外部漂移状态 | 既有 |
| `workflow:getDependencyGraph` | 加载依赖解析状态（绿/黄/红）、嵌套层级与结构问题 | 既有 |
| `workflow:previewCompiled` | 生成实时 `SKILL.md` 编译预览与外部手改差异 | 既有 |
| `workflow:saveSpec` | 保存分步编排并编译 `SKILL.md`，或保存手写依赖清单（保留 `SKILL.md`） | 既有 |
| `workflow:bindDependency` | 显式绑定子技能槽位到指定本机 `targetAssetId`（单选保存串联 & 多同名手动选择） | 既有 |
| `workflow:resolveExternalConflict` | 裁决外部编辑器手改冲突（`adopt-external-handwritten` / `regenerate-from-spec`） | 既有 |
| `workflow:getImpact` | 按需查询某技能或子工作流的直接/间接引用工作流 | 既有 |

## 2. 组件接口契约（`WorkflowsViewProps`）

```ts
export interface WorkflowsViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onDataMutated: () => Promise<void>;
  readonly onNavigateToAgents: (assetId?: AssetId) => void;
  readonly onOpenAssetInLibrary?: (assetId: AssetId) => void;
}
```

- `App.tsx` 传入 `onOpenAssetInLibrary={handleOpenAssetInLibrary}`，使手写模式点击「前往技能库编辑正文」时能精确跳转至「技能库」并选中对应工作流。

## 3. 文案去黑话契约（Forbidden vs. Approved Copy）

### 严禁在用户常规可见 UI 中出现的术语（含主标签、状态徽章、按钮、占位文案）

- `宿主`、`纳管`
- `workflow.spec.json 权威`、`SKILL.md 权威`
- `Frontmatter description`
- `Human Confirmation Gate`
- `DAG 校验`
- `slotKey`（不得作为主表单标签或主展示文案暴露；内部槽位标识仅作为辅助元数据出现在「技术详情」或无障碍/数据属性中）
- `UNBOUND_AMBIGUOUS`、`RESOLVED_BOUND`、`MISSING_DEPENDENCY` 等英文枚举原样暴露为主文案
- `Initial Stage`、`Task context`、`Verified result`、`Stage 2`、`Stop and wait if required user confirmation...` 等英文默认占位

### 规范中文用户文案映射

| 概念 | 规范中文文案 |
|------|-------------|
| 创作模式 `visual` | `分步编排` |
| 创作模式 `handwritten` | `手写文档` |
| 顶部状态：全部就绪 | `依赖就绪` |
| 顶部状态：存在待选择/缺失/冲突 | `有待处理依赖` |
| 顶部状态：外部漂移 | `外部文件有变更` |
| 主保存按钮（分步编排） | `保存并编译工作流` |
| 主保存按钮（手写文档） | `保存依赖配置` |
| 前往开启按钮 | `前往应用工具开启` |
| 顶部三标签页 | `画布编排` / `SKILL.md 预览` / `引用影响` |
| 依赖状态 `RESOLVED_BOUND` | `已选定版本` |
| 依赖状态 `RESOLVED_SINGLE_CANDIDATE` | `已自动匹配` |
| 依赖状态 `UNBOUND_AMBIGUOUS` | `多个同名技能，请手动选择版本` |
| 依赖状态 `MISSING_DEPENDENCY` | `技能库中暂未收录` |
| 依赖状态 `BROKEN_BINDING` | `所选版本已失效，请重新选择` |
| 人工确认门禁标记 | `⏸ 人工确认` |
| 手动添加未入库依赖折叠区 | `高级：手动添加未入库技能` |
| 技术元数据折叠区 | `查看技术详情`（收纳：工作流编号、源码目录、校验摘要、组合层级、依赖校验结论） |

## 4. 无障碍与可测试交互契约（Roles / Labels / TestIDs）

为保证键盘可用性与端到端测试（`E2E-06`、`E2E-12`）稳定面向外部行为断言，界面约定以下语义标识：

| 区域 / 控件 | Role / Accessible Name / TestID |
|------------|----------------------------------|
| 顶部工作流切换器 | `combobox`, `aria-label="选择当前工作流"`（复用 `StudioSelect`） |
| 顶部新建触发按钮 | `button`, name: `+ 新建工作流`（空状态亦提供 `+ 新建第一个工作流`） |
| 新建工作流弹窗 | `dialog`, `aria-label="新建组合工作流"`（内含 `新工作流名称`、`工作流创作模式`、`新工作流描述`、提交按钮 `创建工作流`） |
| 顶部模式标签栏 | `tablist`（`aria-label="工作流视图切换"`）含 `tab`: `画布编排`、`SKILL.md 预览`、`引用影响` |
| 主画布容器 | `data-testid="workflow-canvas"`（`aria-label="工作流画布"`） |
| 起点触发器节点 | `data-testid="workflow-node-trigger"`（点击可选中） |
| 执行步骤节点 | `data-testid="workflow-node-stage-<stageId>"`（卡片内不含任何 `input`/`textarea`/`select`） |
| 连线 `+` 插入按钮 | `button`, `aria-label="在第 <N> 步前插入步骤"` / `aria-label="在步骤 <order> 后插入步骤"` |
| 画布添加步骤按钮 | `button`, name: `+ 添加步骤` |
| 右侧属性配置面板 | `complementary`, `aria-label="节点属性配置"`（`data-testid="workflow-inspector"`） |
| 起点面板：描述输入 | `textarea` / `input`, `aria-label="工作流触发描述"` |
| 起点面板：从技能库选择添加 | `combobox`, `aria-label="从技能库选择子技能"`（`StudioSelect`）+ `button` `添加子技能`（或选中即一键添加） |
| 起点面板：高级手动添加折叠区 | `button` (`aria-expanded`), `高级：手动添加未入库技能`；展开后含 `未入库技能名称`、`推荐来源地址（可选）`、`添加到依赖清单` |
| 子技能条目 | `region`, `aria-label="子技能 <skillName>"`（多同名时含 `combobox` `aria-label="选择 <skillName> 的版本"` 与确认绑定按钮 `确认使用此版本`） |
| 步骤面板字段 | `步骤标题`、`调用的子技能`（`StudioSelect`）、`本步目标`、`需要人工确认`（checkbox）、渐进折叠区内的 `阶段输入`、`交接输出`、`停止条件`；排序删除按钮 `上移步骤`、`下移步骤`、`删除步骤` |
| SKILL.md 预览区 | `region`, `aria-label="标准 SKILL.md 预览"`，含按钮 `刷新预览`、`复制内容` |
| 外部冲突裁决弹窗 | `dialog`, `aria-label="外部编辑器修改冲突裁决"`，保留 3 个显式操作按钮 |
| 引用影响分析区 | `region`, `aria-label="引用影响分析"`，内含 `combobox` `aria-label="选择技能查看引用影响"`（复用 `StudioSelect`，支持 `""` 哨兵重置） |

## 5. 主题与布局契约

- 所有下拉框 MUST 使用 `StudioSelect`，页面中原生 `<select>` 数量 MUST 始终为 `0`。
- 画布背景、点阵、节点卡片、连线、控制条、标签页与右侧面板均由 `tokens.css` 的 `--ag-*` 语义变量驱动，自动同步 `html[data-theme="dark" | "light"]`。
- 在 `960×640` 最小窗口尺寸下，`document.documentElement.scrollWidth <= window.innerWidth` 且 `window.scrollY === 0`。
