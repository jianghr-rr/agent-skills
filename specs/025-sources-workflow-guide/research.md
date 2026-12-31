# Phase 0 Research: 来源页引导说明与三步管理工作流指引（025-sources-workflow-guide）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

## 1. 引导卡片折叠偏好持久化方案

### Decision
使用渲染层 `window.localStorage`（键名 `skill-studio:sources-guide-collapsed`）保存「来源」页使用说明卡片的展开/收起偏好，读写均包裹 `try/catch` 并在异常或首次访问时默认回退为展开态（`false`）。

### Rationale
- 折叠状态属于纯桌面 UI 视觉偏好，与资产库清单（L1）及业务数据（L3 SQLite）完全解耦，与现有主题偏好（`App.tsx` 的 `themePreference`）保持一致的轻量化实现模式。
- 零主进程 IPC 开销、零数据库迁移风险、首次启动即可同步读取避免闪烁。

### Alternatives Considered
- 写入 L3 SQLite `studio_preferences`：过度设计，该表仅存储影响引擎与调度器行为的配置（自动检查周期、快照保留份数等），不应混入单页折叠态。

## 2. 跨页快捷跳转回调设计

### Decision
在 `App.tsx` 中向 `SourcesView` 补充 `onNavigateToLibrary?: () => void`（复用现有 `onNavigateToAgents`），向 `AgentsView` 补充 `onNavigate?: (target: "sources" | "library") => void`，保持单向 props 回调与现有 `OverviewView` 风格一致。

### Rationale
- `App.tsx` 集中管理顶层 `activeNav` 导航态，直接传入轻量回调函数即可实现 1 次点击直达，不引入额外路由库或全局状态容器。

### Alternatives Considered
- 引入前端路由框架：明显违反原则 VI（克制选型 / YAGNI）。
