# Data Model: 桌面端统一自定义下拉选择器（StudioSelect）

**Feature**: `029-unified-select-component` | **Date**: 2026-12-31

本特性为纯渲染层基础组件与视图交互升级，不新增数据库表、不变更 SQLite Schema、不新增或修改任何 IPC 通道与磁盘持久化格式。以下定义渲染层组件的 TypeScript 领域接口、内部映射状态与 15 处调用点元数据模型。

## 1. 核心组件类型模型

### `StudioSelectOption<T extends string = string>`

单个下拉选项的数据描述：

| 字段 | 类型 | 必填 | 约束与说明 |
|------|------|------|------------|
| `value` | `T` | 是 | 选项唯一业务取值；允许 `""`（空值语义），组件内部自动映射为哨兵值以避免 Radix 限制 |
| `label` | `string` | 是 | 选项主展示文本；用于展开列表主行与收起态触发器显示 |
| `description` | `string` | 否 | 可选副标题定位说明；仅在展开菜单的主标题下方以次级弱化样式显示，不进入触发器文本 |
| `disabled` | `boolean` | 否 | 是否禁用该选项（默认 `false`） |

### `StudioSelectVariant`

外观变体枚举：

| 取值 | 目标场景 | 视觉特征 |
|------|----------|----------|
| `"default"` | 常规表单、筛选栏、工作流/设置/应用工具页 | 统一表单边框（`--ag-border-strong`）、表面背景（`--ag-input-bg`）、圆角（`--ag-radius-xs`）、标准内边距 |
| `"topbar"` | 顶栏活动技能库切换（`App.tsx`） | `height: 100%` 撑满外高 `30px` 的 `.ag-topbar__context-group` 胶囊、无独立边框、透明底色、紧凑内边距、`max-width: 170px` 单行省略 |
| `"compact"` | 详情页原位开关作用域、卡片内单项更新策略 | 较紧凑的字号与内边距，适应内联操作行与高密度卡片头部 |

### `StudioSelectProps<T extends string = string>`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `value` | `T` | 是 | 当前受控业务值 |
| `onValueChange` | `(value: T) => void` | 是 | 选项变更回调，回传还原后的业务值（含 `""`） |
| `options` | `readonly StudioSelectOption<T>[]` | 是 | 选项列表（同一列表内 `value` 必须唯一） |
| `aria-label` | `string` | 是 | 语义化无障碍名称，透传至触发器（强制必填以防止漏写无障碍标识） |
| `placeholder` | `string` | 否 | 当未匹配任何选项时的占位文案 |
| `variant` | `StudioSelectVariant` | 否 | 外观变体，默认 `"default"` |
| `mono` | `boolean` | 否 | 是否对触发器与选项主标签应用等宽字体（`.ag-mono`），默认 `false` |
| `disabled` | `boolean` | 否 | 是否禁用整个选择器，默认 `false` |
| `align` | `"start" \| "center" \| "end"` | 否 | 浮层相对触发器的水平对齐方式，默认 `"start"` |
| `title` | `string` | 否 | 触发器原生悬停提示（缺省时自动回退为当前选中项 `label`） |
| `id` | `string` | 否 | 可选 DOM ID |
| `className` | `string` | 否 | 附加至触发器的自定义类名 |
| `style` | `CSSProperties` | 否 | 附加至触发器的布局内联样式（如 `minWidth`、`flex`） |

## 2. 空值与缺省态映射规则（State Transition）

```text
Caller value (T)
  ├── matches option with value === ""  ──► Radix Root value = "__ag_select_empty__"
  │                                          (shows empty option label & checkmark)
  ├── matches option with value !== ""  ──► Radix Root value = value
  │                                          (shows option label & checkmark)
  └── matches NO option in `options`    ──► Radix Root value = ""
                                             (shows `placeholder` gracefully, never throws)

Radix onValueChange (raw: string)
  ├── raw === "__ag_select_empty__"     ──► Caller onValueChange("" as T)
  └── otherwise                         ──► Caller onValueChange(raw as T)
```

## 3. 全应用 15 处下拉选择器映射清单

| # | 所属文件 | 无障碍名称 (`aria-label`) | 变体 (`variant`) | 空值选项 | 副标题说明 | 等宽 (`mono`) |
|---|----------|---------------------------|------------------|----------|------------|---------------|
| 1 | `App.tsx` | `切换当前活动资产库` | `topbar` | 否 | 否 | 否 |
| 2 | `views/LibraryView.tsx` | `选择新建模板` | `default` | 否 | **是（3 模板定位说明）** | 否 |
| 3 | `components/SkillOverviewCard.tsx` | `原位开关目标范围` | `compact` | 否 | 否 | 否 |
| 4 | `views/AgentsView.tsx` | `选择目标受管资产` | `default` | 否 | 否 | 否 |
| 5 | `views/AgentsView.tsx` | `选择安装作用域` | `default` | 否 | 否 | 否 |
| 6 | `views/AgentsView.tsx` | `选择目标项目` | `default` | **是 (`""`)** | 否 | 否 |
| 7 | `views/AgentsView.tsx` | `选择启用模式` | `default` | 否 | 否 | 否 |
| 8 | `views/WorkflowsView.tsx` | `工作流创作模式` | `default` | 否 | 否 | 否 |
| 9 | `views/WorkflowsView.tsx` | `选择当前组合工作流` | `default` | 否 | 否 | 是 |
| 10 | `views/WorkflowsView.tsx` | `绑定候选资产 ${slot.slotKey}` | `default` | 否 | 否 | 是 |
| 11 | `views/WorkflowsView.tsx` | `选择资产查看工作流影响树` | `default` | **是 (`""`)** | 否 | 是 |
| 12 | `components/WorkflowStageBuilder.tsx` | `阶段关联槽位 ${stage.stageId}` | `default` | **是 (`""`)** | 否 | 否 |
| 13 | `views/UpdatesView.tsx` | `全局默认更新策略` | `default` | 否 | 否 | 否 |
| 14 | `views/UpdatesView.tsx` | `更新策略 ${item.skillName}` | `compact` | 否 | 否 | 否 |
| 15 | `views/SettingsView.tsx` | `运行期异步检查周期` | `default` | 否 | 否 | 否 |
