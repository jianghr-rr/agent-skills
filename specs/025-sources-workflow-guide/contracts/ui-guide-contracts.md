# UI & Component Contracts: 来源页引导说明与三步管理工作流指引（025-sources-workflow-guide）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md)

## 1. `SourcesViewProps` 扩展
路径：`apps/desktop/src/renderer/views/SourcesView.tsx`
```ts
export interface SourcesViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onDataMutated: () => Promise<void>;
  readonly onNavigateToAgents: (focusAssetId?: AssetId) => void;
  readonly onNavigateToLibrary?: () => void;
}
```

### 可观察界面元素
- **引导卡片**（`section[aria-label="来源页使用说明"]`）：
  - 展开态：展示四步闭环（① 来源进货 → ② 技能库整理/二改 → ③ 应用工具一键开关 → ④ 更新中心升级回滚）与本页关键按钮说明（仅识别 / 登记并关注 / 选择收藏项 / 收藏此项，并明确“收藏不改动原目录、不会自动安装到 AI 工具”），提供「收起说明」按钮；
  - 收起态：折叠为紧凑单行提示条，提供「展开使用说明」按钮。
- **区块副标题**：
  - 「已登记来源」下方说明：用于管理已登记的进货渠道；「选择收藏项」支持批量勾选，「取消关注」仅停止新技能提醒，不影响已收藏技能。
  - 「关注来源里尚未收藏的新技能」下方说明：仅展示已关注来源中尚未收入技能库的新增技能，收藏后会自动移出本列表。
- **收藏成功快捷跳转**：
  - 收藏成功后的 `output` 提示条内附带「前往技能库查看」与「前往应用工具一键开启」按钮。

## 2. `AgentsViewProps` 扩展
路径：`apps/desktop/src/renderer/views/AgentsView.tsx`
```ts
export interface AgentsViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly initialFocusedAssetId?: AssetId | null;
  readonly onDataMutated: () => Promise<void>;
  readonly onNavigate?: (target: "sources" | "library") => void;
}
```

### 可观察界面元素
- 当 `assets.length === 0` 时，空态提示下展示「前往来源页收藏」与「前往技能库新建」两个快捷跳转按钮。
