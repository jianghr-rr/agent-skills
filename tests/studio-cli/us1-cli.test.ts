import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "@skill-studio/cli";
import {
  createStudioEngineContext,
  execFileSafe,
  writeLibraryAssetsFile,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, createAssetId } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COMPILED_CLI_BIN = path.join(REPO_ROOT, "packages/cli/dist/bin.js");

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

describe("US1 CLI: library, scan, and asset subcommands with --json and --dry-run (T018)", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us1-cli-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("supports library init|open|switch|list with zero-side-effect --dry-run", async () => {
    const libADir = path.join(sandbox.workspaceDir, "cli-lib-a");
    const libBDir = path.join(sandbox.workspaceDir, "cli-lib-b");

    // --dry-run must NOT create directory, manifest, or SQLite DB
    const dryInit = await invokeCliJson(sandbox, [
      "library",
      "init",
      libADir,
      "--name",
      "CLI 主库",
      "--activate",
      "--dry-run",
    ]);
    expect(dryInit.exitCode).toBe(CLI_EXIT_CODES.SUCCESS);
    expect(dryInit.envelope.ok).toBe(true);
    expect(dryInit.envelope.dryRun).toBe(true);
    expect(fs.existsSync(libADir)).toBe(false);
    expect(fs.existsSync(path.join(sandbox.appDataDir, "state", "personal.sqlite"))).toBe(false);

    // Real init A and B
    const realInitA = await invokeCliJson<{ library: { libraryId: string; isActive: boolean } }>(
      sandbox,
      ["library", "init", libADir, "--name", "CLI 主库", "--activate"],
    );
    expect(realInitA.exitCode).toBe(0);
    expect(realInitA.envelope.data.library.isActive).toBe(true);
    const libAId = realInitA.envelope.data.library.libraryId;

    const realInitB = await invokeCliJson<{ library: { libraryId: string; isActive: boolean } }>(
      sandbox,
      ["library", "init", libBDir, "--name", "CLI 副库"],
    );
    expect(realInitB.exitCode).toBe(0);
    expect(realInitB.envelope.data.library.isActive).toBe(false);
    const libBId = realInitB.envelope.data.library.libraryId;

    const listRes = await invokeCliJson<{
      libraries: Array<{ libraryId: string; isActive: boolean }>;
    }>(sandbox, ["library", "list"]);
    expect(listRes.exitCode).toBe(0);
    expect(listRes.envelope.data.libraries).toHaveLength(2);

    // Switch active library to B
    const switchRes = await invokeCliJson<{ library: { libraryId: string; isActive: boolean } }>(
      sandbox,
      ["library", "switch", libBId],
    );
    expect(switchRes.exitCode).toBe(0);
    expect(switchRes.envelope.activeLibraryId).toBe(libBId);

    // Re-open A by directory path
    const openRes = await invokeCliJson<{ library: { libraryId: string; isActive: boolean } }>(
      sandbox,
      ["library", "open", libADir],
    );
    expect(openRes.exitCode).toBe(0);
    expect(openRes.envelope.activeLibraryId).toBe(libAId);
  });

  it("supports scan and asset list|meta|review|archive|unarchive|remove with conflict exit code 2", async () => {
    const libDir = path.join(sandbox.workspaceDir, "cli-assets-lib");
    await invokeCliJson(sandbox, ["library", "init", libDir, "--activate"]);

    const assetId = createAssetId();
    const skillDir = sandbox.writeSampleSkill(path.join(libDir, "skills"), "frontend-audit");
    writeLibraryAssetsFile(libDir, {
      schemaVersion: "1.0",
      defaultUpdatePolicy: "standard",
      assets: [
        {
          assetId,
          skillName: "frontend-audit",
          kind: "native",
          authoringMode: "handwritten",
          sourceRef: "skills/frontend-audit",
          activeStableSnapshotId: null,
          updatePolicy: "inherit",
          createdAt: "2026-10-15T00:00:00.000Z",
          updatedAt: "2026-10-15T00:00:00.000Z",
        },
      ],
    });

    // Enable dev symlink in Codex + create external directory in Claude
    const codexInstallPath = path.join(sandbox.hostDirs.codex, "frontend-audit");
    fs.symlinkSync(skillDir, codexInstallPath);
    sandbox.writeSampleSkill(sandbox.hostDirs.claude, "legacy-ext-skill");

    const scanRes = await invokeCliJson<{
      evaluations: Array<{ hostId: string; skillName: string; ownership: string }>;
    }>(sandbox, ["scan", "--all-targets"]);
    expect(scanRes.exitCode).toBe(0);
    expect(
      scanRes.envelope.data.evaluations.find((e) => e.skillName === "frontend-audit")?.ownership,
    ).toBe("managed-active-library");
    expect(
      scanRes.envelope.data.evaluations.find((e) => e.skillName === "legacy-ext-skill")?.ownership,
    ).toBe("external-directory");

    // Update personal metadata via CLI
    const metaRes = await invokeCliJson(sandbox, [
      "asset",
      "meta",
      assetId,
      "--zh-name",
      "前端工程门禁审计",
      "--purpose",
      "检查十项交付质量门禁",
      "--category",
      "前端工程",
      "--tag",
      "React",
      "--tag",
      "质量门禁",
      "--notes",
      "新项目初始化必跑",
    ]);
    expect(metaRes.exitCode).toBe(0);

    // Search by Chinese keyword
    const searchRes = await invokeCliJson<{ assets: Array<{ asset: { assetId: string } }> }>(
      sandbox,
      ["asset", "list", "--search", "交付质量门禁"],
    );
    expect(searchRes.exitCode).toBe(0);
    expect(searchRes.envelope.data.assets).toHaveLength(1);
    expect(searchRes.envelope.data.assets[0]?.asset.assetId).toBe(assetId);

    // Review list & mark-reviewed
    const reviewList = await invokeCliJson<{
      items: Array<{ assetId: string; verifiedInvocationState: string }>;
    }>(sandbox, ["asset", "review"]);
    expect(reviewList.exitCode).toBe(0);
    expect(reviewList.envelope.data.items[0]?.verifiedInvocationState).toBe("unknown");

    const markRes = await invokeCliJson(sandbox, ["asset", "review", "--mark-reviewed", assetId]);
    expect(markRes.exitCode).toBe(0);

    // Attempting remove while still enabled in Codex MUST fail with exit code 2
    const blockedRemove = await invokeCliJson(sandbox, ["asset", "remove", assetId]);
    expect(blockedRemove.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
    expect(blockedRemove.envelope.ok).toBe(false);

    // Archive with --disable removes managed symlink and archives asset
    const archiveDisable = await invokeCliJson(sandbox, ["asset", "archive", assetId, "--disable"]);
    expect(archiveDisable.exitCode).toBe(0);
    expect(fs.existsSync(codexInstallPath)).toBe(false);

    // Unarchive, preview --dry-run remove, then actually remove
    const unarchiveRes = await invokeCliJson(sandbox, ["asset", "unarchive", assetId]);
    expect(unarchiveRes.exitCode).toBe(0);

    const dryRemove = await invokeCliJson(sandbox, ["asset", "remove", assetId, "--dry-run"]);
    expect(dryRemove.exitCode).toBe(0);
    expect(fs.existsSync(skillDir)).toBe(true);

    // Passing --help alongside a destructive subcommand MUST NOT execute the subcommand!
    const helpOnRemove = await invokeCliJson<{ usage: string; topic: string }>(sandbox, [
      "asset",
      "remove",
      assetId,
      "--help",
    ]);
    expect(helpOnRemove.exitCode).toBe(0);
    expect(helpOnRemove.envelope.data.topic).toBe("asset");
    expect(fs.existsSync(skillDir)).toBe(true);

    // Empty --threshold-days and unexpected trailing args MUST fail with exitCode 1
    const badThreshold = await invokeCliJson(sandbox, ["asset", "review", "--threshold-days", ""]);
    expect(badThreshold.exitCode).toBe(CLI_EXIT_CODES.INVALID_ARGUMENT);
    const extraArgRemove = await invokeCliJson(sandbox, ["asset", "remove", assetId, "unexpected"]);
    expect(extraArgRemove.exitCode).toBe(CLI_EXIT_CODES.INVALID_ARGUMENT);

    const realRemove = await invokeCliJson(sandbox, ["asset", "remove", assetId]);
    expect(realRemove.exitCode).toBe(0);
    expect(fs.existsSync(skillDir)).toBe(false);

    // Verify no residual rows left in SQLite
    const verifyCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      expect(verifyCtx.sqliteStore.getPersonalMetadata(assetId)).toBeNull();
    } finally {
      verifyCtx.close();
    }

    // Verify compiled bin.js works as standalone Node child process if dist/bin.js is built
    if (fs.existsSync(COMPILED_CLI_BIN)) {
      const subRes = await execFileSafe(
        process.execPath,
        [COMPILED_CLI_BIN, "scan", "--all-targets", "--json"],
        { env: { ...process.env, ...sandbox.env } },
      );
      expect(subRes.exitCode).toBe(0);
      const parsed = JSON.parse(subRes.stdout) as { ok: boolean; command: string };
      expect(parsed.ok).toBe(true);
      expect(parsed.command).toBe("scan");
    }
  });
});
