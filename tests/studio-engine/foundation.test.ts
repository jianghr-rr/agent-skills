import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  allocateSourceAssetRelativePath,
  computeDirectoryTreeSha256,
  computePlanDigest,
  copyDirectorySafeSync,
  createStudioEngineContext,
  evaluateGlobalHostShadowing,
  execFileSafe,
  ManagedStore,
  readLibraryManifest,
  resolveDeduplicatedHostDirs,
  resolveHostSkillsDir,
  SqlitePersonalStore,
  withFileMutexSync,
  writeLibraryManifest,
} from "@skill-studio/engine";
import {
  AssetIdSchema,
  AssetManifestEntrySchema,
  CLI_EXIT_CODES,
  createAssetId,
  createLibraryId,
  createLockEntryId,
  createSnapshotId,
  createSourceId,
  IpcAssetExecuteRemoveRequestSchema,
  LibraryIdSchema,
  ReviewRecordSchema,
  StudioError,
} from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertIsolatedFromRealHome,
  createStudioSandbox,
  type StudioSandbox,
} from "../helpers/studio-sandbox.js";

describe("Skill Studio Phase 2 Foundation (T008-T017)", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-foundation-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("generates monotonic prefixed ULIDs, enforces domain/IPC Zod constraints, and maps CLI exit codes", () => {
    const fixedNow = 1_767_067_200_000;
    const libId = createLibraryId(fixedNow);
    const ast1 = createAssetId(fixedNow);
    const ast2 = createAssetId(fixedNow);
    const srcId = createSourceId(fixedNow);
    const snapId = createSnapshotId(fixedNow);
    const lockId = createLockEntryId(fixedNow);

    expect(LibraryIdSchema.parse(libId)).toBe(libId);
    expect(AssetIdSchema.parse(ast1)).toBe(ast1);
    expect(AssetIdSchema.parse(ast2)).toBe(ast2);
    expect(ast2 > ast1).toBe(true);
    expect(srcId.startsWith("src_")).toBe(true);
    expect(snapId.startsWith("snap_")).toBe(true);
    expect(lockId.startsWith("lck_")).toBe(true);

    expect(() => AssetIdSchema.parse("lib_01JFX000000000000000000001")).toThrow();
    expect(() => AssetIdSchema.parse("ast_invalid_lowercase")).toThrow();

    expect(CLI_EXIT_CODES.SUCCESS).toBe(0);
    expect(CLI_EXIT_CODES.INVALID_ARGUMENT).toBe(1);
    expect(CLI_EXIT_CODES.CONFLICT_BLOCKED).toBe(2);
    expect(CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE).toBe(3);
    expect(CLI_EXIT_CODES.HEALTH_OR_GIT_CONFLICT).toBe(4);

    const err = new StudioError("DEPENDENCY_REFERENCED", "资产仍被工作流引用");
    expect(err.exitCode).toBe(2);

    // External asset MUST have authoringMode === "readonly"
    const nowIso = "2026-12-30T00:00:00.000Z";
    expect(() =>
      AssetManifestEntrySchema.parse({
        assetId: ast1,
        skillName: "demo-skill",
        kind: "external",
        authoringMode: "handwritten",
        sourceRef: lockId,
        createdAt: nowIso,
        updatedAt: nowIso,
      }),
    ).toThrow();

    const validExternal = AssetManifestEntrySchema.parse({
      assetId: ast1,
      skillName: "demo-skill",
      kind: "external",
      authoringMode: "readonly",
      sourceRef: lockId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    expect(validExternal.updatePolicy).toBe("inherit");
    expect(validExternal.activeStableSnapshotId).toBeNull();

    // ReviewRecord forbids lastVerifiedInvokedAt when verifiedInvocationState is "unknown"
    expect(() =>
      ReviewRecordSchema.parse({
        assetId: ast1,
        collectedAt: nowIso,
        verifiedInvocationState: "unknown",
        lastVerifiedInvokedAt: nowIso,
      }),
    ).toThrow();

    // Two-step execute* IPC schema requires 64-hex planDigest
    expect(() =>
      IpcAssetExecuteRemoveRequestSchema.parse({
        assetId: ast1,
        planDigest: "not-a-sha256",
      }),
    ).toThrow();
    const digest = computePlanDigest({ assetId: ast1, action: "remove" });
    expect(
      IpcAssetExecuteRemoveRequestSchema.parse({
        assetId: ast1,
        planDigest: digest,
      }).planDigest,
    ).toBe(digest);
  });

  it("enforces L3 SQLite WAL schema and partial unique index allowing at most one is_active = 1 library", () => {
    const store = new SqlitePersonalStore(
      path.join(sandbox.appDataDir, "state", "personal.sqlite"),
    );
    try {
      const libAId = createLibraryId();
      const libBId = createLibraryId();
      const dirA = sandbox.createTempDir("lib-a");
      const dirB = sandbox.createTempDir("lib-b");

      const regA = store.registerLibrary({
        libraryId: libAId,
        rootPath: dirA,
        displayName: "Library A",
        activate: true,
        isGitRepo: false,
      });
      expect(regA.isActive).toBe(true);
      expect(store.getActiveLibrary()?.libraryId).toBe(libAId);

      // Registering B with activate: true atomically deactivates A
      const regB = store.registerLibrary({
        libraryId: libBId,
        rootPath: dirB,
        displayName: "Library B",
        activate: true,
        isGitRepo: false,
      });
      expect(regB.isActive).toBe(true);
      expect(store.getActiveLibrary()?.libraryId).toBe(libBId);
      expect(store.getLibraryById(libAId)?.isActive).toBe(false);

      // Direct SQL attempting to mark two rows is_active = 1 MUST fail via partial unique index
      expect(() => store.execRawSql("UPDATE registered_libraries SET is_active = 1;")).toThrow(
        /UNIQUE constraint failed/,
      );

      // Switch back to A via transaction helper
      store.switchActiveLibrary(libAId);
      expect(store.getActiveLibrary()?.libraryId).toBe(libAId);
      expect(store.listLibraries().filter((lib) => lib.isActive)).toHaveLength(1);

      // Recreating/re-registering a new libraryId at an existing rootPath replaces stale row cleanly
      const recreatedAId = createLibraryId();
      const replacedA = store.registerLibrary({
        libraryId: recreatedAId,
        rootPath: dirA,
        displayName: "Library A Recreated",
        activate: false,
        isGitRepo: false,
      });
      expect(replacedA.libraryId).toBe(recreatedAId);
      expect(replacedA.isActive).toBe(true); // Inherited active status from replaced dirA
      expect(store.getLibraryById(libAId)).toBeNull();
    } finally {
      store.close();
    }
  });

  it("supports L1 deterministic manifests, same-name variant path allocation, safe copy, and L2 atomic current pointer switch", async () => {
    const libDir = sandbox.createTempDir("l1-library");
    const libId = createLibraryId();
    const nowIso = "2026-12-30T01:00:00.000Z";

    writeLibraryManifest(libDir, {
      schemaVersion: "1.0",
      libraryId: libId,
      name: "My Skills",
      createdAt: nowIso,
    });
    expect(readLibraryManifest(libDir).libraryId).toBe(libId);

    const astFirst = createAssetId();
    const astSecond = createAssetId();
    const pathFirst = allocateSourceAssetRelativePath([], astFirst, "code-review");
    expect(pathFirst).toBe("skills/code-review");

    const pathSecond = allocateSourceAssetRelativePath(
      [
        {
          assetId: astFirst,
          skillName: "code-review",
          kind: "native",
          authoringMode: "handwritten",
          sourceRef: pathFirst,
          activeStableSnapshotId: null,
          updatePolicy: "inherit",
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      astSecond,
      "code-review",
    );
    expect(pathSecond).toBe(`variants/${astSecond}/code-review`);

    // Reject escaping symlinks during copyDirectorySafeSync & computeDirectoryTreeSha256
    const badSrc = sandbox.createTempDir("bad-skill");
    fs.writeFileSync(path.join(badSrc, "SKILL.md"), "---\nname: bad\ndescription: test\n---\n");
    fs.symlinkSync("/etc/hosts", path.join(badSrc, "escape-link"));
    expect(() =>
      copyDirectorySafeSync(badSrc, path.join(sandbox.workspaceDir, "dest-bad")),
    ).toThrow(StudioError);
    expect(() => computeDirectoryTreeSha256(badSrc)).toThrow(StudioError);

    // L2 ManagedStore external revision + atomic current symlink switching
    const managedStore = new ManagedStore(sandbox.appDataDir);
    const revV1Parent = sandbox.createTempDir("upstream-v1");
    const revV1Dir = sandbox.writeSampleSkill(revV1Parent, "alpha-tool", {
      body: "# Alpha v1\n",
    });
    const revV2Parent = sandbox.createTempDir("upstream-v2");
    const revV2Dir = sandbox.writeSampleSkill(revV2Parent, "alpha-tool", {
      body: "# Alpha v2\n",
    });

    const extAssetId = createAssetId();
    const committedV1 = managedStore.stageAndCommitExternalRevision(
      extAssetId,
      "alpha-tool",
      revV1Dir,
    );
    expect(fs.readFileSync(path.join(committedV1.currentLinkPath, "SKILL.md"), "utf8")).toContain(
      "Alpha v1",
    );

    const committedV2 = managedStore.stageAndCommitExternalRevision(
      extAssetId,
      "alpha-tool",
      revV2Dir,
    );
    expect(committedV2.treeSha256).not.toBe(committedV1.treeSha256);
    expect(fs.readFileSync(path.join(committedV2.currentLinkPath, "SKILL.md"), "utf8")).toContain(
      "Alpha v2",
    );

    // Atomic rollback of current pointer back to v1
    managedStore.switchExternalCurrentRevision(extAssetId, "alpha-tool", committedV1.treeSha256);
    expect(fs.readFileSync(path.join(committedV1.currentLinkPath, "SKILL.md"), "utf8")).toContain(
      "Alpha v1",
    );
    expect(managedStore.parseManagedPath(committedV1.revisionSkillDir)).toEqual({
      category: "external",
      assetId: extAssetId,
    });

    // Safe subprocess execFile verification
    const nodeVersionRes = await execFileSafe(process.execPath, ["--version"]);
    expect(nodeVersionRes.exitCode).toBe(0);
    expect(nodeVersionRes.stdout.trim().startsWith("v")).toBe(true);
  });

  it("deduplicates shared project host directories, detects global Antigravity shadowing, and guards real HOME", () => {
    const projectDir = sandbox.createProjectDir("demo-app");

    // Global host mappings (Antigravity MUST map to ~/.gemini/config/skills, distinct from ~/.agents/skills)
    expect(resolveHostSkillsDir("antigravity", { homeDir: sandbox.homeDir, scope: "global" })).toBe(
      path.join(sandbox.homeDir, ".gemini", "config", "skills"),
    );
    expect(resolveHostSkillsDir("agents", { homeDir: sandbox.homeDir, scope: "global" })).toBe(
      path.join(sandbox.homeDir, ".agents", "skills"),
    );

    // Project scope deduplication: codex + antigravity + agents share <project>/.agents/skills, claude uses <project>/.claude/skills
    const deduplicated = resolveDeduplicatedHostDirs(["codex", "claude", "antigravity"], {
      homeDir: sandbox.homeDir,
      scope: "project",
      projectDir,
    });
    expect(deduplicated).toHaveLength(2);
    const sharedAgentsTarget = deduplicated.find((d) => d.primaryHostId === "codex");
    expect(sharedAgentsTarget?.requestedHosts).toEqual(["codex", "antigravity"]);
    expect(sharedAgentsTarget?.sharedHosts).toEqual(["codex", "antigravity", "agents"]);

    // Global shadowing: ~/.gemini/config/skills/<name> shadows ~/.agents/skills/<name>
    const installedMap = new Map<
      "codex" | "claude" | "antigravity" | "agents",
      ReadonlySet<string>
    >([
      ["antigravity", new Set(["shared-skill"])],
      ["agents", new Set(["shared-skill"])],
    ]);
    expect(evaluateGlobalHostShadowing("agents", "global", "shared-skill", installedMap)).toEqual({
      shadowed: true,
      shadowedByHostId: "antigravity",
    });
    expect(
      evaluateGlobalHostShadowing("antigravity", "global", "shared-skill", installedMap),
    ).toEqual({
      shadowed: false,
      shadowedByHostId: null,
    });

    // StudioEngineContext respects sandbox env & leaves real os.homedir() and cwd untouched in dryRun
    const ctx = createStudioEngineContext({ env: sandbox.env, dryRun: true });
    try {
      expect(ctx.homeDir).toBe(sandbox.homeDir);
      expect(ctx.appDataDir).toBe(sandbox.appDataDir);
      expect(ctx.keychainProvider).toBe("memory");
      // Accessing sqliteStore in dryRun when DB does not exist MUST use true in-memory SQLite, never <cwd>/:memory:
      expect(ctx.sqliteStore.isInMemory).toBe(true);
      expect(ctx.sqliteStore.dbPath).toBe(":memory:");
      expect(fs.existsSync(path.resolve(":memory:"))).toBe(false);
      expect(fs.existsSync(ctx.sqliteDbPath)).toBe(false);
    } finally {
      ctx.close();
    }

    // When personal.sqlite already exists on disk, dryRun opens it strictly readOnly
    const rwStore = new SqlitePersonalStore(
      path.join(sandbox.appDataDir, "state", "personal.sqlite"),
    );
    rwStore.close();
    const dryExistingCtx = createStudioEngineContext({ env: sandbox.env, dryRun: true });
    try {
      expect(dryExistingCtx.sqliteStore.readOnly).toBe(true);
      expect(() => dryExistingCtx.sqliteStore.setSetting("shouldFailInReadOnly", true)).toThrow();
    } finally {
      dryExistingCtx.close();
    }

    // File mutex never unlinks a lock file whose token was replaced by another owner
    const lockPath = path.join(sandbox.appDataDir, "state", "mutex-test.lock");
    withFileMutexSync(lockPath, () => {
      expect(fs.existsSync(lockPath)).toBe(true);
      // Simulate stale lock takeover by another process token while inside critical section
      fs.writeFileSync(
        lockPath,
        JSON.stringify({ pid: process.pid, token: "other-owner-token", acquiredAtMs: Date.now() }),
        "utf8",
      );
    });
    expect(fs.existsSync(lockPath)).toBe(true);
    fs.rmSync(lockPath, { force: true });

    expect(() => assertIsolatedFromRealHome(path.join(os.homedir(), ".codex", "skills"))).toThrow(
      /安全阻断/,
    );
  });
});
