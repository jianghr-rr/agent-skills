# Research: 桌面端轻量基础组件层与统一自定义下拉选择器

**Feature**: `029-unified-select-component` | **Date**: 2026-12-31

## Decision 1: 选用 `@radix-ui/react-select` 作为无样式交互与定位原语

- **Decision**: 仅向 `@skill-studio/desktop` 按需引入单个无样式原语包 `@radix-ui/react-select`，封装至 `apps/desktop/src/renderer/components/ui/StudioSelect.tsx`，并与既有 `tokens.css` / `studio.css` 语义变量体系结合。
- **Rationale**:
  - 原生解决 Portal 渲染（突破父容器 `overflow: hidden` / 滚动裁切）、Floating UI 碰撞检测与自动翻转（贴近窗口底部自动向上展开）、WAI-ARIA Listbox/Combobox 角色、键盘导航（`↑`/`↓`/`Enter`/`Space`/`Esc`/首字母检索）、焦点归还与屏幕阅读器兼容。
  - 无内置强制样式（Headless），零样式冲突，100% 复用 `tokens.css` 的 `--ag-*` 深浅双主题变量。
  - 与桌面端 React 19（`19.3.1`）及 Vite 打包流程兼容，打包产物全部离线内置于 `apps/desktop/out/renderer/`，不引入任何云端资源，也不污染任何 `skills/*` 技能包运行时依赖。
- **Alternatives considered**:
  - **纯手写自定义 Popover + Listbox**：需自行维护碰撞翻转算法、滚轮锁、焦点陷阱、Typeahead 与复杂 ARIA 语义，易在 Electron 窗口边界与嵌套滚动中产生隐蔽回归，维护成本高。
  - **引入全套第三方组件库（Ant Design / MUI / Tailwind + shadcn 全家桶）**：包体积与心智负担过重，引入第二套设计系统，违背宪章原则 VI「克制选型」与需求明确禁止重型第三方 UI 框架的约束。

## Decision 2: 空值（`""`）选项的内部哨兵透明映射机制

- **Decision**: 在 `<StudioSelect />` 内部维护哨兵常量 `EMPTY_VALUE_SENTINEL = "__ag_select_empty__"`，对调用方完全透明地映射 `value === ""` 的可选项；当当前受控 `value` 暂时不在 `options` 中（例如异步加载中或关联项刚被移除）时，自动回退为未选态并展示 `placeholder`。
- **Rationale**:
  - `@radix-ui/react-select` 严格禁止 `<Select.Item value="">`（Radix 内部以空字符串表示清除选中以显示占位符），否则会在运行期抛出异常。
  - 经盘点，桌面端 15 处 `<select>` 中有 3 处存在合法的 `value=""` 选项：
    1. `AgentsView.tsx`「选择目标项目」：`-- 请选择下方已添加的项目 --`
    2. `WorkflowStageBuilder.tsx`「阶段关联槽位」：`（不调用外部子 Skill 槽位）`
    3. `WorkflowsView.tsx`「选择资产查看工作流影响树」：`（请选择资产查看引用方）`
  - 内部透明映射使得业务层无需改造任何既有空字符串状态模型，同时允许用户在选定具体值后重新切回空选项。
- **Alternatives considered**:
  - **要求 3 个调用方逐一改用自定义魔术字符串（如 `"__none__"`）**：把第三方原语实现细节泄漏到业务状态与表单提交逻辑中，容易遗漏空值判断导致回归。

## Decision 3: Portal 主题变量继承、层级管理与 Electron 拖拽区隔离

- **Decision**:
  - 使用 `<Select.Portal>` 将下拉浮层挂载到 `document.body`；
  - 为 `.ag-select-content` 设置 `z-index: 120`（高于 `.ag-modal-backdrop` 的 `z-index: 80`）；
  - 使用 `position="popper"`、`sideOffset={4}`、`collisionPadding={8}`，并通过 `--radix-select-trigger-width` 与 `--radix-select-content-available-height` 约束浮层宽度与最大高度；
  - 为 `.ag-select-trigger` 与 `.ag-select-content` 显式声明 `-webkit-app-region: no-drag;`。
- **Rationale**:
  - 桌面端深浅双主题变量定义在 `:root[data-theme="dark"]` 与 `:root[data-theme="light"]`（`tokens.css`），因此 Portal 挂载到 `document.body` 后自动继承全部 `--ag-*` 主题变量，无需额外传递主题上下文。
  - 高于弹窗遮罩层的 `z-index` 确保未来即使在模态框中使用 `<StudioSelect />` 也不会被遮挡。
  - 显式声明 `no-drag` 可彻底规避 macOS 无边框顶栏拖拽区吞掉鼠标点击事件的问题。
- **Alternatives considered**:
  - **在局部容器内不使用 Portal 绝对定位**：会被 `.ag-topbar__context-group { overflow: hidden }`、卡片容器或主内容滚动区裁切，无法满足 FR-005。

## Decision 4: 选项副标题仅在浮层展开时展示，收起态触发器保持单行紧凑

- **Decision**: 在 `<Select.Item>` 内部将主标签放入 `<Select.ItemText>{option.label}</Select.ItemText>`，而将可选副标题 `<span className="ag-select-item__desc">{option.description}</span>` 置于 `<Select.ItemText>` 之外的同级节点；触发器 `<Select.Trigger>` 内使用 `<Select.Value>` 配合 `text-overflow: ellipsis; white-space: nowrap; overflow: hidden;`。
- **Rationale**:
  - Radix Select 仅将 `<Select.ItemText>` 内部文本同步渲染至 `<Select.Value>`，因此展开菜单可展示「主标题 + 次级定位副标题」（例如技能库新建 3 种模板），而收起后触发框天然仅显示单行主标题，不会撑高表单行。
- **Alternatives considered**:
  - **将副标题拼进主标签并靠 CSS 隐藏**：会导致无障碍标签冗长且在触发框宽度受限时截断主标题。

## Decision 5: 语义化无障碍名称与 Biome `noLabelWithoutControl` 兼容策略

- **Decision**:
  - 所有 15 处 `<StudioSelect />` 均直接透传原有 `aria-label` 至 `<Select.Trigger>`（原生渲染为 `<button role="combobox">`）；
  - 将原本包裹 `<select>` 的容器标签（`<label className="ag-field">`、`<label className="ag-row">`、`<label className="ag-topbar__lib-picker">`）调整为语义中性的 `<div>`（保留原类名与布局样式）。
- **Rationale**:
  - 项目 `biome.json` 启用 `preset: "recommended"`，其中 `lint/a11y/noLabelWithoutControl` 静态规则无法穿透自定义 React 组件识别内部 `<button>`，包裹 `<label>` 会触发 lint 报错；
  - 改为 `<div>` 容器并把 `aria-label` 直接落在 `Select.Trigger` 上，既满足 Biome 零告警，又避免外层可见文案（如“选择要设置的技能”）与 `aria-label`（“选择目标受管资产”）产生重复标签绑定冲突，确保屏幕阅读器与 Playwright `getByLabel(...)` / `getByRole("combobox", { name: ... })` 100% 精准定位。
- **Alternatives considered**:
  - **局部添加 `biome-ignore` 注释压制告警**：治标不治本，且在 9 处视图散落大量抑制注释降低代码整洁度。

## Decision 6: Playwright Electron E2E 统一选择器辅助函数与既有测试对齐

- **Decision**: 在 `tests/helpers/studio-e2e-select.ts` 提供轻量 E2E 交互辅助函数 `selectStudioOption`，基于标准 ARIA 角色定位触发器（`getByRole("combobox", { name })`）并在展开的浮层中支持按可见标签（`getByRole("option", { name })`）或按语义选项标识属性（`[role="option"][data-option-value="..."]`）点选目标项；同步更新全部 7 个使用 `.selectOption()` 的既有 E2E 文件，并在 `e2e-12-ui-theme-and-workspace.spec.ts` 新增自定义下拉框专项验收用例。
- **Rationale**:
  - Playwright 的 `.selectOption()` 仅支持原生 `<select>` DOM 元素，替换为 Radix Select 后必须走真实用户点击打开浮层并点击选项的端到端路径。
  - 在 `<Select.Item>` 上保留 `data-option-value={option.value}` 语义属性（非 CSS 类名、非私有实现），可让原本按 `assetId` / `libraryId` 精确区分同名技能的既有 E2E 场景保持简洁确定，同时真实执行「点击打开菜单 → 定位可见 option → 点击关闭菜单」的完整用户外部交互。
  - 同步修正 `e2e-01-07-library-knowledge.spec.ts` 与 `e2e-13-foundations-v2.spec.ts` 中两处遗留的旧顶栏后缀标签 `" (本地文件夹)"`，使其与现行顶栏简洁库名保持一致。
- **Alternatives considered**:
  - **在组件中隐藏一个同步的原生 `<select>` 专供旧测试调用**：破坏真实用户交互验证原则（违背宪章原则 V「外部行为验收边界」），且会引入多余 DOM 与无障碍重复控件。
