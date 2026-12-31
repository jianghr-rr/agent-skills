# Implementation Plan: 顶栏操作区信息架构与视觉交互优化（Topbar UX & Visual Polish）

**Branch**: `026-topbar-ux-polish` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/026-topbar-ux-polish/spec.md`

## Summary

重构桌面端顶栏右侧操作区的信息架构与视觉体系：按「工作上下文组（技能库选择器 + 同步状态） | 全局工具组（外观主题切换 + 刷新状态）」分组排布，统一 30px 控件高度、统一圆角与克制字重，消除技能库名称与同步状态之间的重复文案，为同步状态提供三态视觉层级与悬停引导，并为「刷新状态」补齐旋转加载动效、防连点与短暂成功反馈，同时 100% 兼容既有 E2E 选择器。

## Technical Context

**Language/Version**: TypeScript 5.x（`strict: true`, ESM）+ React 19  
**Primary Dependencies**: `@skill-studio/desktop`（Electron + Vite + React）、`studio.css`  
**Storage**: 无新增存储  
**Testing**: Desktop Vite 构建 + Biome + `tsc --noEmit`  
**Target Platform**: macOS 桌面应用（Electron，960px+ 响应式）  
**Project Type**: Desktop Renderer UI 优化  
**Performance Goals**: 纯 CSS 过渡与轻量状态切换，零额外 IPC 请求  
**Constraints**: 100% 兼容既有无障碍与 E2E 选择器，尊重 `prefers-reduced-motion`  
**Scale/Scope**: 仅改动 `App.tsx`、`GitSyncPanel.tsx`、`studio.css` 3 个文件

## Constitution Check

- **原则 I–VI**：✅ 全部通过。纯渲染层体验优化，无数据模型变更、无冗余依赖、向后兼容全部既有契约与测试钩子。

## Project Structure

### Documentation (this feature)

```text
specs/026-topbar-ux-polish/
├── spec.md
├── checklists/requirements.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/topbar-ui.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/desktop/src/renderer/
├── App.tsx                            # 顶栏分组结构、精简技能库选择器、刷新反馈状态机
├── components/GitSyncPanel.tsx        # GitStatusBarBadge 三态样式分级与悬停提示引导
└── styles/studio.css                  # 顶栏 30px 统一高度、分组容器、分隔线与旋转动效样式
```

## Complexity Tracking

无宪章违规项。
