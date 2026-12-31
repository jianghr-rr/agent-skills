# Phase 0 Research: 顶栏操作区信息架构与视觉交互优化（026-topbar-ux-polish）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

## 1. 顶栏分组与统一高度设计

### Decision
将顶栏右侧统一规范为 **30px 基准高度** 与 **8px (`var(--ag-radius-sm)`) 统一圆角体系**（主题分段器内部高亮块 6px 圆角），并将控件分为两组，中间以 1px×16px 轻量竖向分隔线（`.ag-topbar__divider`）区隔：
1. **工作上下文组（`.ag-topbar__context-group`）**：合并为一体化的双段轻量容器——左侧为「库图标 + 技能库 `<select>`」（去除了 `当前技能库:` 前缀与 `(本地文件夹)` 重复后缀，最大宽度 160px + 省略号截断），右侧通过 1px 内分隔线紧连 `GitStatusBarBadge`（低噪点字重 500）。
2. **全局工具组（`.ag-topbar__utility-group`）**：紧凑型三段外观切换器（30px 高）+ 30px 高「刷新状态」按钮（普通字重 500，带旋转动画与短暂「已刷新」反馈）。

### Rationale
- 一体化的「技能库 + 同步状态」上下文胶囊直接表达“这个同步状态属于当前选中的技能库”，消除信息重复与视觉割裂，横向宽度净减约 25%–30%。
- 全顶栏统一 30px 高度、统一 8px 圆角和 500 常规字重，立刻符合 macOS 原生工具栏审美，且不与正文主按钮争抢焦点。

### Alternatives Considered
- 把所有按钮都改成全圆角胶囊（999px）：与 `<select>` 和主视图卡片的圆角体系冲突，仍显得像零散拼装的标签。

## 2. 刷新状态反馈与无障碍兼容

### Decision
在 `App.tsx` 中维护 `refreshState: "idle" | "refreshing" | "refreshed"`，点击刷新时置为 `"refreshing"`（禁用按钮、图标旋转），异步 `refreshLibraries()` 成功后置为 `"refreshed"`（图标复位、显示 `已刷新` 1.5s 后自动回退 `"idle"`），同时始终保持按钮 `aria-label="刷新状态"`（并在 `idle` 态显示文字 `刷新状态`），确保既有 E2E 选择器 `getByRole("button", { name: "刷新状态" })` 100% 兼容。
