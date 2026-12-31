# Data Model: 顶栏操作区信息架构与视觉交互优化（026-topbar-ux-polish）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

纯桌面端顶栏交互与视觉优化，零后端数据或数据库变更。

## 1. 客户端瞬态状态

### `TopbarRefreshState`（`App.tsx`）
- **类型**：`"idle" | "refreshing" | "refreshed"`
- **状态转换**：
  - `idle` →（点击刷新）→ `refreshing`（防重入禁用 + 图标旋转动画）
  - `refreshing` →（刷新成功）→ `refreshed`（显示“已刷新”约 1500ms）→ `idle`
  - `refreshing` →（刷新失败）→ `idle`（显示顶部错误提示）
- **清理**：组件卸载时清除定时器，避免内存泄漏。
