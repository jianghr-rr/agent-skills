import fs from "node:fs";
import path from "node:path";
import {
  addSource,
  clearKeychainGitHubToken,
  createStudioEngineContext,
  execFileSafe,
  executeCollect,
  executeEnablement,
  getGitHubAuthStatus,
  initLibrary,
  listRegisteredProjects,
  listSourceDiscoveries,
  listSources,
  planCollect,
  planEnablement,
  readCollectionsLockFile,
  readLibraryAssetsFile,
  readSourcesFile,
  refreshSourceDiscoveries,
  registerProject,
  resolveGitHubCredential,
  saveKeychainGitHubToken,
  setSourceFollowed,
  unregisterProject,
  writeLibraryAssetsFile,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, createAssetId, StudioError } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

function collectAllFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) {
      continue;
    }
    if (stat.isDirectory()) {
      out.push(...collectAllFilesRecursive(full));
    } else if (stat.isFile()) {
      out.push(full);
    }
  }
  return out;
}

async function initGitRepoWithCommit(repoDir: string, message = "initial"): Promise<string> {
  await execFileSafe("git", ["init", "-b", "main"], { cwd: repoDir });
  await execFileSafe("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
  await execFileSafe("git", ["config", "user.name", "Sandbox Tester"], { cwd: repoDir });
  await execFileSafe("git", ["add", "-A"], { cwd: repoDir });
  await execFileSafe("git", ["commit", "-m", message], { cwd: repoDir });
  const rev = await execFileSafe("git", ["rev-parse", "HEAD"], { cwd: repoDir });
  return rev.stdout.trim();
}

describe("US2 Engine: source follow/discovery, selective collect, same-name coexistence & multi-host enablement (T025)", () => {
  let sandbox: StudioSandbox;
  let libraryDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us2-engine-");
    libraryDir = path.join(sandbox.workspaceDir, "us2-library");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libraryDir, name: "US2 核心验证库", activate: true });
    } finally {
      ctx.close();
    }
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("rejects invalid/empty/escaping-symlink sources and never executes source scripts (AC-06)", async () => {
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      await expect(addSource(ctx, { locator: "ftp://invalid-host/repo" })).rejects.toMatchObject({
        exitCode: CLI_EXIT_CODES.INVALID_ARGUMENT,
      });

      const emptyDir = sandbox.createTempDir("empty-source");
      await expect(addSource(ctx, { locator: emptyDir })).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
        exitCode: CLI_EXIT_CODES.INVALID_ARGUMENT,
      });

      // Escaping symlink inside a skill directory MUST be rejected
      const maliciousDir = sandbox.createTempDir("malicious-source");
      const badSkillDir = sandbox.writeSampleSkill(maliciousDir, "escape-skill");
      fs.symlinkSync(sandbox.homeDir, path.join(badSkillDir, "escaped-link"));
      await expect(addSource(ctx, { locator: maliciousDir })).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
      });

      // Executable script inside a valid source MUST NEVER be executed during add/refresh/collect
      const scriptRepoDir = sandbox.createTempDir("script-source");
      const markerPath = path.join(sandbox.workspaceDir, "pwned-marker.txt");
      sandbox.writeSampleSkill(scriptRepoDir, "safe-tool", {
        extraFiles: {
          "scripts/install.sh": `#!/bin/sh\necho pwned > "${markerPath}"\n`,
          "package.json": JSON.stringify({
            name: "safe-tool",
            scripts: { postinstall: `echo pwned > "${markerPath}"` },
          }),
        },
      });
      fs.chmodSync(path.join(scriptRepoDir, "safe-tool", "scripts", "install.sh"), 0o755);

      const added = await addSource(ctx, { locator: scriptRepoDir, followed: true });
      expect(added.discoveredSkills.map((s) => s.skillName)).toEqual(["safe-tool"]);
      const collectPlan = await planCollect(ctx, {
        sourceIdOrLocator: added.source.sourceId,
        skillNames: ["safe-tool"],
      });
      await executeCollect(ctx, {
        sourceIdOrLocator: added.source.sourceId,
        skillNames: ["safe-tool"],
        planDigest: collectPlan.planDigest,
      });
      expect(fs.existsSync(markerPath)).toBe(false);
    } finally {
      ctx.close();
    }
  });

  it("decouples follow discoveries from collect & stops pushing discoveries after unfollow without breaking collected locks (AC-07)", async () => {
    const upstreamDir = sandbox.createTempDir("followed-repo");
    sandbox.writeSampleSkill(path.join(upstreamDir, "skills"), "alpha-helper");
    sandbox.writeSampleSkill(path.join(upstreamDir, "skills"), "beta-linter");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const addRes = await addSource(ctx, { locator: upstreamDir, followed: true });
      expect(addRes.source.followed).toBe(true);
      expect(addRes.discoveredSkills).toHaveLength(2);

      // Adding & following MUST NOT collect or enable anything
      expect(readLibraryAssetsFile(libraryDir).assets).toHaveLength(0);
      expect(fs.readdirSync(sandbox.hostDirs.codex)).toHaveLength(0);

      // Upstream adds a 3rd skill -> refresh finds it in discoveries without auto-collecting
      sandbox.writeSampleSkill(path.join(upstreamDir, "skills"), "gamma-auditor");
      const refresh1 = await refreshSourceDiscoveries(ctx);
      expect(refresh1.uncollectedDiscoveries.map((d) => d.skillName)).toEqual([
        "alpha-helper",
        "beta-linter",
        "gamma-auditor",
      ]);
      expect(readLibraryAssetsFile(libraryDir).assets).toHaveLength(0);

      // Collect only alpha-helper
      const plan = await planCollect(ctx, {
        sourceIdOrLocator: addRes.source.sourceId,
        skillNames: ["alpha-helper"],
      });
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: addRes.source.sourceId,
        skillNames: ["alpha-helper"],
        planDigest: plan.planDigest,
      });
      expect(collected.assets).toHaveLength(1);

      // Now alpha-helper is excluded from uncollected discoveries
      const discAfterCollect = listSourceDiscoveries(ctx);
      expect(discAfterCollect.map((d) => d.skillName)).toEqual(["beta-linter", "gamma-auditor"]);

      // Unfollow source -> upstream adds delta-runner -> no discoveries pushed for unfollowed source
      const unfollowed = setSourceFollowed(ctx, {
        sourceId: addRes.source.sourceId,
        followed: false,
      });
      expect(unfollowed.followed).toBe(false);
      expect(listSources(ctx)[0]?.followed).toBe(false);

      sandbox.writeSampleSkill(path.join(upstreamDir, "skills"), "delta-runner");
      const refresh2 = await refreshSourceDiscoveries(ctx);
      expect(refresh2.uncollectedDiscoveries).toHaveLength(0);
      expect(listSourceDiscoveries(ctx)).toHaveLength(0);

      // Previously collected asset & lock remain completely intact
      const locks = readCollectionsLockFile(libraryDir);
      expect(locks.entries).toHaveLength(1);
      expect(locks.entries[0]?.skillName).toBe("alpha-helper");
    } finally {
      ctx.close();
    }
  });

  it("supports selective collect with 0 host mutations, same-name independent assetIds, shared-dir single write, atomic switch & workflow/external conflict blocks (AC-08, AC-09, AC-10)", async () => {
    const sourceADir = sandbox.createTempDir("source-a");
    sandbox.writeSampleSkill(sourceADir, "shared-reviewer", {
      body: "# Reviewer from Source A\n",
    });
    sandbox.writeSampleSkill(sourceADir, "unselected-extra", {
      body: "# Extra untouched skill\n",
    });
    const commitShaA = await initGitRepoWithCommit(sourceADir, "feat: source A v1");

    // Configure offline GitHub mirror in sandbox gitconfig so https://github.com/... works 100% offline
    const githubOriginBareParent = sandbox.createTempDir("github-mirror");
    const sourceBWorkDir = path.join(githubOriginBareParent, "org-b-work");
    fs.mkdirSync(sourceBWorkDir, { recursive: true });
    sandbox.writeSampleSkill(path.join(sourceBWorkDir, "packages"), "shared-reviewer", {
      body: "# Reviewer from GitHub Org B\n",
    });
    const commitShaB = await initGitRepoWithCommit(sourceBWorkDir, "feat: source B v1");

    await execFileSafe(
      "git",
      [
        "config",
        "--global",
        `url.file://${sourceBWorkDir}/.insteadOf`,
        "https://github.com/org-b/review-skills/",
      ],
      { env: sandbox.env },
    );
    await execFileSafe(
      "git",
      [
        "config",
        "--global",
        "--add",
        `url.file://${sourceBWorkDir}.insteadOf`,
        "https://github.com/org-b/review-skills",
      ],
      { env: sandbox.env },
    );

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      // 1. Selective collect from Source A: unselected-extra MUST NOT enter library, hosts stay empty
      const planA = await planCollect(ctx, {
        sourceIdOrLocator: sourceADir,
        skillNames: ["shared-reviewer"],
      });
      expect(readLibraryAssetsFile(libraryDir).assets).toHaveLength(0);

      const execA = await executeCollect(ctx, {
        sourceIdOrLocator: sourceADir,
        skillNames: ["shared-reviewer"],
        planDigest: planA.planDigest,
      });
      const assetA = execA.assets[0];
      expect(assetA).toBeDefined();
      if (!assetA) throw new Error("expected assetA");
      expect(execA.locks[0]?.lockedCommitSha).toBe(commitShaA);
      expect(readLibraryAssetsFile(libraryDir).assets.map((a) => a.skillName)).toEqual([
        "shared-reviewer",
      ]);
      for (const dir of Object.values(sandbox.hostDirs)) {
        expect(fs.readdirSync(dir)).toHaveLength(0);
      }

      // 2. Collect same-name skill from GitHub Source B -> coexists with distinct ast_<ulid>
      const addedGitHub = await addSource(ctx, {
        locator: "https://github.com/org-b/review-skills.git",
        followed: true,
      });
      expect(addedGitHub.source.type).toBe("github");
      expect(addedGitHub.source.locator).toBe("https://github.com/org-b/review-skills");

      const planB = await planCollect(ctx, {
        sourceIdOrLocator: addedGitHub.source.sourceId,
        skillNames: ["shared-reviewer"],
      });
      expect(planB.items[0]?.sameNameExistingAssetIds).toContain(assetA.assetId);

      const execB = await executeCollect(ctx, {
        sourceIdOrLocator: addedGitHub.source.sourceId,
        skillNames: ["shared-reviewer"],
        planDigest: planB.planDigest,
      });
      const assetB = execB.assets[0];
      expect(assetB).toBeDefined();
      if (!assetB) throw new Error("expected assetB");
      expect(assetB.assetId).not.toBe(assetA.assetId);
      expect(execB.locks[0]?.lockedCommitSha).toBe(commitShaB);
      expect(readLibraryAssetsFile(libraryDir).assets).toHaveLength(2);

      // 3. Project registration + shared physical directory deduplication (`codex` + `antigravity` -> `<proj>/.agents/skills`)
      const demoProject = sandbox.createProjectDir("shared-dir-app");
      const registeredProj = registerProject(ctx, { dir: demoProject, name: "Shared Dir App" });
      expect(listRegisteredProjects(ctx)).toHaveLength(1);
      expect(registeredProj.displayName).toBe("Shared Dir App");

      const enablePlanA = planEnablement(ctx, {
        action: "enable",
        assetId: assetA.assetId,
        targets: ["codex", "antigravity"],
        scope: "project",
        projectDir: demoProject,
      });
      expect(enablePlanA.canExecute).toBe(true);
      // Only 1 deduplicated physical operation for <demoProject>/.agents/skills!
      expect(enablePlanA.items).toHaveLength(1);
      expect(enablePlanA.items[0]?.sharedHosts).toEqual(["codex", "antigravity", "agents"]);
      expect(enablePlanA.items[0]?.linkedOtherHosts).toEqual(["agents"]);
      // Plan MUST be zero-write
      expect(fs.existsSync(path.join(demoProject, ".agents", "skills", "shared-reviewer"))).toBe(
        false,
      );

      await executeEnablement(ctx, {
        action: "enable",
        assetId: assetA.assetId,
        targets: ["codex", "antigravity"],
        scope: "project",
        projectDir: demoProject,
        planDigest: enablePlanA.planDigest,
      });

      const sharedInstallPath = path.join(demoProject, ".agents", "skills", "shared-reviewer");
      expect(fs.lstatSync(sharedInstallPath).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(path.join(sharedInstallPath, "SKILL.md"), "utf8")).toContain(
        "Reviewer from Source A",
      );

      // 4. Enabling same-name assetB to the same target WITHOUT confirmation is blocked (exitCode 2)
      const conflictPlanB = planEnablement(ctx, {
        action: "enable",
        assetId: assetB.assetId,
        targets: ["codex"],
        scope: "project",
        projectDir: demoProject,
        allowSwitchConflict: false,
      });
      expect(conflictPlanB.canExecute).toBe(false);
      expect(conflictPlanB.items[0]?.canSwitchWithConfirmation).toBe(true);
      expect(conflictPlanB.items[0]?.occupyingAssetId).toBe(assetA.assetId);

      expect(() =>
        executeEnablement(ctx, {
          action: "enable",
          assetId: assetB.assetId,
          targets: ["codex"],
          scope: "project",
          projectDir: demoProject,
          allowSwitchConflict: false,
          planDigest: conflictPlanB.planDigest,
        }),
      ).toThrowError(StudioError);

      try {
        executeEnablement(ctx, {
          action: "enable",
          assetId: assetB.assetId,
          targets: ["codex"],
          scope: "project",
          projectDir: demoProject,
          allowSwitchConflict: false,
          planDigest: conflictPlanB.planDigest,
        });
      } catch (err) {
        expect((err as StudioError).exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
      }

      // 5. Explicit confirmation (`allowSwitchConflict: true`) performs 1-step atomic switch
      const switchPlanB = planEnablement(ctx, {
        action: "enable",
        assetId: assetB.assetId,
        targets: ["codex"],
        scope: "project",
        projectDir: demoProject,
        allowSwitchConflict: true,
      });
      expect(switchPlanB.canExecute).toBe(true);
      expect(switchPlanB.items[0]?.operation).toBe("switch-managed-symlink");

      await executeEnablement(ctx, {
        action: "enable",
        assetId: assetB.assetId,
        targets: ["codex"],
        scope: "project",
        projectDir: demoProject,
        allowSwitchConflict: true,
        planDigest: switchPlanB.planDigest,
      });
      expect(fs.readFileSync(path.join(sharedInstallPath, "SKILL.md"), "utf8")).toContain(
        "Reviewer from GitHub Org B",
      );

      // 6. Active enabled workflow binding blocks switching or disabling the bound asset
      const wfAssetId = createAssetId();
      const wfSkillDir = sandbox.writeSampleSkill(path.join(libraryDir, "skills"), "team-pipeline");
      const currentAssetsFile = readLibraryAssetsFile(libraryDir);
      writeLibraryAssetsFile(libraryDir, {
        ...currentAssetsFile,
        assets: [
          ...currentAssetsFile.assets,
          {
            assetId: wfAssetId,
            skillName: "team-pipeline",
            kind: "composite",
            authoringMode: "handwritten",
            sourceRef: "skills/team-pipeline",
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            portableDependencies: [{ slotKey: "reviewer", skillName: "shared-reviewer" }],
            createdAt: "2026-12-30T00:00:00.000Z",
            updatedAt: "2026-12-30T00:00:00.000Z",
          },
        ],
      });
      const effectiveLib = ctx.resolveEffectiveLibrary();
      if (!effectiveLib || !readSourcesFile(libraryDir)) {
        throw new Error("expected active library");
      }
      ctx.sqliteStore.upsertWorkflowBinding({
        libraryId: effectiveLib.libraryId,
        workflowAssetId: wfAssetId,
        slotKey: "reviewer",
        boundTargetAssetId: assetB.assetId,
        boundAt: "2026-12-30T00:00:00.000Z",
      });
      const wfInstallPath = path.join(demoProject, ".agents", "skills", "team-pipeline");
      fs.symlinkSync(wfSkillDir, wfInstallPath);

      // Even with allowSwitchConflict: true, switching away from bound assetB is blocked!
      const blockedByWfPlan = planEnablement(ctx, {
        action: "enable",
        assetId: assetA.assetId,
        targets: ["codex"],
        scope: "project",
        projectDir: demoProject,
        allowSwitchConflict: true,
      });
      expect(blockedByWfPlan.canExecute).toBe(false);
      expect(blockedByWfPlan.items[0]?.canSwitchWithConfirmation).toBe(false);

      // Disabling assetB while team-pipeline is enabled on that target is also blocked
      const blockedDisablePlan = planEnablement(ctx, {
        action: "disable",
        assetId: assetB.assetId,
        targets: ["codex"],
        scope: "project",
        projectDir: demoProject,
      });
      expect(blockedDisablePlan.canExecute).toBe(false);

      // Remove workflow symlink -> now assetB can be cleanly disabled, preserving collection
      fs.unlinkSync(wfInstallPath);
      const disablePlanB = planEnablement(ctx, {
        action: "disable",
        assetId: assetB.assetId,
        targets: ["codex"],
        scope: "project",
        projectDir: demoProject,
      });
      expect(disablePlanB.canExecute).toBe(true);
      await executeEnablement(ctx, {
        action: "disable",
        assetId: assetB.assetId,
        targets: ["codex"],
        scope: "project",
        projectDir: demoProject,
        planDigest: disablePlanB.planDigest,
      });
      expect(fs.existsSync(sharedInstallPath)).toBe(false);
      expect(
        readLibraryAssetsFile(libraryDir).assets.some((a) => a.assetId === assetB.assetId),
      ).toBe(true);

      // 7. Unmanaged external directory conflict is strictly blocked even with allowSwitchConflict: true
      sandbox.writeSampleSkill(sandbox.hostDirs.claude, "shared-reviewer", {
        body: "# Manual unmanaged claude skill\n",
      });
      const extConflictPlan = planEnablement(ctx, {
        action: "enable",
        assetId: assetA.assetId,
        targets: ["claude"],
        scope: "global",
        allowSwitchConflict: true,
      });
      expect(extConflictPlan.canExecute).toBe(false);
      expect(extConflictPlan.items[0]?.canSwitchWithConfirmation).toBe(false);
      expect(() =>
        executeEnablement(ctx, {
          action: "enable",
          assetId: assetA.assetId,
          targets: ["claude"],
          scope: "global",
          allowSwitchConflict: true,
          planDigest: extConflictPlan.planDigest,
        }),
      ).toThrowError(StudioError);

      expect(unregisterProject(ctx, registeredProj.projectId)).toBe(true);
      expect(listRegisteredProjects(ctx)).toHaveLength(0);
    } finally {
      ctx.close();
    }
  });

  it("enforces zero credential persistence on disk across memory keychain and URL userinfo stripping (FR-006)", async () => {
    const keychainToken = "ghp_KeychainSecretToken9876543210ZYXWVU";
    const inlineUrlToken = "ghp_InlineUrlSecretToken112233445566";

    const mirrorWorkDir = sandbox.createTempDir("cred-mirror-repo");
    sandbox.writeSampleSkill(mirrorWorkDir, "private-ops");
    await initGitRepoWithCommit(mirrorWorkDir, "feat: private skill");

    await execFileSafe(
      "git",
      [
        "config",
        "--global",
        `url.file://${mirrorWorkDir}/.insteadOf`,
        "https://github.com/sec-org/private-skills/",
      ],
      { env: sandbox.env },
    );
    await execFileSafe(
      "git",
      [
        "config",
        "--global",
        "--add",
        `url.file://${mirrorWorkDir}.insteadOf`,
        "https://github.com/sec-org/private-skills",
      ],
      { env: sandbox.env },
    );

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      await saveKeychainGitHubToken(ctx, keychainToken);
      const status = await getGitHubAuthStatus(ctx);
      expect(status.hasKeychainToken).toBe(true);
      expect(status.activeMethod).toBe("keychain");
      expect(JSON.stringify(status)).not.toContain(keychainToken);

      const resolved = await resolveGitHubCredential(ctx);
      expect(resolved.method).toBe("keychain");
      expect(resolved.token).toBe(keychainToken);

      // Add source containing user:token@... in URL -> MUST strip credentials before saving
      const added = await addSource(ctx, {
        locator: `https://oauth2:${inlineUrlToken}@github.com/sec-org/private-skills.git`,
        followed: true,
      });
      expect(added.source.locator).toBe("https://github.com/sec-org/private-skills");

      const plan = await planCollect(ctx, {
        sourceIdOrLocator: added.source.sourceId,
        skillNames: ["private-ops"],
      });
      await executeCollect(ctx, {
        sourceIdOrLocator: added.source.sourceId,
        skillNames: ["private-ops"],
        planDigest: plan.planDigest,
      });

      // Scan every file in libraryDir and appDataDir (including SQLite binary files) for zero token leakage
      const filesToInspect = [
        ...collectAllFilesRecursive(libraryDir),
        ...collectAllFilesRecursive(sandbox.appDataDir),
      ];
      expect(filesToInspect.length).toBeGreaterThan(0);

      for (const filePath of filesToInspect) {
        const rawText = fs.readFileSync(filePath).toString("utf8");
        expect(rawText).not.toContain(keychainToken);
        expect(rawText).not.toContain(inlineUrlToken);
      }

      await clearKeychainGitHubToken(ctx);
      const clearedStatus = await getGitHubAuthStatus(ctx);
      expect(clearedStatus.hasKeychainToken).toBe(false);
    } finally {
      ctx.close();
    }
  });
});
