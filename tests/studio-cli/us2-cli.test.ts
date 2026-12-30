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
  stdout: string;
  stderr: string;
  envelope: {
    ok: boolean;
    command: string;
    dryRun: boolean;
    activeLibraryId: string | null;
    data: T;
    warnings: string[];
    errors: Array<{ code: string; message: string; exitCode: number }>;
  };
}> {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli([...args, "--json"], {
    env: sandbox.env,
    cwd: sandbox.workspaceDir,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return {
    exitCode,
    stdout,
    stderr,
    envelope: JSON.parse(stdout),
  };
}

describe("US2 CLI: source, collect, project, enable, and disable subcommands (T025)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(async () => {
    sandbox = createStudioSandbox("studio-us2-cli-");
    libDir = path.join(sandbox.workspaceDir, "cli-us2-lib");
    const res = await invokeCliJson(sandbox, ["library", "init", libDir, "--activate"]);
    expect(res.exitCode).toBe(0);
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("supports source add|list|refresh|unfollow and selective collect with --dry-run", async () => {
    const repoOne = sandbox.createTempDir("cli-repo-one");
    sandbox.writeSampleSkill(repoOne, "lint-guardian", { body: "# Lint Guardian Repo One\n" });
    sandbox.writeSampleSkill(repoOne, "extra-unused");

    // Invalid source returns non-zero exit code
    const badAdd = await invokeCliJson(sandbox, ["source", "add", sandbox.createTempDir("empty")]);
    expect(badAdd.exitCode).toBe(CLI_EXIT_CODES.INVALID_ARGUMENT);
    expect(badAdd.envelope.ok).toBe(false);

    // Valid source add
    const addOne = await invokeCliJson<{
      source: { sourceId: string; followed: boolean };
      discoveredSkills: Array<{ skillName: string }>;
    }>(sandbox, ["source", "add", repoOne, "--follow"]);
    expect(addOne.exitCode).toBe(0);
    expect(addOne.envelope.data.source.followed).toBe(true);
    expect(addOne.envelope.data.discoveredSkills).toHaveLength(2);
    const sourceOneId = addOne.envelope.data.source.sourceId;

    // source list
    const listed = await invokeCliJson<{ sources: Array<{ sourceId: string }> }>(sandbox, [
      "source",
      "list",
    ]);
    expect(listed.exitCode).toBe(0);
    expect(listed.envelope.data.sources).toHaveLength(1);

    // --dry-run collect writes nothing
    const dryCollect = await invokeCliJson(sandbox, [
      "collect",
      sourceOneId,
      "--skill",
      "lint-guardian",
      "--dry-run",
    ]);
    expect(dryCollect.exitCode).toBe(0);
    expect(dryCollect.envelope.dryRun).toBe(true);
    const listBefore = await invokeCliJson<{ assets: unknown[] }>(sandbox, ["asset", "list"]);
    expect(listBefore.envelope.data.assets).toHaveLength(0);

    // Actual collect of only lint-guardian
    const realCollectOne = await invokeCliJson<{
      assets: Array<{ assetId: string; skillName: string }>;
    }>(sandbox, ["collect", sourceOneId, "--skill", "lint-guardian"]);
    expect(realCollectOne.exitCode).toBe(0);
    expect(realCollectOne.envelope.data.assets).toHaveLength(1);
    const assetOneId = realCollectOne.envelope.data.assets[0]?.assetId ?? "";
    expect(assetOneId.startsWith("ast_")).toBe(true);

    // Upstream adds new-discovery -> source refresh shows it; unfollow stops discovery push
    sandbox.writeSampleSkill(repoOne, "new-discovery");
    const refreshed = await invokeCliJson<{
      uncollectedDiscoveries: Array<{ skillName: string }>;
    }>(sandbox, ["source", "refresh"]);
    expect(refreshed.exitCode).toBe(0);
    expect(refreshed.envelope.data.uncollectedDiscoveries.map((d) => d.skillName)).toEqual([
      "extra-unused",
      "new-discovery",
    ]);

    const unfollowed = await invokeCliJson(sandbox, ["source", "unfollow", sourceOneId]);
    expect(unfollowed.exitCode).toBe(0);
    const refreshAfterUnfollow = await invokeCliJson<{
      uncollectedDiscoveries: Array<{ skillName: string }>;
    }>(sandbox, ["source", "refresh"]);
    expect(refreshAfterUnfollow.envelope.data.uncollectedDiscoveries).toHaveLength(0);
  });

  it("supports project register|list|unregister, shared-dir enable, --switch-conflict atomic switch, unmanaged conflict exit code 2, and disable", async () => {
    const repoOne = sandbox.createTempDir("cli-enable-repo-1");
    sandbox.writeSampleSkill(repoOne, "api-designer", { body: "# API Designer V1\n" });
    const repoTwo = sandbox.createTempDir("cli-enable-repo-2");
    sandbox.writeSampleSkill(repoTwo, "api-designer", { body: "# API Designer V2\n" });

    const c1 = await invokeCliJson<{ assets: Array<{ assetId: string }> }>(sandbox, [
      "collect",
      repoOne,
      "--skill",
      "api-designer",
    ]);
    const c2 = await invokeCliJson<{ assets: Array<{ assetId: string }> }>(sandbox, [
      "collect",
      repoTwo,
      "--skill",
      "api-designer",
    ]);
    const asset1 = c1.envelope.data.assets[0]?.assetId ?? "";
    const asset2 = c2.envelope.data.assets[0]?.assetId ?? "";
    expect(asset1).not.toBe(asset2);

    // Register project
    const projDir = sandbox.createProjectDir("my-service");
    const regProj = await invokeCliJson<{ project: { projectId: string } }>(sandbox, [
      "project",
      "register",
      projDir,
      "--name",
      "My Service",
    ]);
    expect(regProj.exitCode).toBe(0);

    const listProj = await invokeCliJson<{ projects: Array<{ projectId: string }> }>(sandbox, [
      "project",
      "list",
    ]);
    expect(listProj.envelope.data.projects).toHaveLength(1);

    // Dry-run enable on project codex,antigravity -> 0 disk writes
    const sharedInstallPath = path.join(projDir, ".agents", "skills", "api-designer");
    const dryEnable = await invokeCliJson(sandbox, [
      "enable",
      asset1,
      "--target",
      "codex,antigravity",
      "--scope",
      "project",
      "--project",
      projDir,
      "--dry-run",
    ]);
    expect(dryEnable.exitCode).toBe(0);
    expect(fs.existsSync(sharedInstallPath)).toBe(false);

    // Real enable asset1 on project codex,antigravity -> single shared write
    const enable1 = await invokeCliJson(sandbox, [
      "enable",
      asset1,
      "--target",
      "codex,antigravity",
      "--scope",
      "project",
      "--project",
      projDir,
    ]);
    expect(enable1.exitCode).toBe(0);
    expect(fs.readFileSync(path.join(sharedInstallPath, "SKILL.md"), "utf8")).toContain(
      "API Designer V1",
    );

    // Enabling asset2 without --switch-conflict MUST fail with exitCode 2
    const blockedSwitch = await invokeCliJson(sandbox, [
      "enable",
      asset2,
      "--target",
      "codex",
      "--scope",
      "project",
      "--project",
      projDir,
    ]);
    expect(blockedSwitch.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
    expect(fs.readFileSync(path.join(sharedInstallPath, "SKILL.md"), "utf8")).toContain(
      "API Designer V1",
    );

    // Enabling asset2 WITH --switch-conflict atomically switches symlink
    const confirmedSwitch = await invokeCliJson(sandbox, [
      "enable",
      asset2,
      "--target",
      "codex",
      "--scope",
      "project",
      "--project",
      projDir,
      "--switch-conflict",
    ]);
    expect(confirmedSwitch.exitCode).toBe(0);
    expect(fs.readFileSync(path.join(sharedInstallPath, "SKILL.md"), "utf8")).toContain(
      "API Designer V2",
    );

    // Unmanaged external directory conflict MUST fail with exitCode 2 even with --switch-conflict
    sandbox.writeSampleSkill(sandbox.hostDirs.claude, "api-designer");
    const blockedExternal = await invokeCliJson(sandbox, [
      "enable",
      asset2,
      "--target",
      "claude",
      "--scope",
      "global",
      "--switch-conflict",
    ]);
    expect(blockedExternal.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);

    // Disable asset2 on project -> symlink removed, asset2 remains in library
    const disabled = await invokeCliJson(sandbox, [
      "disable",
      asset2,
      "--target",
      "codex",
      "--scope",
      "project",
      "--project",
      projDir,
    ]);
    expect(disabled.exitCode).toBe(0);
    expect(fs.existsSync(sharedInstallPath)).toBe(false);

    const unreg = await invokeCliJson(sandbox, ["project", "unregister", projDir]);
    expect(unreg.exitCode).toBe(0);
  });
});
