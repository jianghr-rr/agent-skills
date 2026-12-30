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

function mustExist<T>(val: T | null | undefined, label: string): T {
  if (val === null || val === undefined) {
    throw new Error(`Expected ${label} to exist`);
  }
  return val;
}

describe("US3 CLI: update check|policy|apply and rollback --to subcommands (T033)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(async () => {
    sandbox = createStudioSandbox("studio-us3-cli-");
    libDir = path.join(sandbox.workspaceDir, "cli-us3-lib");
    const initRes = await invokeCliJson(sandbox, ["library", "init", libDir, "--activate"]);
    expect(initRes.exitCode).toBe(0);
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("supports update check, update policy, update apply (--batch, --dry-run, partial failure exitCode 3), Chinese metadata preservation, and rollback --to", async () => {
    const repoOne = sandbox.createTempDir("cli-upd-repo-1");
    sandbox.writeSampleSkill(repoOne, "alpha-tool", { body: "# Alpha Tool v1\n" });
    sandbox.writeSampleSkill(repoOne, "cautious-tool", { body: "# Cautious Tool v1\n" });

    const repoTwo = sandbox.createTempDir("cli-upd-repo-2");
    sandbox.writeSampleSkill(repoTwo, "offline-tool", { body: "# Offline Tool v1\n" });

    const c1 = await invokeCliJson<{
      assets: Array<{ assetId: string; skillName: string }>;
      locks: Array<{ assetId: string; lockedTreeSha256: string }>;
    }>(sandbox, ["collect", repoOne, "--skill", "alpha-tool", "--skill", "cautious-tool"]);
    const c2 = await invokeCliJson<{
      assets: Array<{ assetId: string; skillName: string }>;
    }>(sandbox, ["collect", repoTwo, "--skill", "offline-tool"]);

    const alphaId = mustExist(
      c1.envelope.data.assets.find((a) => a.skillName === "alpha-tool"),
      "alpha-tool",
    ).assetId;
    const alphaV1Sha = mustExist(
      c1.envelope.data.locks.find((l) => l.assetId === alphaId),
      "alphaV1Sha",
    ).lockedTreeSha256;
    const cautiousId = mustExist(
      c1.envelope.data.assets.find((a) => a.skillName === "cautious-tool"),
      "cautious-tool",
    ).assetId;
    const offlineId = mustExist(c2.envelope.data.assets[0], "offline-tool").assetId;

    // Add Chinese personal metadata + enable alpha-tool in Codex
    await invokeCliJson(sandbox, [
      "asset",
      "meta",
      alphaId,
      "--zh-name",
      "阿尔法工具",
      "--notes",
      "CLI 升级不丢中文备注",
    ]);
    await invokeCliJson(sandbox, ["enable", alphaId, "--target", "codex"]);
    const codexMdPath = path.join(sandbox.hostDirs.codex, "alpha-tool", "SKILL.md");
    expect(fs.readFileSync(codexMdPath, "utf8")).toContain("Alpha Tool v1");

    // Set cautious policy on cautious-tool
    const polRes = await invokeCliJson(sandbox, ["update", "policy", cautiousId, "cautious"]);
    expect(polRes.exitCode).toBe(0);

    // Bump v2 in both repos
    sandbox.writeSampleSkill(repoOne, "alpha-tool", { body: "# Alpha Tool v2\n" });
    sandbox.writeSampleSkill(repoOne, "cautious-tool", { body: "# Cautious Tool v2\n" });
    sandbox.writeSampleSkill(repoTwo, "offline-tool", { body: "# Offline Tool v2\n" });

    const checkRes = await invokeCliJson<{
      results: Array<{ assetId: string; status: string }>;
    }>(sandbox, ["update", "check"]);
    expect(checkRes.exitCode).toBe(0);
    expect(checkRes.envelope.data.results.every((r) => r.status === "update-available")).toBe(true);

    // Dry-run batch apply writes nothing
    const dryApply = await invokeCliJson(sandbox, ["update", "apply", "--batch", "--dry-run"]);
    expect(dryApply.exitCode).toBe(0);
    expect(fs.readFileSync(codexMdPath, "utf8")).toContain("Alpha Tool v1");

    // Simulate repoTwo disappearing right before batch apply -> partial failure returns exitCode 3,
    // while alpha-tool upgrades to v2, cautious-tool is skipped by policy, and offline-tool keeps v1!
    fs.rmSync(repoTwo, { recursive: true, force: true });

    const partialApply = await invokeCliJson<{
      succeeded: Array<{ assetId: string }>;
      skipped: Array<{ assetId: string }>;
      failed: Array<{ assetId: string }>;
    }>(sandbox, ["update", "apply", "--batch"]);
    expect(partialApply.exitCode).toBe(CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE);
    expect(partialApply.envelope.data.succeeded.map((s) => s.assetId)).toEqual([alphaId]);
    expect(partialApply.envelope.data.skipped.map((s) => s.assetId)).toContain(cautiousId);
    expect(partialApply.envelope.data.failed.map((f) => f.assetId)).toEqual([offlineId]);

    expect(fs.readFileSync(codexMdPath, "utf8")).toContain("Alpha Tool v2");

    // Verify Chinese personal note survived upgrade 100%
    const searchZh = await invokeCliJson<{ assets: Array<{ asset: { assetId: string } }> }>(
      sandbox,
      ["asset", "list", "--search", "不丢中文备注"],
    );
    expect(searchZh.envelope.data.assets.map((a) => a.asset.assetId)).toEqual([alphaId]);

    // Rollback alpha-tool to v1 SHA (--dry-run first, then real rollback)
    const dryRb = await invokeCliJson(sandbox, [
      "rollback",
      alphaId,
      "--to",
      alphaV1Sha,
      "--dry-run",
    ]);
    expect(dryRb.exitCode).toBe(0);
    expect(fs.readFileSync(codexMdPath, "utf8")).toContain("Alpha Tool v2");

    const realRb = await invokeCliJson(sandbox, ["rollback", alphaId, "--to", alphaV1Sha]);
    expect(realRb.exitCode).toBe(0);
    expect(fs.readFileSync(codexMdPath, "utf8")).toContain("Alpha Tool v1");

    // Missing rollback target SHA MUST fail with exit code 3 and keep v1 intact
    const badRb = await invokeCliJson(sandbox, ["rollback", alphaId, "--to", "0".repeat(64)]);
    expect(badRb.exitCode).toBe(CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE);
    expect(fs.readFileSync(codexMdPath, "utf8")).toContain("Alpha Tool v1");
  });
});
