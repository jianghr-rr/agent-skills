# Tasks: 来源页引导说明与三步管理工作流指引（Sources Page Guide & Workflow Onboarding）

**Input**: Design documents from `/specs/025-sources-workflow-guide/`
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/ui-guide-contracts.md](contracts/ui-guide-contracts.md), [quickstart.md](quickstart.md)

**Organization**: Tasks are grouped by user story so each story can be implemented and verified independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`)

---

## Phase 1: User Story 1 - 「来源」页内置通俗操作说明与四步管理闭环指引 (Priority: P1) 🎯 MVP

**Goal**: Provide a collapsible, locally persisted onboarding guide card at the top of the «来源» page explaining the 4-step workflow (`来源 → 技能库 → 应用工具 → 更新中心`) and the exact difference between «仅识别可用 Skill», «登记来源 / 关注», «选择收藏项», and «收藏此项», using plain Chinese with zero jargon.

**Independent Test**: Open «来源» page, confirm the guide card renders expanded by default with the 4-step loop and button explanations; click «收起说明», navigate away and back, and confirm it remains collapsed with a one-click «展开使用说明» button; verify layout wraps cleanly at 960px width.

### Implementation for User Story 1

- [x] T001 [P] [US1] Add responsive 4-step guide grid and compact collapsed guide bar styles (`.ag-guide-steps`, `.ag-guide-step`) in `apps/desktop/src/renderer/styles/studio.css` ensuring zero horizontal overflow at 960px minimum window width.
- [x] T002 [US1] Add collapsible «来源页使用说明» card (`section[aria-label="来源页使用说明"]`) with safe `localStorage["skill-studio:sources-guide-collapsed"]` persistence (default expanded on first visit or storage error) in `apps/desktop/src/renderer/views/SourcesView.tsx`, clearly detailing the 4-step workflow and button boundaries («收藏只进入个人技能库，不改动原目录，也不会自动安装到 AI 工具»).

**Checkpoint**: User Story 1 (MVP) works independently on the «来源» page.

---

## Phase 2: User Story 2 - 收藏完成与空态场景的跨页下一步直达引导 (Priority: P2)

**Goal**: Connect «来源», «技能库», and «应用工具» with one-click next-step navigation buttons after collecting skills and when «应用工具» has an empty skill library.

**Independent Test**: In an empty library, open «应用工具» and click «前往来源页收藏» / «前往技能库新建» to navigate directly; in «来源», collect a skill and click «前往技能库查看» / «前往应用工具一键开启» in the success banner to jump directly.

### Implementation for User Story 2

- [x] T003 [US2] Pass `onNavigateToLibrary={() => setActiveNav("library")}` to `SourcesView` and `onNavigate={(target) => setActiveNav(target)}` to `AgentsView` in `apps/desktop/src/renderer/App.tsx`.
- [x] T004 [P] [US2] Extend `SourcesViewProps` with `onNavigateToLibrary?: () => void`, track `lastCollectedCount`, and render «前往技能库查看» and «前往应用工具一键开启» shortcut buttons inside the collection success banner in `apps/desktop/src/renderer/views/SourcesView.tsx`.
- [x] T005 [P] [US2] Extend `AgentsViewProps` with `onNavigate?: (target: "sources" | "library") => void` and render «前往来源页收藏» and «前往技能库新建» buttons in the empty-library state in `apps/desktop/src/renderer/views/AgentsView.tsx`.

**Checkpoint**: User Story 2 cross-page shortcuts work seamlessly in both directions.

---

## Phase 3: User Story 3 - 本页区块副标题与术语微提示优化 (Priority: P3)

**Goal**: Add concise one-sentence plain-Chinese subtitles under «已登记来源» and «关注来源里尚未收藏的新技能» so users immediately know what «选择收藏项», «取消关注», and «刷新关注发现» do before clicking.

**Independent Test**: Open «来源» page and verify both «已登记来源» and «关注来源里尚未收藏的新技能» display concise plain-Chinese subtitles explaining batch collection, non-destructive unfollow, and auto-removal after collection.

### Implementation for User Story 3

- [x] T006 [US3] Add concise plain-Chinese subtitles under «已登记来源» and «关注来源里尚未收藏的新技能» headings in `apps/desktop/src/renderer/views/SourcesView.tsx` (zero “宿主” or “纳管” jargon).

**Checkpoint**: User Story 3 copy polish complete.

---

## Phase 4: Polish & Verification

**Purpose**: Verify terminology cleanliness, formatting, TypeScript types, and Desktop production build.

- [x] T007 Run jargon check (`grep -rn "宿主\|纳管" apps/desktop/src/renderer/`), `pnpm --filter @skill-studio/desktop build`, `pnpm check`, and `pnpm typecheck` to confirm zero warnings/errors.

---

## Dependencies & Execution Order

- **Phase 1 (US1)**: T001 and T002 can start immediately (T001 in `studio.css`, T002 in `SourcesView.tsx`).
- **Phase 2 (US2)**: T003 (`App.tsx`) wires callbacks for T004 (`SourcesView.tsx`) and T005 (`AgentsView.tsx`); T005 can run in parallel with T004.
- **Phase 3 (US3)**: T006 edits `SourcesView.tsx` after T002/T004.
- **Phase 4 (Polish)**: T007 runs after all edits complete.

## Implementation Strategy

- **MVP First**: Complete Phase 1 (T001–T002) for the collapsible guide card, then immediately follow with Phase 2 (T003–T005) and Phase 3 (T006) in one cohesive pass, finishing with T007 verification.
