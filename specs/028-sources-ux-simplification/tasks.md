# Tasks: 「来源」页极简两步交互重构（028-sources-ux-simplification）

- [x] T001 [US1] [US2] [US3] Simplify `apps/desktop/src/renderer/views/SourcesView.tsx`: remove the 4-step guide card and top follow checkbox (default `followed: true` on add), rename actions/headings to «添加并扫描», «仅临时预览», «我的来源», «挑选技能», «暂停提醒 / 开启提醒», «新技能提醒中 / 已暂停提醒», «新发现的技能», «刷新新技能», «加入技能库», «加入并去开启», while keeping post-add quick navigation and all security gates intact.
- [x] T002 [P] [US3] Remove unused `.ag-guide-*` CSS rules from `apps/desktop/src/renderer/styles/studio.css`.
- [x] T003 [P] [US1] [US2] Update E2E selectors in `tests/studio-e2e/e2e-02-sources-lifecycle.spec.ts` and `tests/studio-e2e/e2e-13-foundations-v2.spec.ts` to align with the simplified labels.
- [x] T004 Run `pnpm --filter @skill-studio/desktop build`, `pnpm check`, and `pnpm typecheck` to verify zero errors.
