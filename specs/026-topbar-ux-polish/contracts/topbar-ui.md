# UI Contract: 顶栏操作区（026-topbar-ux-polish）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

## 1. 向后兼容选择器（严禁破坏）
- `<select aria-label="切换当前活动资产库">`
- `[data-testid="status-bar-git-badge"]`（非 Git 目录文本仍包含 `本地非 Git 目录`）
- `[data-testid="theme-switcher"]` 及 `[data-testid="theme-option-dark|light|system"]`
- `button[aria-label="刷新状态"]`

## 2. 结构与语义分级
- `.ag-topbar__controls` 内分两组，中间 `.ag-topbar__divider`：
  - `.ag-topbar__context-group`：`.ag-topbar__lib-picker`（图标 + 精简库名 `<select>`）+ 内分隔 + `GitStatusBarBadge`（三态：`plain` 次级轻量 / `git` 信息态 / `conflict` 危险态 + `title` 悬停引导）
  - `.ag-topbar__utility-group`：`.ag-theme-switcher`（统一 30px 高、8px 圆角）+ `.ag-topbar__refresh-btn`（统一 30px 高、旋转加载态、短暂「已刷新」反馈）
