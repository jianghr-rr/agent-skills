# UI Component & Accessibility Contract: `<StudioSelect />`

**Feature**: `029-unified-select-component` | **Date**: 2026-12-31

## 1. 模块导出契约

- **目录**：`apps/desktop/src/renderer/components/ui/`
- **文件**：
  - `StudioSelect.tsx`：导出 `StudioSelect` 组件及类型 `StudioSelectProps`、`StudioSelectOption`、`StudioSelectVariant`。
  - `index.ts`：统一重导出基础组件层公共接口。
- **矢量图标扩展**：`apps/desktop/src/renderer/components/StudioIcons.tsx` 新增 `"chevron-down"` 与 `"check"` 两个 `StudioIconName` 枚举项，保持统一 `strokeWidth={1.75}` 与圆角笔触风格。

## 2. DOM / ARIA 语义契约

| 元素 | Role / 属性 | 行为契约 |
|------|-------------|----------|
| 触发器 (`Select.Trigger`) | `role="combobox"`, `aria-label={ariaLabel}`, `aria-expanded`, `data-state="open" \| "closed"`, `data-variant={variant}` | 原生 `<button type="button">`；可被 `getByLabel(ariaLabel)` 与 `getByRole("combobox", { name: ariaLabel })` 唯一命中；单行省略截断且永不换行 |
| 浮层 (`Select.Content`) | Portal 挂载至 `document.body`；`position="popper"`, `sideOffset={4}`, `collisionPadding={8}`, `data-side="top" \| "bottom"` | `z-index: 120`；贴近窗口边缘自动翻转；`min-width: var(--radix-select-trigger-width)`；`max-height: min(320px, var(--radix-select-content-available-height, 320px))` |
| 选项列表 (`Select.Viewport`) | 位于 `role="listbox"` 内部 | 超长列表内部垂直滚动，不撑破浮层或主窗口 |
| 单个选项 (`Select.Item`) | `role="option"`, `aria-selected`, `data-highlighted`, `data-state="checked" \| "unchecked"`, `data-option-value={option.value}` | 主标题置于 `Select.ItemText` 内；可选 `description` 渲染于其下方且不进入触发器文本；选中态右侧显示 `check` 矢量对勾与主题高亮底色 |

## 3. 主题与样式契约（`studio.css`）

全部视觉颜色必须引用 `tokens.css` 语义变量，严禁硬编码单主题颜色：
- **触发器表面与边框**：`--ag-input-bg`、`--ag-border-strong`、`--ag-fg`、`--ag-fg-muted`、`--ag-card-hover`；聚焦态采用 `--ag-link` + `--ag-focus-ring`。
- **顶栏紧凑无边框变体（`.ag-select-trigger--topbar`）**：`height: 100%`（自然撑满外高 `30px` 且带上下 `1px` 边框的 `.ag-topbar__context-group` 胶囊内框，避免固定 `30px` 导致 `2px` 裁切，使整个顶栏上下文胶囊与相邻主题切换/刷新按钮外高精确对齐 `30px`、偏差 `0px`）、无独立边框、透明底色、`max-width: 170px`、`font-size: 12.5px`、`font-weight: 500`。
- **浮层菜单表面与阴影（`.ag-select-content`）**：`background-color: var(--ag-card-elevated)`、`border: 1px solid var(--ag-border-strong)`、`border-radius: var(--ag-radius-sm)`、`box-shadow: var(--ag-shadow-modal)`（或专用浮层层次阴影），在深色与浅色主题下均具备清晰边界对比度。
- **选项交互态（`.ag-select-item`）**：
  - 悬停 / 键盘高亮（`[data-highlighted]`）：`background-color: var(--ag-card-hover)`（或 `--ag-primary-soft` 轻高亮），无默认浏览器蓝色轮廓；
  - 选中态（`[data-state="checked"]`）：`background-color: var(--ag-primary-soft)`、`color: var(--ag-primary-text)`、`font-weight: 600` + 右侧 `check` 对勾图标；
  - 副标题（`.ag-select-item__desc`）：`font-size: 11.5px`、`color: var(--ag-fg-muted)`、`font-weight: 400`、`line-height: 1.4`；
  - 禁用态（`[data-disabled]`）：`opacity: 0.5`、`pointer-events: none`。
- **动效与无障碍**：展开箭头在 `[data-state="open"]` 下平滑旋转 `180deg`，浮层微幅淡入缩放；在 `@media (prefers-reduced-motion: reduce)` 下全面关闭过渡与动画。
- **macOS 窗口拖拽保护**：`.ag-select-trigger` 与 `.ag-select-content` 均显式设置 `-webkit-app-region: no-drag;`。

## 4. 新建技能模板选项副标题文案契约（`LibraryView.tsx`）

| `value` | 主标题 (`label`) | 副标题说明 (`description`) |
|---------|------------------|----------------------------|
| `guidance` | `模板：纯说明指导型` | `仅含 SKILL.md 流程与规范，适合轻量规则、写作或评审指引` |
| `scaffold` | `模板：项目模板与资料型` | `附带参考资料与模板资产目录，适合脚手架与文档规范沉淀` |
| `automation` | `模板：带自动化脚本型` | `附带自包含 Node ESM 脚本骨架，适合确定性检查与批处理` |

## 5. E2E 交互辅助契约（`tests/helpers/studio-e2e-select.ts`）

```ts
export type StudioSelectTarget =
  | string
  | { readonly label: string }
  | { readonly labelContains: string };

export async function selectStudioOption(
  page: Page,
  triggerLabel: string,
  target: StudioSelectTarget,
): Promise<void>;
```

- 定位触发器：`page.getByRole("combobox", { name: triggerLabel })`；
- 展开菜单：等待触发器可见后 `.click()`，等待 `page.getByRole("listbox")` 可见；
- 选中目标：
  - 若 `target` 为字符串：点击 `listbox.locator('[role="option"][data-option-value="..."]')`；
  - 若为 `{ label }`：点击 `listbox.getByRole("option", { name: target.label, exact: true })`；
  - 若为 `{ labelContains }`：点击 `listbox.getByRole("option").filter({ hasText: target.labelContains }).first()`；
- 收起确认：等待 `listbox` 隐藏后再返回，防止连续操作时浮层关闭动画导致偶发竞态。
