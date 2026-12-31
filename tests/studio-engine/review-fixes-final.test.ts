import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  commitSelectedFiles,
  createNativeAsset,
  createStudioEngineContext,
  executeCollect,
  executeEnablement,
  initLibrary,
  inspectSourceLocator,
  parseSourceLocator,
  planEnablement,
  readAssetFileTree,
  readAssetTextFile,
  restoreFromLock,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, StudioError } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

describe("Final OCR delegation review fixes (#1-#6)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-review-final-");
    libDir = path.join(sandbox.workspaceDir, "review-final-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libDir, name: "Final Review Lib", activate: true });
    } finally {
      ctx.close();
    }
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("[#1 & #2] keeps GitHub PAT out of git argv, scopes extraHeader to github.com via env, disables file:// on GitHub clones, and blocks leading-dash refs/locators", async () => {
    // 1. Leading-dash defaultRef (explicit option or /tree/-flag URL) MUST be rejected
    expect(() =>
      parseSourceLocator("https://github.com/octocat/Hello-World", {
        defaultRef: "--upload-pack=evil",
      }),
    ).toThrowError(StudioError);

    expect(() =>
      parseSourceLocator("https://github.com/octocat/Hello-World/tree/-evil-ref"),
    ).toThrowError(StudioError);

    // 2. Intercept git subprocess to inspect exact argv and env during remote GitHub materialization
    const fakeBinDir = sandbox.createTempDir("fake-git-bin");
    const captureJsonPath = path.join(sandbox.workspaceDir, "git-capture.json");
    const fakeGitScript = path.join(fakeBinDir, "git");
    fs.writeFileSync(
      fakeGitScript,
      [
        `#!${process.execPath}`,
        'import fs from "node:fs";',
        'import path from "node:path";',
        "const args = process.argv.slice(2);",
        "if (args.includes('clone')) {",
        `  fs.writeFileSync(${JSON.stringify(captureJsonPath)}, JSON.stringify({`,
        "    args,",
        "    gitConfigCount: process.env.GIT_CONFIG_COUNT ?? null,",
        "    gitConfigKey0: process.env.GIT_CONFIG_KEY_0 ?? null,",
        "    gitConfigValue0: process.env.GIT_CONFIG_VALUE_0 ?? null,",
        "  }), 'utf8');",
        "  const cloneDir = args[args.length - 1];",
        "  fs.mkdirSync(path.join(cloneDir, 'demo-skill'), { recursive: true });",
        "  fs.writeFileSync(path.join(cloneDir, 'demo-skill', 'SKILL.md'), '---\\nname: demo-skill\\ndescription: Demo\\n---\\n# Demo\\n', 'utf8');",
        "  process.exit(0);",
        "}",
        "if (args.includes('rev-parse')) {",
        "  process.stdout.write('a1b2c3d4e5f60718293a4b5c6d7e8f9012345678\\n');",
        "  process.exit(0);",
        "}",
        "process.exit(0);",
      ].join("\n"),
      { encoding: "utf8", mode: 0o755 },
    );

    const secretPat = "ghp_SecretTokenNeverInArgv987654321";
    const interceptedEnv: NodeJS.ProcessEnv = {
      ...sandbox.env,
      PATH: `${fakeBinDir}${path.delimiter}${sandbox.env.PATH ?? process.env.PATH ?? ""}`,
      SKILL_STUDIO_MEMORY_GITHUB_TOKEN: secretPat,
    };

    const ghCtx = createStudioEngineContext({ env: interceptedEnv });
    try {
      const inspected = await inspectSourceLocator(ghCtx, {
        locator: "https://github.com/octocat/Hello-World",
        defaultRef: "main",
      });
      expect(inspected.discoveredSkills.map((s) => s.skillName)).toEqual(["demo-skill"]);

      const captured = JSON.parse(fs.readFileSync(captureJsonPath, "utf8")) as {
        args: string[];
        gitConfigCount: string | null;
        gitConfigKey0: string | null;
        gitConfigValue0: string | null;
      };

      // Secret PAT MUST NEVER appear anywhere in process argv!
      expect(captured.args.join(" ")).not.toContain(secretPat);
      expect(captured.args.join(" ")).not.toContain("http.extraHeader");

      // Remote GitHub clone MUST NOT enable protocol.file.allow=always, and MUST use `--` before positional args
      expect(captured.args).not.toContain("protocol.file.allow=always");
      expect(captured.args).toContain("protocol.file.allow=user");
      const dashDashIdx = captured.args.indexOf("--");
      expect(dashDashIdx).toBeGreaterThan(0);
      expect(captured.args[dashDashIdx + 1]).toBe("https://github.com/octocat/Hello-World");

      // Token MUST be passed scoped to https://github.com/ via GIT_CONFIG_* env vars using GitHub Git HTTP Basic auth
      const expectedBasic = Buffer.from(`x-access-token:${secretPat}`, "utf8").toString("base64");
      expect(captured.gitConfigCount).toBe("1");
      expect(captured.gitConfigKey0).toBe("http.https://github.com/.extraHeader");
      expect(captured.gitConfigValue0).toBe(`Authorization: Basic ${expectedBasic}`);
    } finally {
      ghCtx.close();
    }

    // 3. Tampered collections.lock.json with leading-dash repoUrlOrPath or non-hex lockedCommitSha MUST be rejected
    const localSrc = sandbox.createTempDir("lock-guard-src");
    sandbox.writeSampleSkill(localSrc, "guarded-lock-skill");
    const lockCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      await executeCollect(lockCtx, {
        sourceIdOrLocator: localSrc,
        skillNames: ["guarded-lock-skill"],
      });
      const lockFilePath = path.join(libDir, "collections.lock.json");
      const originalLockJson = fs.readFileSync(lockFilePath, "utf8");

      // Tamper repoUrlOrPath with option injection payload `--upload-pack=...`
      const tamperedRepo = JSON.parse(originalLockJson) as {
        entries: Array<{ repoUrlOrPath: string; lockedCommitSha: string | null }>;
      };
      if (tamperedRepo.entries[0]) {
        tamperedRepo.entries[0].repoUrlOrPath = "--upload-pack=evil";
      }
      fs.writeFileSync(lockFilePath, JSON.stringify(tamperedRepo, null, 2), "utf8");
      await expect(restoreFromLock(lockCtx)).rejects.toThrow();

      // Tamper lockedCommitSha with option injection payload `--orphan=evil`
      const tamperedSha = JSON.parse(originalLockJson) as {
        entries: Array<{ repoUrlOrPath: string; lockedCommitSha: string | null }>;
      };
      if (tamperedSha.entries[0]) {
        tamperedSha.entries[0].lockedCommitSha = "--orphan=evil";
      }
      fs.writeFileSync(lockFilePath, JSON.stringify(tamperedSha, null, 2), "utf8");
      await expect(restoreFromLock(lockCtx)).rejects.toThrow();
    } finally {
      lockCtx.close();
    }
  });

  it("[#3] restricts editor externalInstallPath reads strictly to discovered unmanaged host/project skill installations", () => {
    // 1. Valid unmanaged external installation in sandbox Codex host dir -> readable in readonly mode
    const validExternalDir = sandbox.writeSampleSkill(sandbox.hostDirs.codex, "ext-host-skill", {
      body: "# Valid Host External Skill\n",
    });

    // 2. Arbitrary directory outside any host or registered project skill directory -> MUST be blocked
    const arbitraryOutsideDir = sandbox.createTempDir("outside-private-dir");
    fs.writeFileSync(
      path.join(arbitraryOutsideDir, "SKILL.md"),
      "---\nname: outside\ndescription: secret\n---\nTop secret notes\n",
      "utf8",
    );

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const tree = readAssetFileTree(ctx, { externalInstallPath: validExternalDir });
      expect(tree.writable).toBe(false);
      expect(tree.kind).toBe("unmanaged-external");
      const file = readAssetTextFile(ctx, {
        externalInstallPath: validExternalDir,
        relativePath: "SKILL.md",
      });
      expect(file.content).toContain("Valid Host External Skill");

      expect(() =>
        readAssetFileTree(ctx, { externalInstallPath: arbitraryOutsideDir }),
      ).toThrowError(StudioError);
      try {
        readAssetTextFile(ctx, {
          externalInstallPath: arbitraryOutsideDir,
          relativePath: "SKILL.md",
        });
        expect.unreachable("Should have rejected arbitrary path outside host targets");
      } catch (err) {
        expect(err).toBeInstanceOf(StudioError);
        expect((err as StudioError).code).toBe("CONFLICT_BLOCKED");
        expect((err as StudioError).exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
      }

      // 3. Managed active-library symlink in host dir MUST also be rejected as unmanaged externalInstallPath
      const native = createNativeAsset(ctx, { skillName: "managed-not-external" });
      const projectDir = sandbox.createProjectDir("proj-for-managed");
      const enPlan = planEnablement(ctx, {
        action: "enable",
        assetId: native.asset.assetId,
        targets: ["claude"],
        scope: "project",
        projectDir,
        mode: "dev",
      });
      executeEnablement(ctx, {
        action: "enable",
        assetId: native.asset.assetId,
        targets: ["claude"],
        scope: "project",
        projectDir,
        mode: "dev",
        planDigest: enPlan.planDigest,
      });
      const managedLink = path.join(projectDir, ".claude", "skills", "managed-not-external");
      expect(() => readAssetFileTree(ctx, { externalInstallPath: managedLink })).toThrowError(
        StudioError,
      );
    } finally {
      ctx.close();
    }
  });

  it("[#4] commitSelectedFiles uses isolated GIT_INDEX_FILE so pre-staged and partially-staged unselected files remain intact in .git/index", async () => {
    execFileSync("git", ["init", "-b", "main", libDir], { stdio: "ignore" });
    execFileSync("git", ["-C", libDir, "config", "user.email", "git-idx@example.com"]);
    execFileSync("git", ["-C", libDir, "config", "user.name", "Git Index Tester"]);

    const partialFile = path.join(libDir, "NOTES.md");
    fs.writeFileSync(partialFile, "# Notes Baseline\n", "utf8");
    execFileSync("git", ["-C", libDir, "add", "."]);
    execFileSync("git", ["-C", libDir, "commit", "-m", "chore: baseline"], { stdio: "ignore" });

    // User stages v1 of NOTES.md in external terminal, then writes v2 in working tree (`MM NOTES.md`)
    fs.writeFileSync(partialFile, "# Notes Staged v1\n", "utf8");
    execFileSync("git", ["-C", libDir, "add", "NOTES.md"]);
    fs.writeFileSync(partialFile, "# Notes Staged v1\n\nUnstaged worktree v2\n", "utf8");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      createNativeAsset(ctx, {
        skillName: "selective-target",
        body: "# Only Commit This Skill\n",
      });

      const res = await commitSelectedFiles(ctx, {
        files: ["skills/selective-target/SKILL.md"],
        message: "feat: commit selected skill without clobbering index",
      });
      expect(res.committed).toBe(true);

      // 1. Committed HEAD contains selected files, NOT NOTES.md
      const headNotes = execFileSync("git", ["-C", libDir, "show", "HEAD:NOTES.md"], {
        encoding: "utf8",
      });
      expect(headNotes).toBe("# Notes Baseline\n");

      // 2. User's pre-existing staged v1 AND unstaged v2 on NOTES.md (`MM NOTES.md`) are 100% preserved!
      const indexNotes = execFileSync("git", ["-C", libDir, "show", ":NOTES.md"], {
        encoding: "utf8",
      });
      expect(indexNotes).toBe("# Notes Staged v1\n");
      expect(fs.readFileSync(partialFile, "utf8")).toBe(
        "# Notes Staged v1\n\nUnstaged worktree v2\n",
      );

      // 3. Porcelain status preserves `MM NOTES.md` and leaves committed skill clean!
      const statusLines = execFileSync("git", ["-C", libDir, "status", "--porcelain=v1"], {
        encoding: "utf8",
      })
        .trimEnd()
        .split("\n");
      expect(statusLines).toContain("MM NOTES.md");
      expect(statusLines.some((l) => l.includes("selective-target"))).toBe(false);
    } finally {
      ctx.close();
    }
  });
});
