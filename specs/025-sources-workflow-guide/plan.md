# Implementation Plan: 来源页引导说明与三步管理工作流指引（Sources Page Guide & Workflow Onboarding）

**Branch**: `025-sources-workflow-guide` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/025-sources-workflow-guide/spec.md`

## Summary

在桌面端「来源」页面内置一张可折叠且记住偏好的使用说明卡片（直观展示 `来源 → 技能库 → 应用工具 → 更新中心` 四步闭环与本页核心按钮区别），为「已登记来源」与「关注来源里尚未收藏的新技能」补充一句话通俗副标题，并在「来源」收藏成功反馈及「应用工具」空态中补齐一键跨页跳转按钮，全面降低首次上手门槛。

## Technical Context

**Language/Version**: TypeScript 5.x（`strict: true`, ESM）+ React 19  
**Primary Dependencies**: `@skill-studio/desktop`（Electron + Vite + React）、既有 CSS 变量设计系统 `studio.css`  
**Storage**: 渲染层 `localStorage`（仅存单页折叠偏好，零后端/数据库改动）  
**Testing**: Biome + `tsc --noEmit` + Desktop Vite 构建验证  
**Target Platform**: macOS 桌面应用（Electron，最小窗口宽度 960px）  
**Project Type**: Desktop Renderer UI 增量优化  
**Performance Goals**: 同步读取本地折叠偏好，零渲染抖动  
**Constraints**: 纯本地、零云依赖、零“宿主/纳管”等黑话、960px 窄窗自适应换行  
**Scale/Scope**: 仅涉及 `App.tsx`、`SourcesView.tsx`、`AgentsView.tsx`、`studio.css` 4 个前端文件

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **原则 I / II / III / IV**：✅ 通过。纯前端引导与导航优化，不触碰文件系统、不改动资产存储结构、不引入单宿主语法，且文案严格遵循通俗诚实边界。
- **原则 V（质量保障）**：✅ 通过。通过 `pnpm --filter @skill-studio/desktop build`、`pnpm check`、`pnpm typecheck` 与文案术语校验。
- **原则 VI（克制演进）**：✅ 通过。零新增依赖、零后端冗余改动，复用既有样式与回调机制。

**Post-Design Re-Check**: 全部通过，无宪章违规项。

## Project Structure

### Documentation (this feature)

```text
specs/025-sources-workflow-guide/
├── spec.md                            # Feature 规格说明
├── checklists/
│   └── requirements.md                # 规格质量检查清单
├── plan.md                            # 本文件（实现计划）
├── research.md                        # Phase 0 技术调研
├── data-model.md                      # Phase 1 客户端状态模型
├── quickstart.md                      # Phase 1 验证指南
├── contracts/
│   └── ui-guide-contracts.md          # Phase 1 组件与界面契约
└── tasks.md                           # Phase 2 任务清单（由 /speckit-tasks 生成）
```

### Source Code (repository root)

```text
apps/desktop/src/renderer/
├── App.tsx                            # 向 SourcesView 和 AgentsView 传递跨页跳转回调
├── styles/studio.css                  # 新增轻量四步引导栅格样式（自适应 960px 窄窗）
└── views/
    ├── SourcesView.tsx                # 新增可折叠使用说明卡片、区块副标题与收藏后快捷跳转
    └── AgentsView.tsx                 # 为空技能库状态增加直达「来源」与「技能库」快捷按钮
```

**Structure Decision**: 仅在现有桌面端渲染层视图内做最小侵入式增强，复用 `studio.css` 设计变量与 `App.tsx` 既有导航回调。

## Complexity Tracking

无宪章违规项，无需额外复杂度豁免。
