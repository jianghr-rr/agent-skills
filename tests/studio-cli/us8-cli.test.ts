import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { runCli } from "@skill-studio/cli";
import { CLI_EXIT_CODES } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

async function invokeCliJson<T = Record<string, unknown>>(
  sandbox: StudioSandbox,
  args: readonly string[],
): Promise<{
  exitCode: number;
  envelope: {
    ok: boolean;
    command: string;
    dryRun: boolean;
    data: T;
    errors: Array<{ code: string; message: string }>;
  };
}> {
  let stdout = "";
  const exitCode = await runCli([...args, "--json"], {
    env: sandbox.env,
    cwd: sandbox.workspaceDir,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: () => {},
  });
  return { exitCode, envelope: JSON.parse(stdout) };
}

describe("US8 CLI: skill-studio git status | diff | commit --files | pull | push & exit code 4 on merge conflict (T065)", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us8-cli-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("supports non-Git graceful status, selective git commit --files, dry-run zero mutation, push/pull, and exitCode 4 on merge conflict", async () => {
    // 1. Non-Git library graceful status
    const nonGitDir = path.join(sandbox.workspaceDir, "cli-non-git-lib");
    await invokeCliJson(sandbox, ["library", "init", nonGitDir, "--activate"]);

    const nonGitStatus = await invokeCliJson<{ isGitRepo: boolean }>(sandbox, ["git", "status"]);
    expect(nonGitStatus.exitCode).toBe(CLI_EXIT_CODES.SUCCESS);
    expect(nonGitStatus.envelope.data.isGitRepo).toBe(false);

    // 2. Git-backed library with bare remote
    const bareRemote = path.join(sandbox.workspaceDir, "cli-remote.git");
    execFileSync("git", ["init", "--bare", "-b", "main", bareRemote], { stdio: "ignore" });

    const gitLib = path.join(sandbox.workspaceDir, "cli-git-lib");
    fs.mkdirSync(gitLib, { recursive: true });
    execFileSync("git", ["init", "-b", "main", gitLib], { stdio: "ignore" });
    execFileSync("git", ["-C", gitLib, "config", "user.email", "cli@example.com"]);
    execFileSync("git", ["-C", gitLib, "config", "user.name", "CLI User"]);
    execFileSync("git", ["-C", gitLib, "remote", "add", "origin", bareRemote]);

    await invokeCliJson(sandbox, ["library", "init", gitLib, "--activate"]);
    await invokeCliJson(sandbox, [
      "asset",
      "create",
      "cli-git-skill",
      "--description",
      "Skill created via CLI in a Git-backed library.",
    ]);

    // Dry-run commit makes 0 commits
    const dryCommit = await invokeCliJson(sandbox, [
      "git",
      "commit",
      "--files",
      "skill-studio.library.json",
      "-m",
      "chore: dry-run test",
      "--dry-run",
    ]);
    expect(dryCommit.exitCode).toBe(0);
    expect(dryCommit.envelope.dryRun).toBe(true);

    // Commit ONLY skill-studio.library.json first; verify library-assets.json remains uncommitted!
    const partialCommit = await invokeCliJson<{
      committed: boolean;
      committedFiles: string[];
    }>(sandbox, [
      "git",
      "commit",
      "--files",
      "skill-studio.library.json",
      "-m",
      "chore: commit manifest only",
    ]);
    expect(partialCommit.exitCode).toBe(0);
    expect(partialCommit.envelope.data.committed).toBe(true);

    const midStatus = await invokeCliJson<{
      changedFiles: Array<{ path: string }>;
    }>(sandbox, ["git", "status"]);
    const midChanged = midStatus.envelope.data.changedFiles.map((f) => f.path);
    expect(midChanged).not.toContain("skill-studio.library.json");
    expect(midChanged).toContain("library-assets.json");

    // Check git diff on uncommitted file
    const diffRes = await invokeCliJson<{ diffText: string }>(sandbox, [
      "git",
      "diff",
      "library-assets.json",
    ]);
    expect(diffRes.exitCode).toBe(0);
    expect(diffRes.envelope.data.diffText).toContain("cli-git-skill");

    // Commit remaining files & push
    const restCommit = await invokeCliJson(sandbox, [
      "git",
      "commit",
      "--files",
      ...midChanged,
      "-m",
      "feat: commit remaining assets",
    ]);
    expect(restCommit.exitCode).toBe(0);

    const pushRes = await invokeCliJson(sandbox, ["git", "push"]);
    expect(pushRes.exitCode).toBe(0);

    // Peer conflict -> `skill-studio git pull` MUST exit with code 4 (HEALTH_OR_GIT_CONFLICT)!
    const peerDir = path.join(sandbox.workspaceDir, "cli-peer");
    execFileSync("git", ["clone", bareRemote, peerDir], { stdio: "ignore" });
    execFileSync("git", ["-C", peerDir, "config", "user.email", "peer@example.com"]);
    execFileSync("git", ["-C", peerDir, "config", "user.name", "Peer"]);

    const peerSkillMd = path.join(peerDir, "skills", "cli-git-skill", "SKILL.md");
    fs.writeFileSync(
      peerSkillMd,
      '---\nname: cli-git-skill\ndescription: "Peer conflicting update description."\n---\n\n# Peer Conflict Version\n',
      "utf8",
    );
    execFileSync("git", ["-C", peerDir, "add", "."]);
    execFileSync("git", ["-C", peerDir, "commit", "-m", "feat: peer conflict"]);
    execFileSync("git", ["-C", peerDir, "push", "origin", "main"], { stdio: "ignore" });

    const localSkillMd = path.join(gitLib, "skills", "cli-git-skill", "SKILL.md");
    fs.writeFileSync(
      localSkillMd,
      '---\nname: cli-git-skill\ndescription: "Local conflicting update description."\n---\n\n# Local Conflict Version\n',
      "utf8",
    );
    await invokeCliJson(sandbox, [
      "git",
      "commit",
      "--files",
      "skills/cli-git-skill/SKILL.md",
      "-m",
      "feat: local conflict",
    ]);

    const conflictPull = await invokeCliJson(sandbox, ["git", "pull"]);
    expect(conflictPull.exitCode).toBe(CLI_EXIT_CODES.HEALTH_OR_GIT_CONFLICT);
    expect(conflictPull.envelope.errors[0]?.code).toBe("GIT_MERGE_CONFLICT");
  }, 30_000);
});
