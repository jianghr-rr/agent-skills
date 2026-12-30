import fs from "node:fs";
import path from "node:path";
import { runCli } from "@skill-studio/cli";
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

describe("US4 CLI: asset create, asset fork, snapshot publish & snapshot list (T040 / T043)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(async () => {
    sandbox = createStudioSandbox("studio-us4-cli-");
    libDir = path.join(sandbox.workspaceDir, "cli-us4-lib");
    const initRes = await invokeCliJson(sandbox, ["library", "init", libDir, "--activate"]);
    expect(initRes.exitCode).toBe(0);
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("supports asset create (--dry-run & real), snapshot publish/list, 0% stable drift on dev edits, and asset fork from external asset", async () => {
    // 1. Dry-run create writes nothing
    const dryCreate = await invokeCliJson(sandbox, [
      "asset",
      "create",
      "my-cli-skill",
      "--description",
      "CLI authored native skill",
      "--dry-run",
    ]);
    expect(dryCreate.exitCode).toBe(0);
    expect(fs.existsSync(path.join(libDir, "skills", "my-cli-skill"))).toBe(false);

    // 2. Real create
    const realCreate = await invokeCliJson<{
      asset: { assetId: string; skillName: string; sourceRef: string };
    }>(sandbox, ["asset", "create", "my-cli-skill", "--description", "CLI authored native skill"]);
    expect(realCreate.exitCode).toBe(0);
    const nativeId = realCreate.envelope.data.asset.assetId;
    expect(realCreate.envelope.data.asset.sourceRef).toBe("skills/my-cli-skill");

    // 3. Publish snapshot v0.1.0 and enable in global Codex
    const pubV1 = await invokeCliJson<{
      snapshot: { snapshotId: string; versionLabel: string };
    }>(sandbox, ["snapshot", "publish", nativeId, "--label", "v0.1.0", "--note", "First release"]);
    expect(pubV1.exitCode).toBe(0);
    expect(pubV1.envelope.data.snapshot.versionLabel).toBe("v0.1.0");

    const enRes = await invokeCliJson(sandbox, ["enable", nativeId, "--target", "codex"]);
    expect(enRes.exitCode).toBe(0);
    const codexMdPath = path.join(sandbox.hostDirs.codex, "my-cli-skill", "SKILL.md");
    const v1Content = fs.readFileSync(codexMdPath, "utf8");

    // Edit L1 dev source directly -> Codex stable symlink still serves v0.1.0 (0% drift)
    const devMdPath = path.join(libDir, "skills", "my-cli-skill", "SKILL.md");
    fs.writeFileSync(
      devMdPath,
      '---\nname: my-cli-skill\ndescription: "CLI authored native skill v2"\n---\n\n# CLI Skill v0.2.0\n',
      "utf8",
    );
    expect(fs.readFileSync(codexMdPath, "utf8")).toBe(v1Content);

    // Publish v0.2.0 -> Codex immediately sees v0.2.0
    const pubV2 = await invokeCliJson<{
      snapshot: { snapshotId: string; versionLabel: string };
    }>(sandbox, ["snapshot", "publish", nativeId, "--label", "v0.2.0"]);
    expect(pubV2.exitCode).toBe(0);
    expect(fs.readFileSync(codexMdPath, "utf8")).toContain("# CLI Skill v0.2.0");

    // List snapshots
    const listRes = await invokeCliJson<{
      activeStableSnapshotId: string;
      snapshots: Array<{ snapshot: { versionLabel: string } }>;
    }>(sandbox, ["snapshot", "list", nativeId]);
    expect(listRes.exitCode).toBe(0);
    expect(listRes.envelope.data.activeStableSnapshotId).toBe(
      pubV2.envelope.data.snapshot.snapshotId,
    );
    expect(listRes.envelope.data.snapshots).toHaveLength(2);

    // 4. Collect external asset and fork adapted copy via `asset fork`
    const srcRepo = sandbox.createTempDir("cli-fork-src");
    sandbox.writeSampleSkill(srcRepo, "third-party-helper", { body: "# Upstream Helper\n" });
    const colRes = await invokeCliJson<{ assets: Array<{ assetId: string }> }>(sandbox, [
      "collect",
      srcRepo,
      "--skill",
      "third-party-helper",
    ]);
    const extId = colRes.envelope.data.assets[0]?.assetId ?? "";

    const forkRes = await invokeCliJson<{
      asset: { assetId: string; kind: string; skillName: string; sourceRef: string };
    }>(sandbox, ["asset", "fork", extId, "--name", "my-adapted-helper"]);
    expect(forkRes.exitCode).toBe(0);
    expect(forkRes.envelope.data.asset.kind).toBe("adapted");
    expect(forkRes.envelope.data.asset.skillName).toBe("my-adapted-helper");
    expect(forkRes.envelope.data.asset.sourceRef).toBe("skills/my-adapted-helper");
    expect(
      fs.readFileSync(path.join(libDir, "skills", "my-adapted-helper", "SKILL.md"), "utf8"),
    ).toContain("name: my-adapted-helper");
  });
});
