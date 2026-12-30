import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  commitSelectedFiles,
  createNativeAsset,
  createStudioEngineContext,
  executeCollect,
  executeUpdate,
  getGitFileDiff,
  getGitStatus,
  initLibrary,
  planUpdate,
  pullLibrary,
  pushLibrary,
  saveAssetTextFile,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

describe("US8 Engine: optional controlled Git sync helper, non-Git graceful fallback, 0 auto-commits & merge conflict halt (T065)", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us8-git-engine-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("degrades seamlessly with 0 errors on non-Git libraries", async () => {
    const plainLibDir = path.join(sandbox.workspaceDir, "plain-non-git-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: plainLibDir, name: "纯本地非 Git 资产库", activate: true });
      createNativeAsset(ctx, {
        skillName: "local-only-skill",
        description: "Skill managed in a plain folder without Git.",
      });

      const status = await getGitStatus(ctx);
      expect(status.isGitRepo).toBe(false);
      expect(status.hasMergeConflict).toBe(false);
      expect(status.changedFiles).toEqual([]);

      const diff = await getGitFileDiff(ctx, { filePath: "library-assets.json" });
      expect(diff.isGitRepo).toBe(false);
      expect(diff.diffText).toBe("");
    } finally {
      ctx.close();
    }
  });

  it("never auto-commits on third-party updates, commits ONLY user-selected files (leaving unselected files in worktree), supports push/pull, and halts immediately with exitCode 4 on merge conflicts", async () => {
    const bareRemoteDir = path.join(sandbox.workspaceDir, "remote-library.git");
    execFileSync("git", ["init", "--bare", "-b", "main", bareRemoteDir], { stdio: "ignore" });

    const gitLibDir = path.join(sandbox.workspaceDir, "git-library-a");
    fs.mkdirSync(gitLibDir, { recursive: true });
    execFileSync("git", ["init", "-b", "main", gitLibDir], { stdio: "ignore" });
    execFileSync("git", ["-C", gitLibDir, "config", "user.email", "owner@example.com"]);
    execFileSync("git", ["-C", gitLibDir, "config", "user.name", "Library Owner"]);
    execFileSync("git", ["-C", gitLibDir, "remote", "add", "origin", bareRemoteDir]);

    const upstreamDir = sandbox.createTempDir("third-party-upstream");
    sandbox.writeSampleSkill(upstreamDir, "audit-tool", {
      description: "Third-party audit tool v1.",
      body: "# Audit Tool v1\n",
    });

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: gitLibDir, name: "Git 同步测试库", activate: true });
      await executeCollect(ctx, {
        sourceIdOrLocator: upstreamDir,
        skillNames: ["audit-tool"],
      });

      const nativeRes = createNativeAsset(ctx, {
        skillName: "my-git-skill",
        description: "Personal native skill tracked in Git.",
        body: "# My Git Skill v1\n",
      });

      // Commit initial baseline & push to bare remote
      const initStatus = await getGitStatus(ctx);
      expect(initStatus.isGitRepo).toBe(true);
      expect(initStatus.changedFiles.length).toBeGreaterThanOrEqual(4);

      const allInitFiles = initStatus.changedFiles.map((f) => f.path);
      const initCommit = await commitSelectedFiles(ctx, {
        files: allInitFiles,
        message: "chore: initial library baseline",
        planDigest: initStatus.commitPlanDigest ?? undefined,
      });
      expect(initCommit.committed).toBe(true);
      expect(initCommit.commitSha).toMatch(/^[0-9a-f]{40}$/);

      const statusBeforePush = await getGitStatus(ctx);
      const pushRes = await pushLibrary(ctx, {
        remote: "origin",
        branch: "main",
        planDigest: statusBeforePush.pushPlanDigest ?? undefined,
      });
      expect(pushRes.pushed).toBe(true);

      const baselineCommitCount = Number(
        execFileSync("git", ["-C", gitLibDir, "rev-list", "--count", "HEAD"], {
          encoding: "utf8",
        }).trim(),
      );
      expect(baselineCommitCount).toBe(1);

      // 1. Update third-party skill -> MUST produce ZERO automatic Git commits!
      sandbox.writeSampleSkill(upstreamDir, "audit-tool", {
        description: "Third-party audit tool v2.",
        body: "# Audit Tool v2-upgraded\n",
      });
      const updPlan = await planUpdate(ctx, { batch: true });
      const updExec = await executeUpdate(ctx, {
        batch: true,
        planDigest: updPlan.planDigest,
      });
      expect(updExec.succeeded).toHaveLength(1);

      const afterUpdateCommitCount = Number(
        execFileSync("git", ["-C", gitLibDir, "rev-list", "--count", "HEAD"], {
          encoding: "utf8",
        }).trim(),
      );
      expect(afterUpdateCommitCount).toBe(1);

      // Also edit `skills/my-git-skill/SKILL.md` AND add an unselected scratch note file
      saveAssetTextFile(ctx, {
        assetId: nativeRes.asset.assetId,
        relativePath: "SKILL.md",
        content: [
          "---",
          "name: my-git-skill",
          'description: "Personal native skill tracked in Git v2."',
          "---",
          "",
          "# My Git Skill v2-edited",
          "",
        ].join("\n"),
      });
      saveAssetTextFile(ctx, {
        assetId: nativeRes.asset.assetId,
        relativePath: "references/draft-unselected.md",
        content: "# Draft Note (Do NOT commit yet)\n",
      });

      // 2. Inspect file diff & commit ONLY `skills/my-git-skill/SKILL.md` (leaving `collections.lock.json`, `library-assets.json` & `draft-unselected.md` uncommitted!)
      const skillDiff = await getGitFileDiff(ctx, {
        filePath: "skills/my-git-skill/SKILL.md",
      });
      expect(skillDiff.diffText).toContain("My Git Skill v2-edited");

      const untrackedDiff = await getGitFileDiff(ctx, {
        filePath: "skills/my-git-skill/references/draft-unselected.md",
      });
      expect(untrackedDiff.diffText).toContain("Draft Note (Do NOT commit yet)");

      const selectiveCommit = await commitSelectedFiles(ctx, {
        files: ["skills/my-git-skill/SKILL.md"],
        message: "feat(skill): update my-git-skill to v2",
      });
      expect(selectiveCommit.committed).toBe(true);
      expect(selectiveCommit.committedFiles).toEqual(["skills/my-git-skill/SKILL.md"]);

      const postSelectiveStatus = await getGitStatus(ctx);
      expect(postSelectiveStatus.ahead).toBe(1);
      const remainingPaths = postSelectiveStatus.changedFiles.map((f) => f.path);
      expect(remainingPaths).toContain("collections.lock.json");
      expect(remainingPaths).toContain("skills/my-git-skill/references/draft-unselected.md");
      expect(remainingPaths).not.toContain("skills/my-git-skill/SKILL.md");

      // Commit remaining library files so working tree is clean before testing pull & conflict
      await commitSelectedFiles(ctx, {
        files: remainingPaths,
        message: "chore: sync lock and reference note",
      });
      await pushLibrary(ctx, { remote: "origin", branch: "main" });

      // 3. Clone second peer machine B -> push clean fast-forward commit -> pullLibrary on machine A succeeds
      const peerCloneDir = path.join(sandbox.workspaceDir, "git-library-peer-b");
      execFileSync("git", ["clone", bareRemoteDir, peerCloneDir], { stdio: "ignore" });
      execFileSync("git", ["-C", peerCloneDir, "config", "user.email", "peer@example.com"]);
      execFileSync("git", ["-C", peerCloneDir, "config", "user.name", "Peer Device"]);

      const peerRefPath = path.join(
        peerCloneDir,
        "skills",
        "my-git-skill",
        "references",
        "peer-added.md",
      );
      fs.writeFileSync(peerRefPath, "# Added from Peer Device\n", "utf8");
      execFileSync("git", ["-C", peerCloneDir, "add", "."]);
      execFileSync("git", ["-C", peerCloneDir, "commit", "-m", "docs: add peer note"]);
      execFileSync("git", ["-C", peerCloneDir, "push", "origin", "main"], { stdio: "ignore" });

      const pullClean = await pullLibrary(ctx, { remote: "origin", branch: "main" });
      expect(pullClean.pulled).toBe(true);
      expect(
        fs.existsSync(
          path.join(gitLibDir, "skills", "my-git-skill", "references", "peer-added.md"),
        ),
      ).toBe(true);

      // 4. Concurrent conflicting edits on both machines -> pullLibrary MUST immediately stop automatic processing with GIT_MERGE_CONFLICT (exitCode 4)!
      fs.writeFileSync(peerRefPath, "# Conflicting Change From Peer B\n", "utf8");
      execFileSync("git", ["-C", peerCloneDir, "add", "."]);
      execFileSync("git", ["-C", peerCloneDir, "commit", "-m", "feat: peer conflicting edit"]);
      execFileSync("git", ["-C", peerCloneDir, "push", "origin", "main"], { stdio: "ignore" });

      const localRefPath = path.join(
        gitLibDir,
        "skills",
        "my-git-skill",
        "references",
        "peer-added.md",
      );
      fs.writeFileSync(localRefPath, "# Conflicting Change From Local A\n", "utf8");
      await commitSelectedFiles(ctx, {
        files: ["skills/my-git-skill/references/peer-added.md"],
        message: "feat: local conflicting edit",
      });

      await expect(pullLibrary(ctx, { remote: "origin", branch: "main" })).rejects.toMatchObject({
        code: "GIT_MERGE_CONFLICT",
        exitCode: CLI_EXIT_CODES.HEALTH_OR_GIT_CONFLICT,
      });

      // Confirm conflict state is surfaced & further automatic commit/push is blocked with exitCode 4 until user resolves externally
      const conflictStatus = await getGitStatus(ctx);
      expect(conflictStatus.hasMergeConflict).toBe(true);
      expect(conflictStatus.conflictFiles).toContain(
        "skills/my-git-skill/references/peer-added.md",
      );

      await expect(pushLibrary(ctx, { remote: "origin", branch: "main" })).rejects.toMatchObject({
        code: "GIT_MERGE_CONFLICT",
        exitCode: CLI_EXIT_CODES.HEALTH_OR_GIT_CONFLICT,
      });
    } finally {
      ctx.close();
    }
  }, 30_000);
});
