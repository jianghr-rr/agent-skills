# Tasks: 业务项目 Spec Kit 状态检查与一键配置（027-project-speckit-setup）

- [x] T001 [US1] Add IPC channels (`project:inspectSpecKit`, `project:planSpecKitSetup`, `project:executeSpecKitSetup`) and Zod schemas in `packages/shared/src/ipc-channels.ts` and `packages/shared/src/schemas/ipc-and-cli.ts`.
- [x] T002 [US1] [US2] [US3] Implement `inspectProjectSpecKit`, `planProjectSpecKitSetup`, and `executeProjectSpecKitSetup` in `packages/engine/src/external/project-speckit-service.ts` and export from `packages/engine/src/index.ts` (enforcing `HOME`/`/`/library path blocks, `shell: false` via `execFileSafe`, `planDigest` guard, and no `agy --force`).
- [x] T003 [US1] [US2] Register the 3 IPC handlers in `apps/desktop/src/main/ipc/us2-source-enable-handlers.ts`.
- [x] T004 [US1] [US2] Display per-project Spec Kit status badges and add the «配置 Spec Kit...» preview & confirmation modal in `apps/desktop/src/renderer/views/AgentsView.tsx`.
- [x] T005 [US1] [US2] [US3] Add isolated unit tests in `tests/studio-engine/project-speckit-setup.test.ts`.
- [x] T006 Run `pnpm studio:build`, `pnpm check`, `pnpm typecheck`, and `pnpm vitest run tests/studio-engine/project-speckit-setup.test.ts`.
