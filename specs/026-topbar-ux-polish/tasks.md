# Tasks: 顶栏操作区信息架构与视觉交互优化（Topbar UX & Visual Polish）

**Input**: Design documents from `/specs/026-topbar-ux-polish/`
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/topbar-ui.md](contracts/topbar-ui.md)

## Phase 1: User Story 1 - 顶栏信息分组与去冗余，统一视觉高度与层级 (Priority: P1) 🎯 MVP

- [x] T001 [P] [US1] Refactor topbar CSS in `apps/desktop/src/renderer/styles/studio.css` to unify 30px control height, 8px border-radius, regular 500 font-weight, grouped context container (`.ag-topbar__context-group`), divider (`.ag-topbar__divider`), utility group (`.ag-topbar__utility-group`), ellipsis truncation for long library names, and `prefers-reduced-motion` spin animation.
- [x] T002 [US1] Restructure topbar controls in `apps/desktop/src/renderer/App.tsx` into context group (library icon + clean library `<select>` without redundant prefix/suffix + `GitStatusBarBadge`) separated by a subtle divider from utility group (theme switcher + refresh button), preserving all existing `aria-label` and `data-testid` attributes.

## Phase 2: User Story 2 - 刷新操作即时动效与状态反馈 (Priority: P2)

- [x] T003 [US2] Add `refreshState` (`"idle" | "refreshing" | "refreshed"`) with re-entrancy guard, spinning refresh icon, and 1.5s «已刷新» feedback in `apps/desktop/src/renderer/App.tsx` while preserving `aria-label="刷新状态"`.

## Phase 3: User Story 3 - 同步状态与主题切换的可发现性与语义清晰化 (Priority: P3)

- [x] T004 [P] [US3] Update `GitStatusBarBadge` in `apps/desktop/src/renderer/components/GitSyncPanel.tsx` with 3-tier visual styling (`plain` subtle secondary, `git` active info, `conflict` danger) and descriptive hover tooltips while preserving `data-testid="status-bar-git-badge"` and «本地非 Git 目录» text.
- [x] T005 [US3] Polish theme switcher tooltips and compact 30px alignment in `apps/desktop/src/renderer/App.tsx` and `apps/desktop/src/renderer/styles/studio.css`.

## Phase 4: Polish & Verification

- [x] T006 Run `pnpm --filter @skill-studio/desktop build`, `pnpm check`, and `pnpm typecheck` to verify zero errors and clean formatting.
