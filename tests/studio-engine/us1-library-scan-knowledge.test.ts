import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  archiveAsset,
  createStudioEngineContext,
  executeRemoveAsset,
  initLibrary,
  listLibraries,
  listLibraryAssets,
  listPeriodicReviewQueue,
  markAssetReviewed,
  planRemoveAsset,
  readLibraryManifest,
  renameLibrary,
  scanInstallations,
  switchActiveLibrary,
  unarchiveAsset,
  updatePersonalMetadata,
  writeLibraryAssetsFile,
} from "@skill-studio/engine";
import {
  type AssetManifestEntry,
  CLI_EXIT_CODES,
  createAssetId,
  createLockEntryId,
  StudioError,
} from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

describe("US1 Engine: Library Init/Switch, Read-Only Host Scan & Personal Knowledge (T018)", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us1-engine-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("initializes non-Git libraries, switches active library, classifies managed-other-library, and keeps 0 mtime/inode mutations during scan", () => {
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const libADir = path.join(sandbox.workspaceDir, "non-git-lib-a");
      const libBDir = path.join(sandbox.workspaceDir, "git-lib-b");
      fs.mkdirSync(path.join(libBDir, ".git"), { recursive: true });

      const initA = initLibrary(ctx, {
        dir: libADir,
        name: "主力个人技能库",
        activate: true,
      });
      expect(initA.library.isActive).toBe(true);
      expect(initA.library.isGitRepo).toBe(false);
      expect(fs.existsSync(path.join(libADir, "skill-studio.library.json"))).toBe(true);
      expect(fs.existsSync(path.join(libADir, "sources.json"))).toBe(true);
      expect(fs.existsSync(path.join(libADir, "library-assets.json"))).toBe(true);
      expect(fs.existsSync(path.join(libADir, "collections.lock.json"))).toBe(true);

      const initB = initLibrary(ctx, {
        dir: libBDir,
        name: "实验备份库",
        activate: false,
      });
      expect(initB.library.isActive).toBe(false);
      expect(initB.library.isGitRepo).toBe(true);

      // Seed one external managed asset in Library A and one native asset in Library B
      const astInA = createAssetId();
      const lockInA = createLockEntryId();
      const upstreamDir = sandbox.writeSampleSkill(
        sandbox.createTempDir("upstream-src"),
        "managed-alpha",
      );
      const revInA = ctx.managedStore.stageAndCommitExternalRevision(
        astInA,
        "managed-alpha",
        upstreamDir,
      );
      writeLibraryAssetsFile(libADir, {
        schemaVersion: "1.0",
        defaultUpdatePolicy: "standard",
        assets: [
          {
            assetId: astInA,
            skillName: "managed-alpha",
            kind: "external",
            authoringMode: "readonly",
            sourceRef: lockInA,
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            createdAt: "2026-12-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      });

      const astInB = createAssetId();
      const skillInBDir = sandbox.writeSampleSkill(path.join(libBDir, "skills"), "other-lib-skill");
      writeLibraryAssetsFile(libBDir, {
        schemaVersion: "1.0",
        defaultUpdatePolicy: "standard",
        assets: [
          {
            assetId: astInB,
            skillName: "other-lib-skill",
            kind: "native",
            authoringMode: "handwritten",
            sourceRef: "skills/other-lib-skill",
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            createdAt: "2026-12-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      });

      // Populate host directories with all ownership flavours:
      // 1. Codex: active library symlink + external real directory
      fs.symlinkSync(revInA.currentLinkPath, path.join(sandbox.hostDirs.codex, "managed-alpha"));
      const extRealDir = sandbox.writeSampleSkill(sandbox.hostDirs.codex, "manual-real-skill");
      // 2. Claude: other registered library symlink + external symlink + broken external symlink
      fs.symlinkSync(skillInBDir, path.join(sandbox.hostDirs.claude, "other-lib-skill"));
      const externalRepoSkill = sandbox.writeSampleSkill(
        sandbox.createTempDir("third-party-clone"),
        "ext-linked-skill",
      );
      const extSymlinkPath = path.join(sandbox.hostDirs.claude, "ext-linked-skill");
      fs.symlinkSync(externalRepoSkill, extSymlinkPath);
      fs.symlinkSync(
        path.join(sandbox.workspaceDir, "nonexistent-external"),
        path.join(sandbox.hostDirs.claude, "broken-ext"),
      );
      // 3. Antigravity & Agents: stale managed symlink + shadowed skill
      fs.symlinkSync(
        path.join(ctx.managedStore.rootDir, "external", createAssetId(), "current", "gone-skill"),
        path.join(sandbox.hostDirs.antigravity, "gone-skill"),
      );
      sandbox.writeSampleSkill(sandbox.hostDirs.antigravity, "shadow-demo");
      sandbox.writeSampleSkill(sandbox.hostDirs.agents, "shadow-demo");

      // Record inode + mtimeMs before scan to prove 0 filesystem modifications (AC-02)
      const beforeRealStat = fs.lstatSync(extRealDir);
      const beforeRealSkillMdStat = fs.lstatSync(path.join(extRealDir, "SKILL.md"));
      const beforeExtLinkStat = fs.lstatSync(extSymlinkPath);

      const scanWhileAActive = scanInstallations(ctx, { allTargets: true });
      expect(scanWhileAActive.activeLibraryId).toBe(initA.library.libraryId);

      const byNameAndHost = new Map(
        scanWhileAActive.evaluations.map((e) => [`${e.hostId}:${e.skillName}`, e]),
      );
      expect(byNameAndHost.get("codex:managed-alpha")?.ownership).toBe("managed-active-library");
      expect(byNameAndHost.get("codex:managed-alpha")?.hostLoadState).toBe("unknown");
      expect(byNameAndHost.get("codex:manual-real-skill")?.ownership).toBe("external-directory");
      expect(byNameAndHost.get("claude:other-lib-skill")?.ownership).toBe("managed-other-library");
      expect(byNameAndHost.get("claude:other-lib-skill")?.managedLibraryId).toBe(
        initB.library.libraryId,
      );
      expect(byNameAndHost.get("claude:ext-linked-skill")?.ownership).toBe("external-symlink");
      expect(byNameAndHost.get("claude:broken-ext")?.ownership).toBe("broken-external-symlink");
      expect(byNameAndHost.get("antigravity:gone-skill")?.ownership).toBe("stale-managed-symlink");
      expect(byNameAndHost.get("agents:shadow-demo")?.hostLoadState).toBe("shadowed");
      expect(byNameAndHost.get("agents:shadow-demo")?.shadowedByHostId).toBe("antigravity");

      // Zero mtime / inode change verification
      const afterRealStat = fs.lstatSync(extRealDir);
      const afterRealSkillMdStat = fs.lstatSync(path.join(extRealDir, "SKILL.md"));
      const afterExtLinkStat = fs.lstatSync(extSymlinkPath);
      expect(afterRealStat.ino).toBe(beforeRealStat.ino);
      expect(afterRealStat.mtimeMs).toBe(beforeRealStat.mtimeMs);
      expect(afterRealSkillMdStat.ino).toBe(beforeRealSkillMdStat.ino);
      expect(afterRealSkillMdStat.mtimeMs).toBe(beforeRealSkillMdStat.mtimeMs);
      expect(afterExtLinkStat.ino).toBe(beforeExtLinkStat.ino);
      expect(afterExtLinkStat.mtimeMs).toBe(beforeExtLinkStat.mtimeMs);

      // Switch active library to B -> ownership flips cleanly!
      switchActiveLibrary(ctx, initB.library.libraryId);
      const scanWhileBActive = scanInstallations(ctx, { allTargets: true });
      const flipped = new Map(
        scanWhileBActive.evaluations.map((e) => [`${e.hostId}:${e.skillName}`, e]),
      );
      expect(flipped.get("claude:other-lib-skill")?.ownership).toBe("managed-active-library");
      expect(flipped.get("codex:managed-alpha")?.ownership).toBe("managed-other-library");
    } finally {
      ctx.close();
    }
  });

  it("isolates Chinese metadata across upstream revisions, marks unverified invocation as unknown, and enforces archive/remove reference guards", () => {
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const libDir = path.join(sandbox.workspaceDir, "knowledge-lib");
      const { library } = initLibrary(ctx, { dir: libDir, activate: true });

      const targetAssetId = createAssetId();
      const workflowAssetId = createAssetId();
      const lockId = createLockEntryId();

      const upstreamV1 = sandbox.writeSampleSkill(sandbox.createTempDir("up-v1"), "log-auditor", {
        body: "# Log Auditor v1\n",
      });
      const committedV1 = ctx.managedStore.stageAndCommitExternalRevision(
        targetAssetId,
        "log-auditor",
        upstreamV1,
      );

      sandbox.writeSampleSkill(path.join(libDir, "skills"), "release-pipeline");
      writeLibraryAssetsFile(libDir, {
        schemaVersion: "1.0",
        defaultUpdatePolicy: "standard",
        assets: [
          {
            assetId: targetAssetId,
            skillName: "log-auditor",
            kind: "external",
            authoringMode: "readonly",
            sourceRef: lockId,
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            createdAt: "2026-10-01T00:00:00.000Z",
            updatedAt: "2026-10-01T00:00:00.000Z",
          },
          {
            assetId: workflowAssetId,
            skillName: "release-pipeline",
            kind: "composite",
            authoringMode: "handwritten",
            sourceRef: "skills/release-pipeline",
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            portableDependencies: [{ slotKey: "audit", skillName: "log-auditor" }],
            createdAt: "2026-12-25T00:00:00.000Z",
            updatedAt: "2026-12-25T00:00:00.000Z",
          },
        ],
      });

      // Add rich Chinese metadata
      updatePersonalMetadata(ctx, {
        assetId: targetAssetId,
        zhName: "结构化日志审计助手",
        purposeSummary: "检查敏感字段脱敏与请求链路追踪",
        category: "可观测性",
        tags: ["日志", "安全脱敏", "后端"],
        notesMarkdown: "配合生产环境排查 500 错误非常好用",
      });

      // Simulate upstream revision upgrade to v2 -> Chinese metadata MUST remain 100% intact (AC-03)
      const upstreamV2 = sandbox.writeSampleSkill(sandbox.createTempDir("up-v2"), "log-auditor", {
        body: "# Log Auditor v2\n",
      });
      ctx.managedStore.stageAndCommitExternalRevision(targetAssetId, "log-auditor", upstreamV2);

      expect(listLibraryAssets(ctx, { search: "脱敏" })).toHaveLength(1);
      expect(listLibraryAssets(ctx, { search: "500 错误" })[0]?.personalMeta.zhName).toBe(
        "结构化日志审计助手",
      );

      // Periodic review queue: >30 days old asset appears with verifiedInvocationState === "unknown" (AC-04)
      const reviewQueue = listPeriodicReviewQueue(ctx, {
        thresholdDays: 30,
        nowMs: Date.parse("2026-12-30T00:00:00.000Z"),
      });
      const dueItem = reviewQueue.find((item) => item.assetId === targetAssetId);
      expect(dueItem).toBeDefined();
      expect(dueItem?.verifiedInvocationState).toBe("unknown");
      expect(dueItem?.lastVerifiedInvokedAt).toBeNull();

      markAssetReviewed(ctx, {
        assetId: targetAssetId,
        nowIso: "2026-12-30T00:00:00.000Z",
      });
      const afterReview = listPeriodicReviewQueue(ctx, {
        thresholdDays: 30,
        nowMs: Date.parse("2026-12-30T01:00:00.000Z"),
      });
      expect(afterReview.find((item) => item.assetId === targetAssetId)).toBeUndefined();

      // Enable asset in Codex & bind workflow reference
      const codexLink = path.join(sandbox.hostDirs.codex, "log-auditor");
      fs.symlinkSync(committedV1.currentLinkPath, codexLink);
      ctx.sqliteStore.upsertWorkflowBinding({
        libraryId: library.libraryId,
        workflowAssetId,
        slotKey: "audit",
        boundTargetAssetId: targetAssetId,
        boundAt: "2026-12-30T00:00:00.000Z",
      });

      // Default archive preserves host symlink (AC-05)
      archiveAsset(ctx, { assetId: targetAssetId, disableEnablements: false });
      expect(listLibraryAssets(ctx)).toHaveLength(1);
      expect(listLibraryAssets(ctx, { includeArchived: true })).toHaveLength(2);
      expect(fs.lstatSync(codexLink).isSymbolicLink()).toBe(true);

      // Unarchive, then attempt archive + disable while referenced by workflow -> MUST block with exitCode 2!
      unarchiveAsset(ctx, { assetId: targetAssetId });
      try {
        archiveAsset(ctx, { assetId: targetAssetId, disableEnablements: true });
        expect.unreachable("Expected archiveAsset with disableEnablements to be blocked");
      } catch (err) {
        expect(err).toBeInstanceOf(StudioError);
        expect((err as StudioError).exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
      }

      // Remove plan & execution blocked while enabled or referenced (exitCode 2)
      const blockedPlan = planRemoveAsset(ctx, { assetId: targetAssetId });
      expect(blockedPlan.canRemove).toBe(false);
      expect(blockedPlan.blockingEnablements).toHaveLength(1);
      expect(blockedPlan.blockingWorkflows).toHaveLength(1);
      expect(() =>
        executeRemoveAsset(ctx, {
          assetId: targetAssetId,
          planDigest: blockedPlan.planDigest,
        }),
      ).toThrow(StudioError);

      // Clear workflow binding and host enablement, then remove cleanly
      ctx.sqliteStore.deleteWorkflowBindingsForWorkflow(library.libraryId, workflowAssetId);
      const cleanWorkflowPlan = planRemoveAsset(ctx, { assetId: workflowAssetId });
      expect(cleanWorkflowPlan.canRemove).toBe(true);
      executeRemoveAsset(ctx, {
        assetId: workflowAssetId,
        planDigest: cleanWorkflowPlan.planDigest,
      });

      fs.unlinkSync(codexLink);
      const cleanTargetPlan = planRemoveAsset(ctx, { assetId: targetAssetId });
      expect(cleanTargetPlan.canRemove).toBe(true);
      const removed = executeRemoveAsset(ctx, {
        assetId: targetAssetId,
        planDigest: cleanTargetPlan.planDigest,
      });
      expect(removed.removed).toBe(true);
      expect(listLibraryAssets(ctx, { includeArchived: true })).toHaveLength(0);
    } finally {
      ctx.close();
    }
  });

  it("meets < 500ms benchmark for local Chinese search and read-only host scan across 1,000 synthetic assets", () => {
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const libDir = path.join(sandbox.workspaceDir, "perf-1000-lib");
      const { library } = initLibrary(ctx, { dir: libDir, activate: true });

      const syntheticAssets: AssetManifestEntry[] = [];
      const nowIso = "2026-12-30T00:00:00.000Z";

      ctx.sqliteStore.transaction(() => {
        for (let i = 0; i < 1_000; i++) {
          const assetId = createAssetId(1_767_067_200_000 + i);
          const skillName = `synthetic-skill-${i}`;
          syntheticAssets.push({
            assetId,
            skillName,
            kind: "native",
            authoringMode: "handwritten",
            sourceRef: `skills/${skillName}`,
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          ctx.sqliteStore.upsertPersonalMetadata({
            assetId,
            libraryId: library.libraryId,
            zhName: i === 777 ? "架构评审深度追问器" : `合成测试技能-${i}`,
            purposeSummary: i % 10 === 0 ? "自动化工程门禁检查" : "日常开发辅助",
            category: i % 2 === 0 ? "研发效能" : "质量保障",
            tags: i === 777 ? ["架构", "评审", "核心"] : ["批量基准"],
            notesMarkdown: i === 777 ? "用于百至千级检索基准命中测试" : "普通备注",
            isArchived: false,
            updatedAt: nowIso,
          });
        }
      });

      writeLibraryAssetsFile(libDir, {
        schemaVersion: "1.0",
        defaultUpdatePolicy: "standard",
        assets: syntheticAssets,
      });

      // Populate 1,000 entries across the 4 global host directories (250 each)
      for (let i = 0; i < 1_000; i++) {
        const hostDir =
          i < 250
            ? sandbox.hostDirs.codex
            : i < 500
              ? sandbox.hostDirs.claude
              : i < 750
                ? sandbox.hostDirs.antigravity
                : sandbox.hostDirs.agents;
        const skillDir = path.join(hostDir, `synthetic-skill-${i}`);
        fs.mkdirSync(skillDir, { recursive: true });
      }

      const searchStart = performance.now();
      const hits = listLibraryAssets(ctx, { search: "深度追问器" });
      const searchElapsedMs = performance.now() - searchStart;
      expect(hits).toHaveLength(1);
      expect(hits[0]?.asset.skillName).toBe("synthetic-skill-777");
      expect(searchElapsedMs).toBeLessThan(500);

      const scanStart = performance.now();
      const scanRes = scanInstallations(ctx, { allTargets: true });
      const scanElapsedMs = performance.now() - scanStart;
      expect(scanRes.evaluations).toHaveLength(1_000);
      expect(scanElapsedMs).toBeLessThan(500);
    } finally {
      ctx.close();
    }
  });

  it("renames a registered library in both L1 manifest and L3 SQLite registry", () => {
    const libDir = sandbox.createTempDir("rename-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const initialized = initLibrary(ctx, { dir: libDir, name: "主力技能哭", activate: true });
      expect(initialized.library.displayName).toBe("主力技能哭");

      const renamed = renameLibrary(ctx, {
        libraryId: initialized.library.libraryId,
        name: "主力技能库",
      });
      expect(renamed.displayName).toBe("主力技能库");
      expect(readLibraryManifest(libDir).name).toBe("主力技能库");
      expect(listLibraries(ctx)[0]?.displayName).toBe("主力技能库");
      expect(ctx.resolveEffectiveLibrary()?.displayName).toBe("主力技能库");

      expect(() =>
        renameLibrary(ctx, { libraryId: initialized.library.libraryId, name: "   " }),
      ).toThrow(/不能为空/);
    } finally {
      ctx.close();
    }
  });

  it("supports removing an actively enabled asset when disableEnablements is explicitly confirmed", () => {
    const libDir = sandbox.createTempDir("lib-disable-remove");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libDir, activate: true });
      const assetId = createAssetId();
      const skillDir = sandbox.writeSampleSkill(path.join(libDir, "skills"), "active-removable");
      const nowIso = new Date().toISOString();
      const asset: AssetManifestEntry = {
        assetId,
        skillName: "active-removable",
        kind: "native",
        authoringMode: "handwritten",
        sourceRef: "skills/active-removable",
        activeStableSnapshotId: null,
        updatePolicy: "inherit",
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      writeLibraryAssetsFile(libDir, {
        schemaVersion: "1.0",
        defaultUpdatePolicy: "standard",
        assets: [asset],
      });

      // Simulate active managed symlink in Codex
      const linkPath = path.join(sandbox.hostDirs.codex, "active-removable");
      fs.symlinkSync(skillDir, linkPath);

      const plan = planRemoveAsset(ctx, { assetId });
      expect(plan.canRemove).toBe(false);
      expect(plan.blockingEnablements).toHaveLength(1);

      // Without disableEnablements -> still blocked
      expect(() => executeRemoveAsset(ctx, { assetId, planDigest: plan.planDigest })).toThrow(
        /仍处于启用状态/,
      );
      expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);

      // With disableEnablements: true -> unlinks symlink and removes asset cleanly
      const removed = executeRemoveAsset(ctx, {
        assetId,
        planDigest: plan.planDigest,
        disableEnablements: true,
      });
      expect(removed.removed).toBe(true);
      expect(removed.disabledPaths).toEqual([linkPath]);
      expect(fs.lstatSync(linkPath, { throwIfNoEntry: false })).toBeUndefined();
      expect(fs.existsSync(skillDir)).toBe(false);
    } finally {
      ctx.close();
    }
  });
});
