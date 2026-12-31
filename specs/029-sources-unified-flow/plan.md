# Implementation Plan: 「来源」页一体化卡片与添加即展开交互（029-sources-unified-flow）

**Branch**: `029-sources-unified-flow` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

## Summary

在 `apps/desktop/src/renderer/views/SourcesView.tsx` 中将原本的三段式重复列表重构为「顶部添加栏 + 唯一一体化可展开『我的来源』列表」（外加仅在点击「仅临时预览」时出现的临时预览卡）。每个来源卡片内部直接集成单行「立即加入」、多选复选框、「全选待加入」、「加入技能库」、「加入并去开启」与已加入状态展示；添加新来源后自动展开并滚动定位到该卡片，同时同步更新 `tests/studio-e2e/e2e-02-sources-lifecycle.spec.ts`。

## Constitution Check

- **原则 I–VI**：✅ 全部通过。纯前端视图重构，零后端/存储变更，所有安全体检与高风险二次确认门禁 100% 保留。
