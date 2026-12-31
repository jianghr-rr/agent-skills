# Implementation Plan: 「来源」页极简两步交互重构（028-sources-ux-simplification）

**Branch**: `028-sources-ux-simplification` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

## Summary

保持底层引擎与 IPC 契约 100% 不变，在渲染层 `SourcesView.tsx` 中将原本分散的 5 个概念收敛为直观两步操作（**添加并扫描 → 勾选加入技能库**），移除顶部占屏的四格说明卡片与「关注该来源」勾选框，统一按钮与状态文案，清理未使用的 `.ag-guide-*` 样式，并同步更新两个 E2E 测试文件中的选择器。

## Constitution Check

- **原则 I–VI**：✅ 全部通过。纯前端交互与文案收敛，零后端/数据模型改动，完整保留安全体检与二次确认门禁。

## Source Files

```text
apps/desktop/src/renderer/
├── views/SourcesView.tsx              # 精简为两步交互与直白统一文案
└── styles/studio.css                  # 清理不再使用的 .ag-guide-* 样式

tests/studio-e2e/
├── e2e-02-sources-lifecycle.spec.ts   # 同步更新「添加并扫描」「我的来源」「加入技能库」「暂停提醒」选择器
└── e2e-13-foundations-v2.spec.ts      # 同步更新「仅临时预览」「加入技能库」选择器
```
