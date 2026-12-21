# Lifecycle Safety Review Checklist: Feature 010

**Purpose**: Validate non-destructive lifecycle safety requirements before implementation (Constitution Principle IV)
**Created**: 2026-12-21
**Feature**: [spec.md](../spec.md)

## Pre-Install & Preflight Safety

- [x] Pre-install validation blocks skills with `error`-level defects before any filesystem write
- [x] `--skip-validate` escape hatch is explicitly opt-in and never enabled by default
- [x] Multi-target preflight inspects all targets before creating any symlink
- [x] Default behavior aborts the entire batch with zero writes when any target has a conflict
- [x] `--partial` opt-in explicitly allows non-conflicting targets to proceed while preserving conflicting assets

## Rollback & Non-Destructive Boundaries

- [x] Transactional rollback tracks ONLY symlinks newly created in the current batch
- [x] Rollback NEVER unlinks pre-existing `already-linked` symlinks, external symlinks, or real directories
- [x] Windows platform symlink type uses `"junction"` via explicit platform selector
- [x] Uninstall continues to remove ONLY verified managed symlinks (`linked-managed` / `stale-managed`)
- [x] All lifecycle and rollback tests execute strictly inside `os.tmpdir()` isolated sandboxes

## Diagnostics & Shadowing Safety

- [x] `doctor` remains strictly read-only even with `--fail-on-issues`
- [x] Antigravity shadowing detection compares normalized realpaths so intentional bridge symlinks do not trigger false positives
