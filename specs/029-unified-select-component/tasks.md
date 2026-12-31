# Tasks: 桌面端轻量基础组件层与统一自定义下拉选择器（Unified Select Component）

**Input**: Design documents from `/specs/029-unified-select-component/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/studio-select-ui.md`, `quickstart.md`

**Tests**: 需求明确要求同步更新依赖原生 `selectOption()` 的 Playwright Electron E2E 测试用例，并补充自定义下拉框专项 E2E 验收；所有测试任务已纳入对应用户故事与最终验证阶段。

**Organization**: 按 `spec.md` 中的 4 个 User Story 优先级分组组织，确保基础组件层一次性夯实，随后各视图按故事并行落地并独立可验证。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（涉及不同文件、无未完成前置依赖）
- **[Story]**: 所属用户故事（`[US1]`、`[US2]`、`[US3]`、`[US4]`）
- 每条任务均给出精确仓库相对文件路径

---

## Phase 1: Setup（依赖引入与矢量图标扩展）

**Purpose**: 引入单个无样式 Radix 原语依赖，并补齐自定义下拉选择器所需的统一矢量图标

- [X] T001 在 `apps/desktop/package.json` 按需添加轻量无样式原语 `@radix-ui/react-select`（安装至桌面端 `devDependencies` 以随 Vite 离线打包进渲染产物，不引入重型 UI 框架、不影响 `skills/*` 包）并同步更新 `pnpm-lock.yaml`
- [X] T002 [P] 在 `apps/desktop/src/renderer/components/StudioIcons.tsx` 新增 `"chevron-down"` 与 `"check"` 两个 `StudioIconName` 枚举及 SVG 路径（保持 `strokeWidth={1.75}` 与圆角笔触风格一致）

---

## Phase 2: Foundational（轻量基础组件层与双主题样式基础）

**Purpose**: 封装统一的 `<StudioSelect />` 组件、深浅双主题样式与 E2E 交互辅助工具；完成本阶段前不开始各业务视图替换

**⚠️ CRITICAL**: 所有用户故事均依赖本阶段完成

- [X] T003 在 `apps/desktop/src/renderer/components/ui/StudioSelect.tsx` 实现统一自定义下拉选择器 `<StudioSelect />`：导出 `StudioSelectOption<T>`（`value`, `label`, 可选 `description`, 可选 `disabled`）、`StudioSelectVariant`（`"default" | "topbar" | "compact"`）与 `StudioSelectProps<T>`（必填 `aria-label`、`value`、`onValueChange`、`options`，可选 `placeholder`、`variant`、`mono`、`disabled`、`align`、`title`、`id`、`className`、`style`）；内置空值哨兵映射（`EMPTY_VALUE_SENTINEL = "__ag_select_empty__"`）透明支持 `value === ""` 可选项与缺失受控值安全回退 `placeholder`；采用 `Select.Portal` + `Select.Content`（`position="popper"`, `sideOffset={4}`, `collisionPadding={8}`）；在 `Select.Item` 内将主标题置于 `Select.ItemText`、可选 `description` 置于同级副标题节点，并附带 `data-option-value={option.value}` 与右侧 `check` 对勾图标；触发器启用单行省略截断、自动回退 `title` 与 `chevron-down` 矢量箭头
- [X] T004 [P] 在 `apps/desktop/src/renderer/components/ui/index.ts` 创建轻量基础组件层统一导出入口，重导出 `StudioSelect` 及其全部公开类型
- [X] T005 [P] 在 `apps/desktop/src/renderer/styles/studio.css` 编写 `<StudioSelect />` 完整样式体系（100% 消费 `apps/desktop/src/renderer/styles/tokens.css` 深浅双主题变量）：触发器基础态与 3 种变体（`--default`、`--topbar` 采用 `height: 100%` 无边框透明底色 `max-width: 170px` 以自然撑满外高 `30px` 的 `.ag-topbar__context-group` 胶囊、`--compact`）、`.ag-select-trigger__value` 单行省略截断、`.ag-select-trigger__chevron` 展开 180° 旋转、`.ag-select-content` 浮层（`z-index: 120`、层次阴影边框、`min-width: var(--radix-select-trigger-width)`、`max-width: min(440px, calc(100vw - 24px))`、`-webkit-app-region: no-drag`）、`.ag-select-viewport`（`max-height: min(320px, var(--radix-select-content-available-height, 320px))` 内部滚动）、`.ag-select-item`（`[data-highlighted]`、`[data-state="checked"]` 高亮与对勾、`.ag-select-item__desc` 副标题、`[data-disabled]`）及 `@media (prefers-reduced-motion: reduce)` 降动效规则
- [X] T006 [P] 在 `tests/helpers/studio-e2e-select.ts` 实现 Playwright 自定义下拉选择器通用辅助函数 `selectStudioOption(page, triggerLabel, target)`，通过 `getByRole("combobox", { name: triggerLabel })` 展开浮层并支持按精确业务值（`[role="option"][data-option-value="..."]`）、精确标签（`{ label }`）或模糊包含标签（`{ labelContains }`）点击选项并等待 `listbox` 收起

**Checkpoint**: 轻量基础组件层、双主题样式与 E2E 辅助工具就绪，可并行开展全应用 15 处下拉框替换

---

## Phase 3: User Story 1 - 全应用统一风格、双主题适配与双外观变体的下拉选择体验 (Priority: P1) 🎯 MVP

**Goal**: 率先将顶栏（30px 紧凑无边框变体）、技能详情卡片（紧凑内联变体）与设置页（标准变体）替换为 `<StudioSelect />`，验证 3 种外观变体在深浅双主题下的视觉一致性与超长文本省略保护

**Independent Test**: 切换深色/浅色/系统主题并分别检查顶栏技能库切换（30px 高度对齐、长库名省略截断）、技能详情原位一键开关目标范围（紧凑变体）与设置页异步检查周期（标准变体），均正常展示自定义箭头、阴影浮层与选中对勾

- [X] T007 [P] [US1] 在 `apps/desktop/src/renderer/App.tsx` 将顶栏活动技能库 `<select>`（第 1/15 处，`aria-label="切换当前活动资产库"`）替换为 `<StudioSelect variant="topbar" title={...} />`，将外层 `<label className="ag-topbar__lib-picker">` 改为 `<div className="ag-topbar__lib-picker">` 并把包含完整技能库名称与 `rootPath` 的 `title` 直接透传给 `<StudioSelect />`（避免内层默认短 `title` 遮蔽路径提示）
- [X] T008 [P] [US1] 在 `apps/desktop/src/renderer/components/SkillOverviewCard.tsx` 将原位一键开关目标范围 `<select>`（第 3/15 处，`aria-label="原位开关目标范围"`）替换为 `<StudioSelect variant="compact" />`
- [X] T009 [P] [US1] 在 `apps/desktop/src/renderer/views/SettingsView.tsx` 将运行期异步检查周期 `<select>`（第 15/15 处，`aria-label="运行期异步检查周期"`）替换为 `<StudioSelect variant="default" />`，并将外层 `<label className="ag-field">` 调整为 `<div className="ag-field">` 以兼容 Biome `noLabelWithoutControl`

**Checkpoint**: 3 种核心视觉变体（`topbar` / `compact` / `default`）已在真实页面完成接入并可独立核验

---

## Phase 4: User Story 2 - 防裁切浮层、贴边自动翻转与完整键盘无障碍导航 (Priority: P1)

**Goal**: 完成位于卡片内部、滚动容器内、视口底部边缘及含空值语义的其余 11 处业务下拉框替换（更新中心 2 处、应用工具 4 处、工作流及阶段编排 5 处），确保全部场景防裁切、自动翻转、空值可重选且完整支持键盘与 ARIA 访问

**Independent Test**: 在更新中心底部卡片点击单项更新策略验证向上翻转防遮挡；在应用工具页与工作流页验证空值占位选项（目标项目、阶段关联槽位、影响分析资产）可自由切回空值，且全程可用纯键盘完成选择与取消

- [X] T010 [P] [US2] 在 `apps/desktop/src/renderer/views/UpdatesView.tsx` 替换更新中心全部 2 处 `<select>`（第 13/15 处 `aria-label="全局默认更新策略"` 使用 `variant="default"`；第 14/15 处 `aria-label="更新策略 ${item.skillName}"` 使用 `variant="compact"`），并将外层 `<label className="ag-row">` 调整为 `<div className="ag-row">`
- [X] T011 [P] [US2] 在 `apps/desktop/src/renderer/views/AgentsView.tsx` 替换应用工具页全部 4 处 `<select>`（第 4/15 处 `aria-label="选择目标受管资产"`、第 5/15 处 `aria-label="选择安装作用域"`、第 6/15 处含 `value=""` 空选项的 `aria-label="选择目标项目"`、第 7/15 处 `aria-label="选择启用模式"`）为 `<StudioSelect variant="default" />`，并将外层 `<label className="ag-field">` 调整为 `<div className="ag-field">`
- [X] T012 [P] [US2] 在 `apps/desktop/src/renderer/components/WorkflowStageBuilder.tsx` 替换工作流阶段关联依赖槽位 `<select>`（第 12/15 处，含 `value=""` 空选项「（不调用外部子 Skill 槽位）」，`aria-label="阶段关联槽位 ${stage.stageId}"`）为 `<StudioSelect variant="default" />`，并将外层 `<label className="ag-field">` 调整为 `<div className="ag-field">`
- [X] T013 [P] [US2] 在 `apps/desktop/src/renderer/views/WorkflowsView.tsx` 替换工作流页全部 4 处 `<select>`（第 8/15 处 `aria-label="工作流创作模式"`、第 9/15 处 `aria-label="选择当前组合工作流"` 启用 `mono`、第 10/15 处 `aria-label="绑定候选资产 ${slot.slotKey}"` 启用 `mono`、第 11/15 处含 `value=""` 空选项的 `aria-label="选择资产查看工作流影响树"` 启用 `mono`）为 `<StudioSelect variant="default" />`，并将外层 `<label className="ag-row">` 调整为 `<div className="ag-row">`

**Checkpoint**: 全部复杂滚动/底部边缘/动态列表/空值语义下拉框已完成迁移并可独立测试

---

## Phase 5: User Story 3 - 可选选项副标题说明，提升复杂决策场景可读性 (Priority: P2)

**Goal**: 替换技能库新建自研技能模板选择框（第 2/15 处），为 3 种模板接入定位副标题说明，验证展开展示副标题、收起仅显示单行主标题的完整体验

**Independent Test**: 在「技能库」页打开新建自研资产表单并点击「选择新建模板」，验证展开菜单清晰展示 3 个模板的主标题与定位副标题；选中任一项后触发框仅单行显示主标题且不撑高表单行

- [X] T014 [US3] 在 `apps/desktop/src/renderer/views/LibraryView.tsx` 将新建自研资产模板 `<select>`（第 2/15 处，`aria-label="选择新建模板"`）替换为 `<StudioSelect variant="default" />`，并按 `specs/029-unified-select-component/contracts/studio-select-ui.md` 为 `guidance`（仅含 SKILL.md 流程与规范）、`scaffold`（附带参考资料与模板资产目录）、`automation`（附带自包含 Node ESM 脚本骨架）配置定位 `description` 副标题

**Checkpoint**: 全应用 15/15 处原生 `<select>` 全部完成替换

---

## Phase 6: User Story 4 - 全量 15 处收敛与 Playwright Electron E2E 测试适配零回归 (Priority: P2)

**Goal**: 将全部 7 个依赖 `.selectOption()` 的既有 Playwright Electron E2E 测试套件平滑迁移至 `selectStudioOption`，并补充 `<StudioSelect />` 视觉、主题、副标题与键盘无障碍专项 E2E 用例

**Independent Test**: 运行全量 Playwright Electron E2E 测试套件，全部历史业务用例与新增 `<StudioSelect />` 专项用例 100% 通过

- [X] T015 [P] [US4] 更新 `tests/studio-e2e/e2e-01-07-library-knowledge.spec.ts` 与 `tests/studio-e2e/e2e-11-git-helper.spec.ts`，将顶栏技能库切换 `.selectOption(...)` 替换为 `selectStudioOption`（同步修正 `e2e-01-07` 中旧标签 `"备用第二技能库 (本地文件夹)"` 为 `"备用第二技能库"`）
- [X] T016 [P] [US4] 更新 `tests/studio-e2e/e2e-02-sources-lifecycle.spec.ts`、`tests/studio-e2e/e2e-05-native-snapshots.spec.ts` 与 `tests/studio-e2e/e2e-08-09-backup-cli-parity.spec.ts`，将应用工具页所有 `.selectOption(...)` 调用替换为 `selectStudioOption`
- [X] T017 [P] [US4] 更新 `tests/studio-e2e/e2e-06-workflows.spec.ts`，将全部 11 处工作流与阶段编排 `.selectOption(...)` 及 `.locator("option")` 查询替换为 `selectStudioOption`（按精确值或 `{ labelContains }` 点选）
- [X] T018 [P] [US4] 更新 `tests/studio-e2e/e2e-13-foundations-v2.spec.ts`，将新建模板、应用工具与顶栏技能库切换 `.selectOption(...)` 替换为 `selectStudioOption`（同步修正旧标签 `"接收分享测试库 (本地文件夹)"` 为 `"接收分享测试库"`）
- [X] T019 [US4] 在 `tests/studio-e2e/e2e-12-ui-theme-and-workspace.spec.ts` 新增 `<StudioSelect />` 专项 E2E 验收用例（`E2E-12c`）：验证页面零原生 `<select>` 残留、顶栏上下文胶囊（含技能库选择器）与相邻主题切换/刷新控件精确 `30px` 外高对齐且内部无裁切、技能库新建模板展开展示 3 项副标题且收起仅显示主标题、Portal 浮层 `boundingBox` 完整位于视口边界内且不被父容器裁切、深浅主题切换下浮层可见同步、含空值语义下拉框（如工作流影响树或应用工具目标项目）选中具体项后可重新切回空值，以及完整键盘导航（`Enter` 展开 → `ArrowDown` → `Enter` 确认与 `Escape` 取消并还原焦点至触发器）

**Checkpoint**: 全部 E2E 套件已完成自定义下拉框交互适配与专项覆盖

---

## Phase 7: Polish & Cross-Cutting Concerns（清理收尾与全量质量门禁）

**Purpose**: 清理已废弃的原生 `<select>` 残留样式，执行全仓静态校验、类型检查、单测、构建与端到端回归验收

- [X] T020 清理 `apps/desktop/src/renderer/styles/studio.css` 中不再使用的旧原生 `.ag-select` 与 `.ag-topbar__lib-select` 样式规则，并核验 `apps/desktop/src/renderer/` 内原生 `<select` 残留数量为 `0`
- [X] T021 运行全仓质量门禁 `pnpm verify`（`biome check` → `tsc` 双向类型检查 → `vitest run` → `pnpm build` → `validate --strict` → `check:repo`），修复全部发现的格式、Lint 或类型问题直至 100% 通过
- [X] T022 运行 Playwright Electron 隔离端到端验收 `pnpm test:e2e`，对照 `specs/029-unified-select-component/quickstart.md` 核验全部既有与新增用例 100% 通过且真实 `HOME` 零污染

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: 无前置依赖，可立即执行（T001、T002 可并行）。
- **Phase 2 (Foundational)**: T003 依赖 T001、T002；T004、T005、T006 可与 T003 同批或紧随完成，共同构成全应用替换的阻塞前置。
- **Phase 3 (US1)、Phase 4 (US2)、Phase 5 (US3)**: 全部依赖 Phase 2 完成；三个阶段内部与跨阶段涉及完全独立的视图文件（共 8 个渲染文件），可全部并行推进！
- **Phase 6 (US4)**: 依赖 Phase 3–5 完成全部 15 处视图替换（其中 T015–T018 互相独立可并行，T019 可与 T015–T018 并行编写后统一联跑）。
- **Phase 7 (Polish)**: 依赖 Phase 3–6 全部完成，顺序执行清理 → `pnpm verify` → `pnpm test:e2e`。

### Parallel Opportunities

- **Setup 并行**: `T001`（依赖安装）与 `T002`（`StudioIcons.tsx` 新增图标）互不冲突。
- **Foundational 并行**: `T003`（`StudioSelect.tsx`）、`T004`（`ui/index.ts`）、`T005`（`studio.css`）与 `T006`（`tests/helpers/studio-e2e-select.ts`）涉及不同文件，可高并发完成。
- **15 处视图替换并行**: `T007`（`App.tsx`）、`T008`（`SkillOverviewCard.tsx`）、`T009`（`SettingsView.tsx`）、`T010`（`UpdatesView.tsx`）、`T011`（`AgentsView.tsx`）、`T012`（`WorkflowStageBuilder.tsx`）、`T013`（`WorkflowsView.tsx`）、`T014`（`LibraryView.tsx`）分别位于 8 个互不重叠的渲染文件中，支持批量并行改造。
- **E2E 测试迁移并行**: `T015`、`T016`、`T017`、`T018`、`T019` 分别操作不同的 `.spec.ts` 测试文件，可并行更新。

## Parallel Example: 视图层全量替换（US1 + US2 + US3）

```bash
# Phase 2 完成后，可一次性并行替换 8 个渲染层文件中的全部 15 处原生 <select>：
Task T007 [US1]: apps/desktop/src/renderer/App.tsx                    (1 处 · topbar)
Task T008 [US1]: apps/desktop/src/renderer/components/SkillOverviewCard.tsx (1 处 · compact)
Task T009 [US1]: apps/desktop/src/renderer/views/SettingsView.tsx     (1 处 · default)
Task T010 [US2]: apps/desktop/src/renderer/views/UpdatesView.tsx      (2 处 · default + compact)
Task T011 [US2]: apps/desktop/src/renderer/views/AgentsView.tsx       (4 处 · 含 1 处空值)
Task T012 [US2]: apps/desktop/src/renderer/components/WorkflowStageBuilder.tsx (1 处 · 含空值)
Task T013 [US2]: apps/desktop/src/renderer/views/WorkflowsView.tsx    (4 处 · mono + 1 处空值)
Task T014 [US3]: apps/desktop/src/renderer/views/LibraryView.tsx      (1 处 · 3 模板副标题)
```

## Implementation Strategy

1. **MVP 验证切面（Phase 1 + Phase 2 + Phase 3）**：先落地 `@radix-ui/react-select`、`<StudioSelect />`、双主题样式与顶栏/详情/设置页 3 种核心变体，立刻跑通 `default` / `topbar` / `compact` 全套视觉与交互基线。
2. **一次性全量收敛（Phase 4 + Phase 5）**：在同一迭代内完成更新中心、应用工具、工作流/阶段编排与技能库模板（含副标题）剩余 12 处替换，确保应用内零新旧混用。
3. **端到端闭环验收（Phase 6 + Phase 7）**：同步完成全部 8 个 Playwright Electron E2E 文件适配与专项覆盖，以 `pnpm verify` + `pnpm test:e2e` 全绿作为交付准出线。
