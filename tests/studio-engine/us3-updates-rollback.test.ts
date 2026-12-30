import fs from "node:fs";
import path from "node:path";
import {
  checkAssetUpdates,
  createStudioEngineContext,
  execFileSafe,
  executeCollect,
  executeEnablement,
  executeRollback,
  executeUpdate,
  getAssetUpdateDiff,
  getLibraryAssetDetail,
  initLibrary,
  listAssetRollbackHistory,
  listLibraryAssets,
  planCollect,
  planEnablement,
  planRollback,
  planUpdate,
  readLibraryAssetsFile,
  setUpdatePolicy,
  skipUpdateCandidate,
  snoozeUpdateAlert,
  updatePersonalMetadata,
  writeLibraryAssetsFile,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, createAssetId, StudioError } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RuntimeUpdateScheduler } from "../../apps/desktop/src/main/scheduler.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

async function gitCommitAll(repoDir: string, message: string): Promise<string> {
  if (!fs.existsSync(path.join(repoDir, ".git"))) {
    await execFileSafe("git", ["init", "-b", "main"], { cwd: repoDir });
    await execFileSafe("git", ["config", "user.email", "us3@example.com"], { cwd: repoDir });
    await execFileSafe("git", ["config", "user.name", "US3 Sandbox"], { cwd: repoDir });
  }
  await execFileSafe("git", ["add", "-A"], { cwd: repoDir });
  await execFileSafe("git", ["commit", "-m", message], { cwd: repoDir });
  const rev = await execFileSafe("git", ["rev-parse", "HEAD"], { cwd: repoDir });
  return rev.stdout.trim();
}

function mustExist<T>(val: T | null | undefined, label: string): T {
  if (val === null || val === undefined) {
    throw new Error(`Expected ${label} to exist`);
  }
  return val;
}

describe("US3 Engine: subpath update check, 4-level policies, batch isolation, Chinese notes preservation & rollback (T033)", () => {
  let sandbox: StudioSandbox;
  let libraryDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us3-engine-");
    libraryDir = path.join(sandbox.workspaceDir, "us3-library");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libraryDir, name: "US3 更新回退验证库", activate: true });
    } finally {
      ctx.close();
    }
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("detects single-skill subpath changes with 0 false positives on sibling commits and classifies rate-limit/offline as check-failed (AC-13)", async () => {
    const monorepoDir = sandbox.createTempDir("multi-skill-monorepo");
    sandbox.writeSampleSkill(path.join(monorepoDir, "skills"), "target-skill", {
      body: "# Target Skill v1.0\n",
      extraFiles: { "references/guide.md": "Initial guide v1\n" },
    });
    sandbox.writeSampleSkill(path.join(monorepoDir, "skills"), "sibling-skill", {
      body: "# Sibling Skill v1.0\n",
    });
    await gitCommitAll(monorepoDir, "feat: v1 monorepo");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const collectPlan = await planCollect(ctx, {
        sourceIdOrLocator: monorepoDir,
        skillNames: ["target-skill"],
      });
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: monorepoDir,
        skillNames: ["target-skill"],
        planDigest: collectPlan.planDigest,
      });
      const targetAsset = collected.assets[0];
      if (!targetAsset) throw new Error("expected targetAsset");

      // 1. Modify ONLY sibling-skill and root README in the same Git repo -> target-skill MUST stay up-to-date!
      sandbox.writeSampleSkill(path.join(monorepoDir, "skills"), "sibling-skill", {
        body: "# Sibling Skill v2.0 (unrelated change)\n",
      });
      fs.writeFileSync(path.join(monorepoDir, "README.md"), "# Monorepo Root Update\n", "utf8");
      await gitCommitAll(monorepoDir, "feat: update sibling skill only");

      const checkNoFalsePositive = await checkAssetUpdates(ctx);
      expect(checkNoFalsePositive.results).toHaveLength(1);
      expect(checkNoFalsePositive.results[0]?.status).toBe("up-to-date");
      expect(checkNoFalsePositive.results[0]?.candidateTreeSha256).toBeNull();

      // 2. Now modify target-skill's own subpath -> detected as update-available with file-level diff
      sandbox.writeSampleSkill(path.join(monorepoDir, "skills"), "target-skill", {
        body: "# Target Skill v2.0\n",
        extraFiles: {
          "references/guide.md": "Updated guide v2\n",
          "references/checklist.md": "New checklist file\n",
        },
      });
      await gitCommitAll(monorepoDir, "feat: target-skill v2");

      const checkAvailable = await checkAssetUpdates(ctx);
      expect(checkAvailable.results[0]?.status).toBe("update-available");
      expect(checkAvailable.results[0]?.candidateTreeSha256).toMatch(/^[a-f0-9]{64}$/);

      const diff = await getAssetUpdateDiff(ctx, { assetId: targetAsset.assetId });
      expect(diff.files.map((f) => `${f.status}:${f.path}`).sort()).toEqual([
        "added:references/checklist.md",
        "modified:SKILL.md",
        "modified:references/guide.md",
      ]);
      expect(diff.unifiedDiff).toContain("+Updated guide v2");

      // Current active version MUST NOT change before explicit update confirmation
      const currentLink = ctx.managedStore.getExternalCurrentSkillLink(
        targetAsset.assetId,
        "target-skill",
      );
      expect(fs.readFileSync(path.join(currentLink, "SKILL.md"), "utf8")).toContain(
        "Target Skill v1.0",
      );

      // 3. Simulate HTTP 429 rate-limit / offline upstream -> classified as check-failed (NOT up-to-date!)
      const rateLimitedCtx = createStudioEngineContext({
        env: {
          ...sandbox.env,
          SKILL_STUDIO_SIMULATE_UPSTREAM_FAILURE: "HTTP 429 API rate limit exceeded",
        },
      });
      try {
        const failedCheck = await checkAssetUpdates(rateLimitedCtx);
        expect(failedCheck.results[0]?.status).toBe("check-failed");
        expect(failedCheck.results[0]?.errorCategory).toBe("RATE_LIMITED");
        // Existing working version remains intact
        expect(fs.readFileSync(path.join(currentLink, "SKILL.md"), "utf8")).toContain(
          "Target Skill v1.0",
        );
      } finally {
        rateLimitedCtx.close();
      }
    } finally {
      ctx.close();
    }
  });

  it("enforces 4-level update policy matrix (standard / cautious / locked / paused + inherit + skip + snooze) (AC-14)", async () => {
    const upstreamDir = sandbox.createTempDir("policy-upstream");
    for (const name of ["std-skill", "cautious-skill", "locked-skill", "paused-skill"]) {
      sandbox.writeSampleSkill(upstreamDir, name, { body: `# ${name} v1\n` });
    }
    await gitCommitAll(upstreamDir, "feat: v1 all four skills");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const cPlan = await planCollect(ctx, {
        sourceIdOrLocator: upstreamDir,
        skillNames: ["std-skill", "cautious-skill", "locked-skill", "paused-skill"],
      });
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: upstreamDir,
        skillNames: ["std-skill", "cautious-skill", "locked-skill", "paused-skill"],
        planDigest: cPlan.planDigest,
      });

      const byName = new Map(collected.assets.map((a) => [a.skillName, a.assetId]));
      const stdId = mustExist(byName.get("std-skill"), "stdId");
      const cautiousId = mustExist(byName.get("cautious-skill"), "cautiousId");
      const lockedId = mustExist(byName.get("locked-skill"), "lockedId");
      const pausedId = mustExist(byName.get("paused-skill"), "pausedId");

      // Global default = cautious; std-skill overrides with standard; cautious-skill uses inherit; locked & paused override explicitly
      setUpdatePolicy(ctx, { target: "global", policy: "cautious" });
      setUpdatePolicy(ctx, { target: stdId, policy: "standard" });
      setUpdatePolicy(ctx, { target: cautiousId, policy: "inherit" });
      setUpdatePolicy(ctx, { target: lockedId, policy: "locked" });
      setUpdatePolicy(ctx, { target: pausedId, policy: "paused" });

      // Publish v2 upstream for all 4 skills
      for (const name of ["std-skill", "cautious-skill", "locked-skill", "paused-skill"]) {
        sandbox.writeSampleSkill(upstreamDir, name, { body: `# ${name} v2\n` });
      }
      await gitCommitAll(upstreamDir, "feat: v2 all four skills");

      // General / periodic check: checks standard, cautious (inherited), and locked; skips paused!
      const generalCheck = await checkAssetUpdates(ctx);
      const checkedIds = generalCheck.results.map((r) => r.assetId);
      expect(checkedIds).toContain(stdId);
      expect(checkedIds).toContain(cautiousId);
      expect(checkedIds).toContain(lockedId);
      expect(checkedIds).not.toContain(pausedId);
      expect(generalCheck.skippedPausedAssetIds).toContain(pausedId);

      // Alert visibility: locked does NOT alert; snoozing cautious suppresses alert; skipping std candidate suppresses alert & batch
      const stdResult = mustExist(
        generalCheck.results.find((r) => r.assetId === stdId),
        "stdResult",
      );
      const lockedResult = mustExist(
        generalCheck.results.find((r) => r.assetId === lockedId),
        "lockedResult",
      );
      expect(stdResult.shouldAlert).toBe(true);
      expect(lockedResult.shouldAlert).toBe(false);

      snoozeUpdateAlert(ctx, { assetId: cautiousId, snoozeHours: 24 });
      const afterSnoozeCheck = await checkAssetUpdates(ctx);
      expect(afterSnoozeCheck.results.find((r) => r.assetId === cautiousId)?.shouldAlert).toBe(
        false,
      );

      // Batch update plan: ONLY stdId is eligible (cautious, locked, paused excluded from batch!)
      const batchPlan = await planUpdate(ctx, { batch: true });
      expect(batchPlan.eligibleItems.map((i) => i.assetId)).toEqual([stdId]);
      expect(batchPlan.skippedItems.map((i) => i.assetId).sort()).toEqual(
        [cautiousId, lockedId, pausedId].sort(),
      );

      // Skip candidate version on stdId -> now stdId is also excluded from batch!
      skipUpdateCandidate(ctx, {
        assetId: stdId,
        candidateTreeSha256: stdResult.candidateTreeSha256,
      });
      const batchPlanAfterSkip = await planUpdate(ctx, { batch: true });
      expect(batchPlanAfterSkip.eligibleItems).toHaveLength(0);

      // Clear skip on stdId
      skipUpdateCandidate(ctx, { assetId: stdId, candidateTreeSha256: null });

      // Single update on lockedId MUST be blocked until unlocked
      await expect(
        executeUpdate(ctx, { assetIds: [lockedId], batch: false }),
      ).rejects.toMatchObject({
        code: "CONFLICT_BLOCKED",
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });

      // Single update on pausedId BEFORE manual check is blocked; AFTER manual check succeeds!
      await expect(
        executeUpdate(ctx, { assetIds: [pausedId], batch: false }),
      ).rejects.toMatchObject({
        code: "CONFLICT_BLOCKED",
      });
      const manualPausedCheck = await checkAssetUpdates(ctx, { assetIds: [pausedId] });
      expect(manualPausedCheck.results[0]?.status).toBe("update-available");
      const singlePausedPlan = await planUpdate(ctx, { assetIds: [pausedId], batch: false });
      const singlePausedExec = await executeUpdate(ctx, {
        assetIds: [pausedId],
        batch: false,
        planDigest: singlePausedPlan.planDigest,
      });
      expect(singlePausedExec.succeeded.map((s) => s.assetId)).toEqual([pausedId]);

      // Single update on cautiousId works directly
      const singleCautiousPlan = await planUpdate(ctx, { assetIds: [cautiousId], batch: false });
      const singleCautiousExec = await executeUpdate(ctx, {
        assetIds: [cautiousId],
        batch: false,
        planDigest: singleCautiousPlan.planDigest,
      });
      expect(singleCautiousExec.succeeded.map((s) => s.assetId)).toEqual([cautiousId]);

      // Unlock lockedId -> single update now succeeds
      setUpdatePolicy(ctx, { target: lockedId, policy: "standard" });
      const unlockedPlan = await planUpdate(ctx, { assetIds: [lockedId], batch: false });
      const unlockedExec = await executeUpdate(ctx, {
        assetIds: [lockedId],
        batch: false,
        planDigest: unlockedPlan.planDigest,
      });
      expect(unlockedExec.succeeded.map((s) => s.assetId)).toEqual([lockedId]);
    } finally {
      ctx.close();
    }
  });

  it("isolates batch failures & local tampering, preserves host enablements & Chinese personal metadata 100%, and supports rollback with missing-material block (AC-03, AC-15, AC-16)", async () => {
    const repoOk = sandbox.createTempDir("batch-repo-ok");
    sandbox.writeSampleSkill(repoOk, "clean-upgrade", { body: "# Clean Upgrade v1.0\n" });
    sandbox.writeSampleSkill(repoOk, "tampered-skill", { body: "# Tampered Skill v1.0\n" });
    await gitCommitAll(repoOk, "feat: repoOk v1");

    const repoFlaky = sandbox.createTempDir("batch-repo-flaky");
    sandbox.writeSampleSkill(repoFlaky, "flaky-skill", { body: "# Flaky Skill v1.0\n" });
    await gitCommitAll(repoFlaky, "feat: repoFlaky v1");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const p1 = await planCollect(ctx, {
        sourceIdOrLocator: repoOk,
        skillNames: ["clean-upgrade", "tampered-skill"],
      });
      const c1 = await executeCollect(ctx, {
        sourceIdOrLocator: repoOk,
        skillNames: ["clean-upgrade", "tampered-skill"],
        planDigest: p1.planDigest,
      });
      const cleanAsset = mustExist(
        c1.assets.find((a) => a.skillName === "clean-upgrade"),
        "cleanAsset",
      );
      const tamperedAsset = mustExist(
        c1.assets.find((a) => a.skillName === "tampered-skill"),
        "tamperedAsset",
      );
      const initialCleanSha = mustExist(
        c1.locks.find((l) => l.assetId === cleanAsset.assetId),
        "initialCleanLock",
      ).lockedTreeSha256;

      const p2 = await planCollect(ctx, {
        sourceIdOrLocator: repoFlaky,
        skillNames: ["flaky-skill"],
      });
      const c2 = await executeCollect(ctx, {
        sourceIdOrLocator: repoFlaky,
        skillNames: ["flaky-skill"],
        planDigest: p2.planDigest,
      });
      const flakyAsset = mustExist(c2.assets[0], "flakyAsset");

      // Attach rich Chinese personal metadata + enable clean-upgrade in Codex + reference it from a composite workflow
      updatePersonalMetadata(ctx, {
        assetId: cleanAsset.assetId,
        zhName: "平滑升级专家",
        purposeSummary: "验证升级后中文知识零丢失",
        category: "核心维护",
        tags: ["无损升级", "回退安全"],
        notesMarkdown: "这是一段绝对不能被上游升级覆盖的个人中文备注！",
      });

      const enPlan = planEnablement(ctx, {
        action: "enable",
        assetId: cleanAsset.assetId,
        targets: ["codex"],
        scope: "global",
      });
      executeEnablement(ctx, {
        action: "enable",
        assetId: cleanAsset.assetId,
        targets: ["codex"],
        scope: "global",
        planDigest: enPlan.planDigest,
      });

      // Add a composite workflow referencing clean-upgrade to verify affectedWorkflows report & 0 workflow mutation
      const wfId = createAssetId();
      sandbox.writeSampleSkill(path.join(libraryDir, "skills"), "release-pipeline", {
        body: "# Release Pipeline v1.0\n",
      });
      const assetsBefore = readLibraryAssetsFile(libraryDir);
      writeLibraryAssetsFile(libraryDir, {
        ...assetsBefore,
        assets: [
          ...assetsBefore.assets,
          {
            assetId: wfId,
            skillName: "release-pipeline",
            kind: "composite",
            authoringMode: "handwritten",
            sourceRef: "skills/release-pipeline",
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            portableDependencies: [{ slotKey: "upgrader", skillName: "clean-upgrade" }],
            createdAt: "2026-12-30T00:00:00.000Z",
            updatedAt: "2026-12-30T00:00:00.000Z",
          },
        ],
      });

      // Publish v2 in both repos
      sandbox.writeSampleSkill(repoOk, "clean-upgrade", { body: "# Clean Upgrade v2.0\n" });
      sandbox.writeSampleSkill(repoOk, "tampered-skill", { body: "# Tampered Skill v2.0\n" });
      await gitCommitAll(repoOk, "feat: repoOk v2");

      sandbox.writeSampleSkill(repoFlaky, "flaky-skill", { body: "# Flaky Skill v2.0\n" });
      await gitCommitAll(repoFlaky, "feat: repoFlaky v2");

      await checkAssetUpdates(ctx);

      // Locally tamper with tampered-skill inside L2 managed directory
      const tamperedCurrent = ctx.managedStore.getExternalCurrentSkillLink(
        tamperedAsset.assetId,
        "tampered-skill",
      );
      fs.appendFileSync(path.join(tamperedCurrent, "SKILL.md"), "\nLocal unauthorized edit!\n");

      const batchPlan = await planUpdate(ctx, { batch: true });
      // tampered-skill is detected as local-modified / needsManualReview; affectedWorkflows includes release-pipeline
      expect(batchPlan.needsManualReviewItems.map((i) => i.assetId)).toEqual([
        tamperedAsset.assetId,
      ]);
      expect(batchPlan.affectedWorkflows.map((w) => w.workflowSkillName)).toContain(
        "release-pipeline",
      );

      // Break repoFlaky right before executeUpdate to simulate mid-batch upstream outage!
      fs.rmSync(repoFlaky, { recursive: true, force: true });

      const batchResult = await executeUpdate(ctx, {
        batch: true,
        planDigest: batchPlan.planDigest,
      });

      expect(batchResult.succeeded.map((i) => i.assetId)).toEqual([cleanAsset.assetId]);
      expect(batchResult.needsManualReview.map((i) => i.assetId)).toEqual([tamperedAsset.assetId]);
      expect(batchResult.failed.map((i) => i.assetId)).toEqual([flakyAsset.assetId]);

      // 1. clean-upgrade upgraded to v2.0, Codex host symlink automatically reads v2.0, and Chinese notes 100% preserved!
      const codexInstalledMd = path.join(sandbox.hostDirs.codex, "clean-upgrade", "SKILL.md");
      expect(fs.readFileSync(codexInstalledMd, "utf8")).toContain("Clean Upgrade v2.0");

      const detailAfterUpgrade = getLibraryAssetDetail(ctx, {
        assetId: cleanAsset.assetId,
        recordView: false,
      });
      expect(detailAfterUpgrade.personalMeta.zhName).toBe("平滑升级专家");
      expect(detailAfterUpgrade.personalMeta.notesMarkdown).toBe(
        "这是一段绝对不能被上游升级覆盖的个人中文备注！",
      );
      expect(detailAfterUpgrade.personalMeta.tags).toEqual(["无损升级", "回退安全"]);
      expect(
        listLibraryAssets(ctx, { search: "绝对不能被上游升级覆盖" }).map((a) => a.asset.assetId),
      ).toEqual([cleanAsset.assetId]);

      // Composite workflow source was NOT modified by dependency upgrade
      expect(
        fs.readFileSync(path.join(libraryDir, "skills", "release-pipeline", "SKILL.md"), "utf8"),
      ).toContain("Release Pipeline v1.0");

      // 2. tampered-skill preserved its local modification untouched
      expect(fs.readFileSync(path.join(tamperedCurrent, "SKILL.md"), "utf8")).toContain(
        "Local unauthorized edit!",
      );

      // 3. flaky-skill preserved its v1.0 working revision despite upstream outage
      const flakyCurrent = ctx.managedStore.getExternalCurrentSkillLink(
        flakyAsset.assetId,
        "flaky-skill",
      );
      expect(fs.readFileSync(path.join(flakyCurrent, "SKILL.md"), "utf8")).toContain(
        "Flaky Skill v1.0",
      );

      // 4. Single-asset rollback of clean-upgrade back to initialCleanSha (v1.0)
      const history = listAssetRollbackHistory(ctx, { assetId: cleanAsset.assetId });
      expect(history.entries.length).toBeGreaterThanOrEqual(2);
      expect(history.entries.some((e) => e.revisionId === initialCleanSha)).toBe(true);

      const rbPlan = planRollback(ctx, {
        assetId: cleanAsset.assetId,
        targetRevisionOrSnapshotId: initialCleanSha,
      });
      const rbExec = executeRollback(ctx, {
        assetId: cleanAsset.assetId,
        targetRevisionOrSnapshotId: initialCleanSha,
        planDigest: rbPlan.planDigest,
      });
      expect(rbExec.rolledBack).toBe(true);
      expect(fs.readFileSync(codexInstalledMd, "utf8")).toContain("Clean Upgrade v1.0");

      // 5. Corrupted / missing rollback material MUST fail with RECOVERY_MATERIAL_INVALID (exitCode 3) and preserve v1.0!
      expect(() =>
        executeRollback(ctx, {
          assetId: cleanAsset.assetId,
          targetRevisionOrSnapshotId: "f".repeat(64),
        }),
      ).toThrowError(StudioError);

      try {
        executeRollback(ctx, {
          assetId: cleanAsset.assetId,
          targetRevisionOrSnapshotId: "f".repeat(64),
        });
      } catch (err) {
        expect((err as StudioError).code).toBe("RECOVERY_MATERIAL_INVALID");
        expect((err as StudioError).exitCode).toBe(CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE);
      }
      expect(fs.readFileSync(codexInstalledMd, "utf8")).toContain("Clean Upgrade v1.0");
    } finally {
      ctx.close();
    }
  });

  it("runs RuntimeUpdateScheduler asynchronously on overdue startup and destroys all timers on stop() (FR-011)", async () => {
    const repoDir = sandbox.createTempDir("scheduler-repo");
    sandbox.writeSampleSkill(repoDir, "scheduled-skill", { body: "# Scheduled Skill v1\n" });

    const ctx = createStudioEngineContext({ env: sandbox.env });
    const scheduler = new RuntimeUpdateScheduler(() => ctx, {
      startupDelayMs: 25,
      nowFn: () => Date.parse("2026-12-30T12:00:00.000Z"),
    });
    try {
      const p = await planCollect(ctx, {
        sourceIdOrLocator: repoDir,
        skillNames: ["scheduled-skill"],
      });
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: repoDir,
        skillNames: ["scheduled-skill"],
        planDigest: p.planDigest,
      });
      const assetId = mustExist(collected.assets[0], "scheduledAsset").assetId;

      // Seed overdue lastAutoCheckAt (8 hours ago vs default 6h interval) and bump upstream to v2
      ctx.sqliteStore.setSetting("lastAutoCheckAt", "2026-12-30T03:00:00.000Z");
      sandbox.writeSampleSkill(repoDir, "scheduled-skill", { body: "# Scheduled Skill v2\n" });

      scheduler.start();
      expect(scheduler.isActive).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 120));
      const candidate = ctx.sqliteStore.getUpdateCandidate(assetId);
      expect(candidate?.lastCheckStatus).toBe("update-available");

      scheduler.stop();
      expect(scheduler.isActive).toBe(false);
    } finally {
      scheduler.stop();
      ctx.close();
    }
  });
});
