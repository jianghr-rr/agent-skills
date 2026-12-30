import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  computeDirectoryTreeSha256,
  createNativeAsset,
  createStudioEngineContext,
  executeCollect,
  executeEnablement,
  executeRestore,
  exportOfflineBackup,
  initLibrary,
  inspectOfflineBackup,
  listLibraryAssets,
  planEnablement,
  planRestore,
  publishStableSnapshot,
  readCollectionsLockFile,
  readLibraryAssetsFile,
  readSourcesFile,
  restoreFromLock,
  runHealthDoctor,
  saveAssetTextFile,
  saveKeychainGitHubToken,
  updatePersonalMetadata,
  writeLibraryAssetsFile,
  writeSourcesFile,
} from "@skill-studio/engine";
import { type AssetId, CLI_EXIT_CODES, createAssetId, StudioError } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

function mustExist<T>(val: T | null | undefined, label: string): T {
  if (val === null || val === undefined) {
    throw new Error(`Expected ${label} to exist`);
  }
  return val;
}

describe("US6 Engine: 6-category read-only Doctor & zero-credential offline backup/restore (T052)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us6-engine-");
    libDir = path.join(sandbox.workspaceDir, "us6-primary-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libDir, name: "健康与备份测试库", activate: true });
    } finally {
      ctx.close();
    }
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("diagnoses all 6 health issue categories in strict read-only mode with 0 automatic deletions", () => {
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      // 1. Stale managed symlink: points into managed-store/snapshots/ast_missing/...
      const missingManagedTarget = path.join(
        sandbox.appDataDir,
        "managed-store",
        "snapshots",
        createAssetId(),
        "current",
        "ghost-managed",
      );
      const staleManagedLink = path.join(sandbox.hostDirs.codex, "ghost-managed");
      fs.symlinkSync(missingManagedTarget, staleManagedLink);

      // 2. Broken external symlink: points outside managed-store to non-existent external dir
      const brokenExternalLink = path.join(sandbox.hostDirs.claude, "ghost-external");
      fs.symlinkSync(
        path.join(sandbox.workspaceDir, "deleted-dir", "ghost-external"),
        brokenExternalLink,
      );

      // 3. External directory & symlink conflict: managed asset enabled in Codex, while Claude has an unmanaged real directory of the same skillName
      const conflictNative = createNativeAsset(ctx, {
        skillName: "shared-linter",
        description: "Managed linter skill.",
      });
      publishStableSnapshot(ctx, {
        assetId: conflictNative.asset.assetId,
        versionLabel: "v0.1.0",
      });
      const enPlan = planEnablement(ctx, {
        action: "enable",
        assetId: conflictNative.asset.assetId,
        targets: ["codex"],
      });
      executeEnablement(ctx, {
        action: "enable",
        assetId: conflictNative.asset.assetId,
        targets: ["codex"],
        planDigest: enPlan.planDigest,
      });
      const conflictingRealDir = sandbox.writeSampleSkill(sandbox.hostDirs.claude, "shared-linter");

      // 4. Duplicate physical copies across multiple hosts (real directories in both Codex and Claude)
      const dupCodex = sandbox.writeSampleSkill(sandbox.hostDirs.codex, "copied-utility");
      const dupClaude = sandbox.writeSampleSkill(sandbox.hostDirs.claude, "copied-utility");

      // 5. Host precedence shadowing: ~/.gemini/config/skills/<name> shadows ~/.agents/skills/<name>
      sandbox.writeSampleSkill(sandbox.hostDirs.antigravity, "shadowed-helper");
      sandbox.writeSampleSkill(sandbox.hostDirs.agents, "shadowed-helper");

      // 6. Missing & ambiguous workflow dependencies in composite asset
      createNativeAsset(ctx, {
        skillName: "ambiguous-step",
        description: "Candidate 1",
      });
      createNativeAsset(ctx, {
        skillName: "ambiguous-step",
        description: "Candidate 2",
      });
      const compositeCreated = createNativeAsset(ctx, {
        skillName: "release-pipeline",
        kind: "composite",
        description: "Pipeline with missing and ambiguous slots",
      });
      const assetsFile = readLibraryAssetsFile(libDir);
      writeLibraryAssetsFile(libDir, {
        ...assetsFile,
        assets: assetsFile.assets.map((a) =>
          a.assetId === compositeCreated.asset.assetId
            ? {
                ...a,
                portableDependencies: [
                  { slotKey: "missing-slot", skillName: "nonexistent-dep" },
                  { slotKey: "ambiguous-slot", skillName: "ambiguous-step" },
                ],
              }
            : a,
        ),
      });

      const report = runHealthDoctor(ctx, { allTargets: true });
      expect(report.readOnly).toBe(true);
      expect(report.byCategory["stale-managed-symlink"].length).toBeGreaterThanOrEqual(1);
      expect(report.byCategory["broken-external-symlink"].length).toBeGreaterThanOrEqual(1);
      expect(
        report.byCategory["external-directory-symlink-conflict"].length,
      ).toBeGreaterThanOrEqual(1);
      expect(report.byCategory["duplicate-physical-copies"].length).toBeGreaterThanOrEqual(1);
      expect(report.byCategory["host-precedence-shadowing"].length).toBeGreaterThanOrEqual(1);
      expect(report.byCategory["missing-or-conflicting-dependency"].length).toBeGreaterThanOrEqual(
        2,
      );

      // Strictly read-only: broken links and ambiguous external directories are NEVER auto-deleted
      expect(fs.lstatSync(staleManagedLink).isSymbolicLink()).toBe(true);
      expect(fs.lstatSync(brokenExternalLink).isSymbolicLink()).toBe(true);
      expect(fs.lstatSync(conflictingRealDir).isDirectory()).toBe(true);
      expect(fs.lstatSync(dupCodex).isDirectory()).toBe(true);
      expect(fs.lstatSync(dupClaude).isDirectory()).toBe(true);
    } finally {
      ctx.close();
    }
  });

  it("strips URL userinfo, blocks plaintext secret tokens on backup export, performs air-gapped full/selective restore with 0 host writes before reconfirmation, and rejects corrupted archives with 0 bytes overwritten", async () => {
    const upstreamRepo = sandbox.createTempDir("backup-upstream-src");
    sandbox.writeSampleSkill(upstreamRepo, "ext-summarizer", {
      body: "# External Summarizer v1\n",
    });

    const keychainToken = ["ghp", "_MemorySecretTokenThatMustNeverLeak12345"].join("");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    let nativeAssetId: AssetId = createAssetId();
    let externalAssetId: AssetId = createAssetId();
    try {
      // Store a GitHub token in memory keychain -> must NEVER appear in exported backup!
      await saveKeychainGitHubToken(ctx, keychainToken);

      // Create native asset with 2 stable snapshots + Chinese metadata
      const nativeCreated = createNativeAsset(ctx, {
        skillName: "my-arch-guide",
        description: "Personal architecture decision helper.",
        body: "# Arch Guide v1\n",
      });
      nativeAssetId = nativeCreated.asset.assetId;
      publishStableSnapshot(ctx, { assetId: nativeAssetId, versionLabel: "v0.1.0" });
      saveAssetTextFile(ctx, {
        assetId: nativeAssetId,
        relativePath: "SKILL.md",
        content:
          '---\nname: my-arch-guide\ndescription: "Personal architecture decision helper."\n---\n\n# Arch Guide v2\n',
      });
      publishStableSnapshot(ctx, { assetId: nativeAssetId, versionLabel: "v0.2.0" });
      updatePersonalMetadata(ctx, {
        assetId: nativeAssetId,
        zhName: "架构决策指南",
        category: "架构设计",
        tags: ["ADR", "核心"],
        notesMarkdown: "离线换机恢复后这段中文备注必须一字不差保留",
      });

      // Collect external asset + enable nativeAsset in global Codex
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: upstreamRepo,
        skillNames: ["ext-summarizer"],
      });
      externalAssetId = mustExist(collected.assets[0], "ext-summarizer").assetId;
      updatePersonalMetadata(ctx, {
        assetId: externalAssetId,
        zhName: "外部摘要助手",
        tags: ["外部"],
      });

      const enPlan = planEnablement(ctx, {
        action: "enable",
        assetId: nativeAssetId,
        targets: ["codex"],
      });
      executeEnablement(ctx, {
        action: "enable",
        assetId: nativeAssetId,
        targets: ["codex"],
        planDigest: enPlan.planDigest,
      });

      // Inject inline URL credentials into sources.json to verify export strips user:pass@ automatically
      const sourcesFile = readSourcesFile(libDir);
      writeSourcesFile(libDir, {
        ...sourcesFile,
        sources: [
          ...sourcesFile.sources,
          {
            sourceId: "src_01JFX000000000000000000099",
            type: "github",
            locator: "https://oauth2:super_secret_url_pass@github.com/example-org/private-skills",
            followed: true,
            addedAt: "2026-12-30T00:00:00.000Z",
          },
        ],
      });

      // Inject a plaintext GitHub PAT into a draft file -> export MUST block and write 0 archive!
      const leakedToken = ["ghp", "_PlaintextTokenLeakInsideSkillFile123456"].join("");
      saveAssetTextFile(ctx, {
        assetId: nativeAssetId,
        relativePath: "references/bad-secret.md",
        content: `Never commit ${leakedToken} here\n`,
      });

      const blockedArchivePath = path.join(
        sandbox.workspaceDir,
        "blocked.skillstudio-backup.tar.gz",
      );
      expect(() => exportOfflineBackup(ctx, { archivePath: blockedArchivePath })).toThrowError(
        StudioError,
      );
      expect(fs.existsSync(blockedArchivePath)).toBe(false);

      // Remove leaked secret file -> export succeeds cleanly!
      fs.rmSync(path.join(libDir, "skills", "my-arch-guide", "references"), {
        recursive: true,
        force: true,
      });
    } finally {
      ctx.close();
    }

    const archivePath = path.join(sandbox.workspaceDir, "clean.skillstudio-backup.tar.gz");
    const exportCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      const exported = exportOfflineBackup(exportCtx, { archivePath });
      expect(exported.exported).toBe(true);
      expect(fs.existsSync(archivePath)).toBe(true);

      // Decompress archive bytes and assert 0 credential strings anywhere in the tarball!
      const rawTarText = zlib.gunzipSync(fs.readFileSync(archivePath)).toString("utf8");
      expect(rawTarText).not.toContain(keychainToken);
      expect(rawTarText).not.toContain("super_secret_url_pass");
      expect(rawTarText).toContain("https://github.com/example-org/private-skills");

      const inspected = inspectOfflineBackup(exportCtx, { archivePath });
      expect(inspected.manifest.assetCount).toBe(2);
      expect(inspected.previousEnablements).toHaveLength(1);
      expect(inspected.previousEnablements[0]?.hostId).toBe("codex");
    } finally {
      exportCtx.close();
    }

    // Delete upstream repo completely to prove 100% air-gapped offline restore!
    fs.rmSync(upstreamRepo, { recursive: true, force: true });

    // Create a brand-new isolated air-gapped sandbox ("new machine")
    const newMachine = createStudioSandbox("studio-us6-new-machine-");
    try {
      const airgappedEnv = {
        ...newMachine.env,
        SKILL_STUDIO_SIMULATE_UPSTREAM_FAILURE: "NETWORK_ERROR",
      };
      const newCtx = createStudioEngineContext({ env: airgappedEnv });
      const restoredLibDir = path.join(newMachine.workspaceDir, "restored-library");

      try {
        // 1. Cross-machine full restore WITHOUT rebindHosts -> 0 writes to host directories!
        const restorePlan = await planRestore(newCtx, {
          archivePath,
          targetLibraryDir: restoredLibDir,
          rebindHosts: false,
        });
        expect(restorePlan.requiresHostReconfirmation).toBe(true);
        expect(restorePlan.previousEnablements).toHaveLength(1);

        const restored = await executeRestore(newCtx, {
          archivePath,
          targetLibraryDir: restoredLibDir,
          rebindHosts: false,
          planDigest: restorePlan.planDigest,
        });
        expect(restored.restored).toBe(true);

        // Host directories on new machine MUST have 0 files before user re-confirms hosts!
        expect(fs.readdirSync(newMachine.hostDirs.codex)).toEqual([]);
        expect(fs.readdirSync(newMachine.hostDirs.claude)).toEqual([]);
        expect(fs.readdirSync(newMachine.hostDirs.antigravity)).toEqual([]);
        expect(fs.readdirSync(newMachine.hostDirs.agents)).toEqual([]);

        // All assets, L2 external revisions, L2 stable snapshots, and L3 Chinese notes are 100% restored!
        const hit = listLibraryAssets(newCtx, { search: "一字不差保留" });
        expect(hit.map((h) => h.asset.assetId)).toEqual([nativeAssetId]);
        expect(hit[0]?.personalMeta.zhName).toBe("架构决策指南");

        const allRestored = listLibraryAssets(newCtx);
        expect(allRestored).toHaveLength(2);

        // Verify enabling both restored native & external assets works offline immediately
        const enExtPlan = planEnablement(newCtx, {
          action: "enable",
          assetId: externalAssetId as `ast_${string}`,
          targets: ["claude"],
        });
        executeEnablement(newCtx, {
          action: "enable",
          assetId: externalAssetId as `ast_${string}`,
          targets: ["claude"],
          planDigest: enExtPlan.planDigest,
        });
        expect(
          fs.readFileSync(
            path.join(newMachine.hostDirs.claude, "ext-summarizer", "SKILL.md"),
            "utf8",
          ),
        ).toContain("External Summarizer v1");

        // 2. Corrupted archive test: tamper with bytes inside tar payload -> SHA-256 verification fails with 0 overwrite!
        const uncompressed = Buffer.from(zlib.gunzipSync(fs.readFileSync(archivePath)));
        const markerIdx = uncompressed.indexOf("External Summarizer v1");
        expect(markerIdx).toBeGreaterThan(0);
        uncompressed[markerIdx] = "X".charCodeAt(0);
        const corruptedArchivePath = path.join(
          newMachine.workspaceDir,
          "corrupted.skillstudio-backup.tar.gz",
        );
        fs.writeFileSync(corruptedArchivePath, zlib.gzipSync(uncompressed));

        const beforeLibTree = computeDirectoryTreeSha256(restoredLibDir);
        await expect(
          planRestore(newCtx, {
            archivePath: corruptedArchivePath,
            targetLibraryDir: restoredLibDir,
          }),
        ).rejects.toMatchObject({
          code: "RECOVERY_MATERIAL_INVALID",
          exitCode: CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE,
        });
        expect(computeDirectoryTreeSha256(restoredLibDir)).toBe(beforeLibTree);

        // 3. Selective single-asset restore into another library preserves existing unrelated assets
        const selectiveLibDir = path.join(newMachine.workspaceDir, "selective-lib");
        initLibrary(newCtx, { dir: selectiveLibDir, name: "单项恢复目标库", activate: true });
        const keepLocal = createNativeAsset(newCtx, {
          skillName: "keep-local-only",
          description: "Must stay untouched during selective restore",
        });

        const selPlan = await planRestore(newCtx, {
          archivePath,
          targetLibraryDir: selectiveLibDir,
          assetIds: [externalAssetId as `ast_${string}`],
        });
        await executeRestore(newCtx, {
          archivePath,
          targetLibraryDir: selectiveLibDir,
          assetIds: [externalAssetId as `ast_${string}`],
          planDigest: selPlan.planDigest,
        });

        const selectiveAssets = listLibraryAssets(newCtx);
        expect(selectiveAssets.map((a) => a.asset.skillName).sort()).toEqual([
          "ext-summarizer",
          "keep-local-only",
        ]);
        expect(
          selectiveAssets.find((a) => a.asset.assetId === keepLocal.asset.assetId),
        ).toBeDefined();
      } finally {
        newCtx.close();
      }
    } finally {
      newMachine.assertRealHomeUntouched();
      newMachine.cleanup();
    }
  });

  it("restores strictly by collections.lock.json commit & treeSha256 and refuses to substitute latest when upstream diverges", async () => {
    const gitUpstream = sandbox.createTempDir("lock-restore-upstream");
    execFileSync("git", ["init", "-b", "main", gitUpstream], { stdio: "ignore" });
    execFileSync("git", ["-C", gitUpstream, "config", "user.email", "lock@example.com"]);
    execFileSync("git", ["-C", gitUpstream, "config", "user.name", "Lock Tester"]);
    sandbox.writeSampleSkill(gitUpstream, "pinned-skill", { body: "# Pinned Skill v1\n" });
    execFileSync("git", ["-C", gitUpstream, "add", "."]);
    execFileSync("git", ["-C", gitUpstream, "commit", "-m", "v1"], { stdio: "ignore" });

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const col = await executeCollect(ctx, {
        sourceIdOrLocator: gitUpstream,
        skillNames: ["pinned-skill"],
      });
      const pinnedAsset = mustExist(col.assets[0], "pinned-skill");
      const lock = mustExist(readCollectionsLockFile(libDir).entries[0], "lock");

      // Advance upstream to v2, and simulate wiped L2 managed-store on a fresh git clone of the library
      sandbox.writeSampleSkill(gitUpstream, "pinned-skill", { body: "# Pinned Skill v2\n" });
      execFileSync("git", ["-C", gitUpstream, "commit", "-am", "v2"], { stdio: "ignore" });
      ctx.managedStore.removeAssetStorage(pinnedAsset.assetId);

      // Exact lock restore must check out v1 commit (NOT v2 HEAD!) and verify lockedTreeSha256
      const restoredV1 = await restoreFromLock(ctx, {});
      expect(restoredV1.restored).toBe(true);
      const currentLink = ctx.managedStore.getExternalCurrentSkillLink(
        pinnedAsset.assetId,
        "pinned-skill",
      );
      expect(fs.readFileSync(path.join(currentLink, "SKILL.md"), "utf8")).toContain(
        "Pinned Skill v1",
      );
      expect(computeDirectoryTreeSha256(currentLink)).toBe(lock.lockedTreeSha256);

      // Now test non-Git local source that mutated in place (cannot recover v1) -> MUST refuse with exitCode 3, never substituting v2!
      const nonGitSrc = sandbox.createTempDir("non-git-mutated-src");
      sandbox.writeSampleSkill(nonGitSrc, "volatile-skill", { body: "# Volatile v1\n" });
      const colVolatile = await executeCollect(ctx, {
        sourceIdOrLocator: nonGitSrc,
        skillNames: ["volatile-skill"],
      });
      const volatileAsset = mustExist(colVolatile.assets[0], "volatile-skill");
      sandbox.writeSampleSkill(nonGitSrc, "volatile-skill", { body: "# Volatile v2-unverified\n" });
      ctx.managedStore.removeAssetStorage(volatileAsset.assetId);

      await expect(
        restoreFromLock(ctx, { assetIds: [volatileAsset.assetId] }),
      ).rejects.toMatchObject({
        code: "RECOVERY_MATERIAL_INVALID",
        exitCode: CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE,
      });
      expect(
        fs.existsSync(
          ctx.managedStore.getExternalCurrentSkillLink(volatileAsset.assetId, "volatile-skill"),
        ),
      ).toBe(false);
    } finally {
      ctx.close();
    }
  }, 15_000);
});
