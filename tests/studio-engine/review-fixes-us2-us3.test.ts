import fs from "node:fs";
import path from "node:path";
import {
  addSource,
  checkAssetUpdates,
  createStudioEngineContext,
  execFileSafe,
  executeCollect,
  executeRollback,
  executeUpdate,
  getLibraryOverviewSummary,
  initLibrary,
  listSourceDiscoveries,
  planCollect,
  planRollback,
  planUpdate,
  readCollectionsLockFile,
  setSourceFollowed,
  setSourceFollowedWithDiscovery,
  setUpdatePolicy,
  skipUpdateCandidate,
  waitForFileMutexRelease,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, StudioError } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

function mustExist<T>(val: T | null | undefined, label: string): T {
  if (val === null || val === undefined) {
    throw new Error(`Expected ${label} to exist`);
  }
  return val;
}

async function git(repoDir: string, args: readonly string[]): Promise<string> {
  const res = await execFileSafe("git", args, { cwd: repoDir });
  if (res.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${res.stderr}`);
  }
  return res.stdout.trim();
}

async function gitCommitAll(repoDir: string, message: string): Promise<string> {
  if (!fs.existsSync(path.join(repoDir, ".git"))) {
    await git(repoDir, ["init", "-b", "main"]);
    await git(repoDir, ["config", "user.email", "review-fix@example.com"]);
    await git(repoDir, ["config", "user.name", "Review Fix Sandbox"]);
  }
  await git(repoDir, ["add", "-A"]);
  await git(repoDir, ["commit", "-m", message]);
  return await git(repoDir, ["rev-parse", "HEAD"]);
}

describe("Code review regression fixes for US2 / US3 engine", () => {
  let sandbox: StudioSandbox;
  let libraryDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-review-fixes-");
    libraryDir = path.join(sandbox.workspaceDir, "review-fix-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libraryDir, name: "Review Fix Library", activate: true });
    } finally {
      ctx.close();
    }
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("[#1] rollback restores lockedCommitSha matching the restored tree revision", async () => {
    const repoDir = sandbox.createTempDir("commit-sha-repo");
    sandbox.writeSampleSkill(repoDir, "sha-tool", { body: "# Sha Tool v1\n" });
    const commitV1 = await gitCommitAll(repoDir, "v1");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const plan = await planCollect(ctx, { sourceIdOrLocator: repoDir, skillNames: ["sha-tool"] });
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: repoDir,
        skillNames: ["sha-tool"],
        planDigest: plan.planDigest,
      });
      const assetId = mustExist(collected.assets[0], "asset").assetId;
      const v1Tree = mustExist(collected.locks[0], "lock").lockedTreeSha256;
      expect(collected.locks[0]?.lockedCommitSha).toBe(commitV1);

      sandbox.writeSampleSkill(repoDir, "sha-tool", { body: "# Sha Tool v2\n" });
      const commitV2 = await gitCommitAll(repoDir, "v2");
      await checkAssetUpdates(ctx);
      const upPlan = await planUpdate(ctx, { assetIds: [assetId], batch: false });
      const upRes = await executeUpdate(ctx, {
        assetIds: [assetId],
        batch: false,
        planDigest: upPlan.planDigest,
      });
      expect(upRes.succeeded).toHaveLength(1);
      expect(readCollectionsLockFile(libraryDir).entries[0]?.lockedCommitSha).toBe(commitV2);

      const rbPlan = planRollback(ctx, { assetId, targetRevisionOrSnapshotId: v1Tree });
      executeRollback(ctx, {
        assetId,
        targetRevisionOrSnapshotId: v1Tree,
        planDigest: rbPlan.planDigest,
      });

      const lockAfter = mustExist(readCollectionsLockFile(libraryDir).entries[0], "lockAfter");
      expect(lockAfter.lockedTreeSha256).toBe(v1Tree);
      expect(lockAfter.lockedCommitSha).toBe(commitV1);
      expect(ctx.sqliteStore.getUpdateCandidate(assetId)?.currentRevisionSha).toBe(commitV1);
    } finally {
      ctx.close();
    }
  });

  it("[#2] rejects ambiguous same-name subpaths and collects the exact requested subpath", async () => {
    const repoDir = sandbox.createTempDir("dup-name-repo");
    sandbox.writeSampleSkill(path.join(repoDir, "a"), "dup-skill", { body: "# Variant A\n" });
    sandbox.writeSampleSkill(path.join(repoDir, "b"), "dup-skill", { body: "# Variant B\n" });

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      let caught: unknown;
      try {
        await planCollect(ctx, { sourceIdOrLocator: repoDir, skillNames: ["dup-skill"] });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(StudioError);
      expect((caught as StudioError).exitCode).toBe(CLI_EXIT_CODES.INVALID_ARGUMENT);
      expect((caught as StudioError).details?.candidateSubPaths).toEqual([
        "a/dup-skill",
        "b/dup-skill",
      ]);

      const plan = await planCollect(ctx, {
        sourceIdOrLocator: repoDir,
        skillSubPaths: ["b/dup-skill"],
      });
      expect(plan.items.map((i) => i.skillSubPath)).toEqual(["b/dup-skill"]);

      const res = await executeCollect(ctx, {
        sourceIdOrLocator: repoDir,
        skillSubPaths: ["b/dup-skill"],
        planDigest: plan.planDigest,
      });
      expect(res.locks[0]?.skillSubPath).toBe("b/dup-skill");
      const current = ctx.managedStore.getExternalCurrentSkillLink(
        mustExist(res.assets[0], "asset").assetId,
        "dup-skill",
      );
      expect(fs.readFileSync(path.join(current, "SKILL.md"), "utf8")).toContain("Variant B");

      await expect(
        planCollect(ctx, { sourceIdOrLocator: repoDir, skillSubPaths: ["c/missing"] }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    } finally {
      ctx.close();
    }
  });

  it("[#3] batch update materializes a multi-skill git source once while isolating per-asset failures", async () => {
    const repoDir = sandbox.createTempDir("batch-once-repo");
    sandbox.writeSampleSkill(repoDir, "alpha-skill", { body: "# Alpha v1\n" });
    sandbox.writeSampleSkill(repoDir, "beta-skill", { body: "# Beta v1\n" });
    sandbox.writeSampleSkill(repoDir, "gamma-skill", { body: "# Gamma v1\n" });
    await gitCommitAll(repoDir, "v1");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const added = await addSource(ctx, { locator: repoDir, defaultRef: "main" });
      const collectPlan = await planCollect(ctx, {
        sourceIdOrLocator: added.source.sourceId,
        skillNames: ["alpha-skill", "beta-skill", "gamma-skill"],
      });
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: added.source.sourceId,
        skillNames: ["alpha-skill", "beta-skill", "gamma-skill"],
        planDigest: collectPlan.planDigest,
      });
      const betaLockV1 = mustExist(
        collected.locks.find((l) => l.skillSubPath === "beta-skill"),
        "betaLockV1",
      );

      sandbox.writeSampleSkill(repoDir, "alpha-skill", { body: "# Alpha v2\n" });
      sandbox.writeSampleSkill(repoDir, "beta-skill", { body: "# Beta v2\n" });
      sandbox.writeSampleSkill(repoDir, "gamma-skill", { body: "# Gamma v2\n" });
      await gitCommitAll(repoDir, "v2");

      await checkAssetUpdates(ctx);
      const batchPlan = await planUpdate(ctx, { batch: true });
      expect(batchPlan.eligibleItems).toHaveLength(3);

      // Remove beta-skill upstream after plan generation to exercise per-asset fault isolation
      fs.rmSync(path.join(repoDir, "beta-skill"), { recursive: true, force: true });
      await gitCommitAll(repoDir, "remove beta-skill");

      let materializeTempCount = 0;
      const origMkdtempSync = fs.mkdtempSync.bind(fs);
      const mkdtempSpy = vi.spyOn(fs, "mkdtempSync").mockImplementation((prefix, options) => {
        if (String(prefix).includes("skill-studio-src-")) {
          materializeTempCount += 1;
        }
        return origMkdtempSync(prefix, options);
      });

      try {
        const res = await executeUpdate(ctx, {
          batch: true,
          planDigest: batchPlan.planDigest,
        });
        expect(materializeTempCount).toBe(1);
        expect(res.succeeded.map((s) => s.skillName).sort()).toEqual([
          "alpha-skill",
          "gamma-skill",
        ]);
        expect(res.failed).toHaveLength(1);
        expect(res.failed[0]?.skillName).toBe("beta-skill");
        expect(res.failed[0]?.preservedTreeSha256).toBe(betaLockV1.lockedTreeSha256);

        const betaCurrent = ctx.managedStore.getExternalCurrentSkillLink(
          betaLockV1.assetId,
          "beta-skill",
        );
        expect(fs.readFileSync(path.join(betaCurrent, "SKILL.md"), "utf8")).toContain("Beta v1");
      } finally {
        mkdtempSpy.mockRestore();
      }
    } finally {
      ctx.close();
    }
  });

  it("[#4] update check resolves the exact registered source branch by sourceId, not by locator", async () => {
    const repoDir = sandbox.createTempDir("branch-repo");
    sandbox.writeSampleSkill(repoDir, "branch-tool", { body: "# Branch Tool base\n" });
    await gitCommitAll(repoDir, "base on main");
    await git(repoDir, ["checkout", "-b", "next"]);
    sandbox.writeSampleSkill(repoDir, "branch-tool", { body: "# Branch Tool next v1\n" });
    await gitCommitAll(repoDir, "next v1");
    await git(repoDir, ["checkout", "main"]);

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      // Register the "next" branch first, collect from it, then register "main" second
      const nextSource = await addSource(ctx, { locator: repoDir, defaultRef: "next" });
      await addSource(ctx, { locator: repoDir, defaultRef: "main" });

      const plan = await planCollect(ctx, {
        sourceIdOrLocator: nextSource.source.sourceId,
        skillNames: ["branch-tool"],
      });
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: nextSource.source.sourceId,
        skillNames: ["branch-tool"],
        planDigest: plan.planDigest,
      });
      const assetId = mustExist(collected.assets[0], "asset").assetId;

      // Commit only on main -> asset tracking "next" must stay up-to-date
      sandbox.writeSampleSkill(repoDir, "branch-tool", { body: "# Branch Tool main v2\n" });
      await gitCommitAll(repoDir, "main v2");
      const check1 = await checkAssetUpdates(ctx, { assetIds: [assetId] });
      expect(check1.results[0]?.status).toBe("up-to-date");

      // Commit on next -> asset detects update
      await git(repoDir, ["checkout", "next"]);
      sandbox.writeSampleSkill(repoDir, "branch-tool", { body: "# Branch Tool next v2\n" });
      await gitCommitAll(repoDir, "next v2");
      await git(repoDir, ["checkout", "main"]);
      const check2 = await checkAssetUpdates(ctx, { assetIds: [assetId] });
      expect(check2.results[0]?.status).toBe("update-available");
    } finally {
      ctx.close();
    }
  });

  it("[#5] waits for a foreign write lock asynchronously without blocking the event loop", async () => {
    const lockPath = path.join(sandbox.appDataDir, "state", "studio-write.lock");
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    fs.writeFileSync(
      lockPath,
      JSON.stringify({ pid: process.pid, token: "foreign-holder", acquiredAtMs: Date.now() }),
    );

    let timerFired = false;
    setTimeout(() => {
      timerFired = true;
    }, 20);
    setTimeout(() => {
      fs.rmSync(lockPath, { force: true });
    }, 120);

    await waitForFileMutexRelease(lockPath, { timeoutMs: 2_000 });
    expect(timerFired).toBe(true);
    expect(fs.existsSync(lockPath)).toBe(false);

    fs.writeFileSync(
      lockPath,
      JSON.stringify({ pid: process.pid, token: "foreign-holder", acquiredAtMs: Date.now() }),
    );
    await expect(waitForFileMutexRelease(lockPath, { timeoutMs: 80 })).rejects.toMatchObject({
      code: "CONFLICT_BLOCKED",
    });
    fs.rmSync(lockPath, { force: true });
  });

  it("[#6] re-following a source immediately repopulates its discovery list", async () => {
    const repoDir = sandbox.createTempDir("refollow-repo");
    sandbox.writeSampleSkill(repoDir, "first-skill");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const added = await addSource(ctx, { locator: repoDir, followed: true });
      setSourceFollowed(ctx, { sourceId: added.source.sourceId, followed: false });
      expect(listSourceDiscoveries(ctx)).toHaveLength(0);

      sandbox.writeSampleSkill(repoDir, "second-skill");
      const res = await setSourceFollowedWithDiscovery(ctx, {
        sourceId: added.source.sourceId,
        followed: true,
      });
      expect(res.source.followed).toBe(true);
      expect(res.refresh?.uncollectedDiscoveries.map((d) => d.skillName)).toEqual([
        "first-skill",
        "second-skill",
      ]);
      expect(listSourceDiscoveries(ctx).map((d) => d.skillName)).toEqual([
        "first-skill",
        "second-skill",
      ]);
    } finally {
      ctx.close();
    }
  });

  it("[#7] overview pendingUpdatesCount honors locked policy, skipped candidates, and snooze", async () => {
    const repoDir = sandbox.createTempDir("overview-repo");
    sandbox.writeSampleSkill(repoDir, "alert-tool", { body: "# Alert v1\n" });
    sandbox.writeSampleSkill(repoDir, "locked-tool", { body: "# Locked v1\n" });
    await gitCommitAll(repoDir, "v1");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const plan = await planCollect(ctx, {
        sourceIdOrLocator: repoDir,
        skillNames: ["alert-tool", "locked-tool"],
      });
      const res = await executeCollect(ctx, {
        sourceIdOrLocator: repoDir,
        skillNames: ["alert-tool", "locked-tool"],
        planDigest: plan.planDigest,
      });
      const alertId = mustExist(
        res.assets.find((a) => a.skillName === "alert-tool"),
        "alert",
      ).assetId;
      const lockedId = mustExist(
        res.assets.find((a) => a.skillName === "locked-tool"),
        "locked",
      ).assetId;
      setUpdatePolicy(ctx, { target: lockedId, policy: "locked" });

      sandbox.writeSampleSkill(repoDir, "alert-tool", { body: "# Alert v2\n" });
      sandbox.writeSampleSkill(repoDir, "locked-tool", { body: "# Locked v2\n" });
      await gitCommitAll(repoDir, "v2");
      const check = await checkAssetUpdates(ctx);
      expect(check.results.every((r) => r.status === "update-available")).toBe(true);

      expect(getLibraryOverviewSummary(ctx).pendingUpdatesCount).toBe(1);

      const alertCandidate = mustExist(
        check.results.find((r) => r.assetId === alertId)?.candidateTreeSha256,
        "alertCandidate",
      );
      skipUpdateCandidate(ctx, { assetId: alertId, candidateTreeSha256: alertCandidate });
      expect(getLibraryOverviewSummary(ctx).pendingUpdatesCount).toBe(0);
    } finally {
      ctx.close();
    }
  });
});
