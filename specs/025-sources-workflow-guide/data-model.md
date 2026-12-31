# Data Model: 来源页引导说明与三步管理工作流指引（025-sources-workflow-guide）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

本特性为纯桌面界面交互与文案增强，**不修改** L1 资产库清单、L2 受管存储、L3 SQLite 数据库表结构或任何 IPC 契约。

## 1. 客户端界面状态

### 1.1 `SourcesGuideCollapsedPreference`
- **存储位置**：渲染层 `localStorage["skill-studio:sources-guide-collapsed"]`
- **取值范围**：`"true"`（收起） | `"false"` 或缺失（默认展开）
- **降级规则**：若 `localStorage` 不可用或抛出异常，安全降级为内存状态默认展开（`false`）。

### 1.2 `lastCollectedCount`（`SourcesView` 瞬态）
- **用途**：记录最近一次在「来源」页成功收藏的技能数量，用于控制成功提示条中「前往技能库查看」与「前往应用工具一键开启」快捷跳转按钮的展示。
- **生命周期**：收藏成功时置为正整数；开始新的非收藏操作或清空提示时重置为 `0`。
