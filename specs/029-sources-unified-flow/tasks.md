# Tasks: 「来源」页一体化卡片与添加即展开交互（029-sources-unified-flow）

- [x] T001 [US1] [US2] [US3] Refactor `apps/desktop/src/renderer/views/SourcesView.tsx` to merge «我的来源», «挑选技能», and «来源中的技能» into a single expandable source card list with auto-expand & scroll on add, per-source multi-select + single-row «立即加入» + «加入技能库» / «加入并去开启», global search, and on-demand inspect for paused sources (keeping «仅临时预览» card separate when triggered).
- [x] T002 [US1] [US2] Align E2E selectors in `tests/studio-e2e/e2e-02-sources-lifecycle.spec.ts` with the unified source list region.
- [x] T003 Run `pnpm --filter @skill-studio/desktop build`, `pnpm check`, and `pnpm typecheck` to verify zero errors.
