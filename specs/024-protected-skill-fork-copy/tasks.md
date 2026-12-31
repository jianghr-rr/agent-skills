# Tasks: 受保护工具技能另存为二改副本（Protected Skill Fork Copy）

**Input**: Design documents from `/specs/024-protected-skill-fork-copy/`
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/protected-fork-copy.md](contracts/protected-fork-copy.md), [quickstart.md](quickstart.md)

**Organization**: Tasks are grouped by user story so each story can be implemented and verified independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`)

---

## Phase 1: Foundational (Protected Target Classification Helpers)

**Purpose**: Expose a deterministic helper distinguishing forkable protected tool skills (`speckit-*`) from strictly forbidden OS/system paths (`.system`, `/System`, `/usr`, etc.), blocking all downstream stories.

- [x] T001 Export `isProtectedSystemPath(installPath, realPath)` and `isProtectedToolSkillName(name)` helpers in `packages/engine/src/external/provenance-analyzer.ts` so callers can distinguish `speckit-*` tool skills from OS/system protected paths without changing `adoptableStatus = "blocked-protected"`.

**Checkpoint**: Protected target classification helper ready.

---

## Phase 2: User Story 1 - 将受保护外部工具技能强制改名另存为二改副本 (Priority: P1) 🎯 MVP

**Goal**: Allow users to fork-copy a protected `speckit-*` external skill into their active personal skill library as an editable `adapted` asset by providing a mandatory non-`speckit-*` target skill name (1–64 chars `[a-z0-9-]`), rewriting the copied `SKILL.md` frontmatter `name`, while keeping the original `speckit-*` directory 100% read-only and keeping `Adopt` and external deletion blocked.

**Independent Test**: In an isolated sandbox with a registered project containing `.agents/skills/speckit-plan/SKILL.md` and an active personal library, call `importExternalCopy` with `skillName: "my-spec-plan"` and verify the new `adapted` asset has `SKILL.md` `name: my-spec-plan` while the original directory's `treeSha256` is unchanged; verify missing/same/`speckit-*` target names throw `PROTECTED_TARGET`.

### Implementation for User Story 1

- [x] T002 [US1] Update `importExternalCopy` in `packages/engine/src/external/import-adopt-service.ts` to: (a) keep `.system` / OS system paths blocked with `PROTECTED_TARGET`; (b) for `speckit-*` protected targets, require explicit `input.skillName` matching `SkillNameSchema` (1–64 lowercase `[a-z0-9-]`) and not starting with `speckit-` (case-insensitive), throwing `PROTECTED_TARGET` otherwise; (c) reject any target `skillName` starting with `speckit-` defensively; (d) copy as `kind: "adapted"` (when not security-quarantined) and rewrite copied `SKILL.md` frontmatter `name` to `skillName` without modifying the original directory.
- [x] T003 [US1] Add «另存为二改副本...» button and rename confirmation modal (`role="dialog"`, `aria-label="另存为二改副本"`) for `blocked-protected` `speckit-*` items (excluding broken symlinks) in `apps/desktop/src/renderer/components/ExternalAdoptModal.tsx`, pre-filling a suggested non-`speckit-*` name (replacing `speckit-` with `custom-`), validating `^[a-z0-9][a-z0-9-]{0,63}$` and non-`speckit-` prefix before calling `external:importCopy` with `{ installPath, skillName }`, while keeping Adopt and Delete buttons hidden.
- [x] T004 [US1] Add isolated Vitest unit tests in `tests/studio-engine/us5-external-import-adopt.test.ts` covering: (a) `speckit-*` without `skillName` or with `speckit-*` target name throws `PROTECTED_TARGET`; (b) `speckit-*` with valid non-`speckit-*` `skillName` creates an editable `adapted` copy with rewritten `SKILL.md` `name` and leaves original `treeSha256` untouched; (c) `planAdopt` and `removeExternalInstallation` remain blocked on `speckit-*`.

**Checkpoint**: User Story 1 (MVP) works end-to-end in Engine and Desktop UI.

---

## Phase 3: User Story 2 - 安全体检与越界防护门禁 (Priority: P2)

**Goal**: Ensure protected skill fork-copy runs the exact same 3-tier `auditSkillDirectory` security & boundary checks (using `expectedSkillName: info.detectedSkillName` on the read-only source before copy), hard-blocks missing `SKILL.md` / out-of-bounds symlinks, and preserves the security-risk acknowledgement confirmation flow with the user-chosen `skillName`.

**Independent Test**: Construct a `speckit-*` directory containing an out-of-bounds symlink and another containing a high-risk security pattern; verify the former is hard-blocked (`VALIDATION_FAILED`) with zero library writes, and the latter pauses for `requiresSecurityAcknowledgement` and succeeds when retried with `acknowledgeSecurityRisks: true` while preserving the chosen `skillName`.

### Implementation for User Story 2

- [x] T005 [US2] Update pre-copy audit invocation in `importExternalCopy` in `packages/engine/src/external/import-adopt-service.ts` to pass `expectedSkillName: info.detectedSkillName` when auditing `info.resolvedRealPath` (before copy and frontmatter rewrite), ensuring no false name-mismatch warnings during rename fork-copy while preserving all `fatal` and `security` tier gates.
- [x] T006 [US2] Preserve `pendingImportRiskSkillName` in `apps/desktop/src/renderer/components/ExternalAdoptModal.tsx` so when a fork-copy triggers the security risk confirmation modal, clicking «确认复制进技能库» retries `external:importCopy` with both `skillName` and `acknowledgeSecurityRisks: true`.
- [x] T007 [US2] Add isolated Vitest unit tests in `tests/studio-engine/us5-external-import-adopt.test.ts` verifying `speckit-*` with missing `SKILL.md` / out-of-bounds symlink is hard-blocked, and `speckit-*` with high-risk security content pauses until `acknowledgeSecurityRisks: true` is passed alongside the renamed `skillName`.

**Checkpoint**: User Story 2 security gates verified for both normal and protected fork-copy flows.

---

## Phase 4: User Story 3 - 桌面端与命令行双入口一致体验 (Priority: P3)

**Goal**: Ensure `skill-studio external import <install-path> --name <new-name>` supports protected `speckit-*` fork-copy and `--acknowledge-security-risks` with 100% behavioral parity with the Desktop UI.

**Independent Test**: Run CLI `external import` on a sandboxed `.agents/skills/speckit-plan` without `--name` (fails with `PROTECTED_TARGET` exit code) and with `--name my-spec-plan` (succeeds, writes `adapted` asset with rewritten `SKILL.md`, leaves source untouched).

### Implementation for User Story 3

- [x] T008 [P] [US3] Support `--acknowledge-security-risks` flag and updated usage text in `handleExternalCommand` (`sub === "import"`) in `packages/cli/src/commands/external.ts`.
- [x] T009 [US3] Add CLI parity integration tests in `tests/studio-cli/us5-cli.test.ts` verifying `external import` on `speckit-*` fails with `PROTECTED_TARGET` when `--name` is omitted or starts with `speckit-`, and succeeds with `--name my-spec-plan` while keeping the original directory intact.

**Checkpoint**: Desktop UI and CLI share identical engine behavior and pass parity tests.

---

## Phase 5: Polish & Verification

**Purpose**: Full build, lint, typecheck, and regression verification across all affected packages and Spec Kit integrity check.

- [x] T010 Run `pnpm studio:build`, `pnpm check`, `pnpm typecheck`, `pnpm vitest run tests/studio-engine/us5-external-import-adopt.test.ts tests/studio-cli/us5-cli.test.ts`, and `./specifyw integration status` to verify zero regressions and intact Spec Kit managed files.

---

## Dependencies & Execution Order

- **Phase 1 (T001)** → blocks **Phase 2 (T002–T004)** and **Phase 3 (T005–T007)**.
- **Phase 2 (US1)** → MVP; T002 blocks T003 and T004.
- **Phase 3 (US2)** → depends on T002; T005 & T006 can be applied cleanly right after US1.
- **Phase 4 (US3)** → T008 can run in parallel with T003/T006 (different file `packages/cli/src/commands/external.ts`); T009 depends on T002 and T008.
- **Phase 5 (T010)** → runs after all implementation and test tasks complete.

## Implementation Strategy

- **MVP First**: Complete T001 → T002 → T003 → T004 to deliver the core protected skill fork-copy flow.
- **Incremental Hardening**: Complete US2 (T005–T007) for audit/risk-ack completeness, then US3 (T008–T009) for CLI parity, and finish with full build/check/test verification (T010).
