import fs from "node:fs";
import path from "node:path";
import { runCli } from "@skill-studio/cli";
import { createStudioEngineContext, type StudioEngineContext } from "@skill-studio/engine";
import { CLI_EXIT_CODES } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerFoundationsV2Handlers } from "../../apps/desktop/src/main/ipc/foundations-v2-handlers.js";
import { registerUs1LibraryHandlers } from "../../apps/desktop/src/main/ipc/us1-library-handlers.js";
import { registerUs2SourceEnableHandlers } from "../../apps/desktop/src/main/ipc/us2-source-enable-handlers.js";
import { registerUs3UpdateHandlers } from "../../apps/desktop/src/main/ipc/us3-update-handlers.js";
import { registerUs4AuthoringHandlers } from "../../apps/desktop/src/main/ipc/us4-authoring-handlers.js";
import { registerUs5ExternalHandlers } from "../../apps/desktop/src/main/ipc/us5-external-handlers.js";
import { registerUs6DoctorBackupHandlers } from "../../apps/desktop/src/main/ipc/us6-doctor-backup-handlers.js";
import { StudioIpcRouter } from "../../apps/desktop/src/main/ipc-router.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const FORBIDDEN_RAW_JARGON = [
  "幂等跳过",
  "实际底层物理操作数",
  "底层物理写入数",
  "一步原子切换",
  "悬空软链接",
];

async function invokeCli(
  sandbox: StudioSandbox,
  args: readonly string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli(args, {
    env: sandbox.env,
    cwd: sandbox.workspaceDir,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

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
    warnings: string[];
    errors: Array<{ code: string; message: string }>;
  };
}> {
  const res = await invokeCli(sandbox, [...args, "--json"]);
  return { exitCode: res.exitCode, envelope: JSON.parse(res.stdout) };
}

describe("Feature 023 CLI & IPC Parity Suite: audit | preset | share | assistant & humanized text (T028)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(async () => {
    sandbox = createStudioSandbox("studio-foundations-v2-cli-");
    libDir = path.join(sandbox.workspaceDir, "cli-v2-lib");
    const init = await invokeCliJson(sandbox, ["library", "init", libDir, "--activate"]);
    expect(init.exitCode).toBe(0);
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("supports template creation, audit --strict, preset lifecycle, share export/import, assistant install, and jargon-free human output", async () => {
    // 1. Create skills from scaffold & automation templates via CLI
    const c1 = await invokeCliJson<{ asset: { assetId: string; skillName: string } }>(sandbox, [
      "asset",
      "create",
      "scaffold-demo",
      "--template",
      "scaffold",
    ]);
    expect(c1.exitCode).toBe(0);
    const id1 = c1.envelope.data.asset.assetId;

    const c2 = await invokeCliJson<{ asset: { assetId: string; skillName: string } }>(sandbox, [
      "asset",
      "create",
      "auto-demo",
      "--template",
      "automation",
    ]);
    expect(c2.exitCode).toBe(0);
    const id2 = c2.envelope.data.asset.assetId;

    // 2. CLI `audit` passes with exit 0 on starter templates; returns exit 4 on risky directory with --strict
    const cleanAudit = await invokeCliJson<{
      blockingCount: number;
      reports: Array<{ report: { highestLevel: string } }>;
    }>(sandbox, ["audit", id1, "--strict"]);
    expect(cleanAudit.exitCode).toBe(CLI_EXIT_CODES.SUCCESS);
    expect(cleanAudit.envelope.data.blockingCount).toBe(0);
    expect(cleanAudit.envelope.data.reports[0]?.report.highestLevel).toBe("pass");

    const riskySrc = sandbox.createTempDir("cli-risky-src");
    const fakeKey = ["AKIA", "0123456789ABCDEF"].join("");
    const riskyDir = sandbox.writeSampleSkill(riskySrc, "leaky-tool", {
      description: "Skill containing leaked access key for CLI audit test.",
      body: `# Leaky Tool\n\nKey=${fakeKey}\n`,
    });
    const riskyAudit = await invokeCliJson(sandbox, ["audit", "--dir", riskyDir, "--strict"]);
    expect(riskyAudit.exitCode).toBe(CLI_EXIT_CODES.HEALTH_OR_GIT_CONFLICT);
    expect(riskyAudit.envelope.ok).toBe(false);

    // `collect` without --acknowledge-security-risks fails; with flag succeeds as readonly external
    const blockedCollect = await invokeCliJson(sandbox, [
      "collect",
      riskySrc,
      "--skill",
      "leaky-tool",
    ]);
    expect(blockedCollect.exitCode).not.toBe(0);

    const ackCollect = await invokeCliJson<{
      assets: Array<{ assetId: string; securityRiskAcknowledgedAt?: string }>;
    }>(sandbox, ["collect", riskySrc, "--skill", "leaky-tool", "--acknowledge-security-risks"]);
    expect(ackCollect.exitCode).toBe(0);
    expect(ackCollect.envelope.data.assets[0]?.securityRiskAcknowledgedAt).toBeTruthy();

    // 3. CLI `preset save | list | enable --dry-run | enable | disable | delete` + IPC parity
    const savedPreset = await invokeCliJson<{ preset: { presetId: string; name: string } }>(
      sandbox,
      [
        "preset",
        "save",
        "全栈常用包",
        "--assets",
        `${id1},${id2}`,
        "--description",
        "CLI 保存的常用技能组合",
      ],
    );
    expect(savedPreset.exitCode).toBe(0);
    const presetId = savedPreset.envelope.data.preset.presetId;

    // Desktop IPC sees identical preset list immediately
    const engineCtx: StudioEngineContext = createStudioEngineContext({ env: sandbox.env });
    const router = new StudioIpcRouter(() => engineCtx);
    registerUs1LibraryHandlers(router);
    registerUs2SourceEnableHandlers(router);
    registerUs3UpdateHandlers(router);
    registerUs4AuthoringHandlers(router);
    registerUs5ExternalHandlers(router);
    registerUs6DoctorBackupHandlers(router);
    registerFoundationsV2Handlers(router);

    try {
      const ipcPresets = await router.dispatch<Array<{ presetId: string; name: string }>>(
        "preset:list",
        {},
      );
      expect(ipcPresets.ok).toBe(true);
      expect(ipcPresets.data?.map((p) => p.presetId)).toEqual([presetId]);

      // Dry-run preset enable makes 0 filesystem changes
      const dryPreset = await invokeCliJson(sandbox, [
        "preset",
        "enable",
        "全栈常用包",
        "--target",
        "codex",
        "--dry-run",
      ]);
      expect(dryPreset.exitCode).toBe(0);
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "scaffold-demo"))).toBe(false);

      // Live preset enable & human output check
      const humanEnable = await invokeCli(sandbox, [
        "preset",
        "enable",
        presetId,
        "--target",
        "codex",
      ]);
      expect(humanEnable.exitCode).toBe(0);
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "scaffold-demo"))).toBe(true);
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "auto-demo"))).toBe(true);

      const humanDisable = await invokeCli(sandbox, [
        "preset",
        "disable",
        presetId,
        "--target",
        "codex",
      ]);
      expect(humanDisable.exitCode).toBe(0);
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "scaffold-demo"))).toBe(false);

      // 4. `share export` by preset & `share import` into a second library
      const zipPath = path.join(sandbox.workspaceDir, "fullstack-bundle.zip");
      const expRes = await invokeCliJson<{
        exportedSkills: Array<{ skillName: string }>;
      }>(sandbox, ["share", "export", "--preset", presetId, "--out", zipPath]);
      expect(expRes.exitCode).toBe(0);
      expect(expRes.envelope.data.exportedSkills.map((s) => s.skillName).sort()).toEqual(
        ["auto-demo", "scaffold-demo"].sort(),
      );

      const lib2Dir = path.join(sandbox.workspaceDir, "cli-v2-lib-receiver");
      await invokeCliJson(sandbox, ["library", "init", lib2Dir, "--activate"]);
      const dryImp = await invokeCliJson(sandbox, ["share", "import", zipPath, "--dry-run"]);
      expect(dryImp.exitCode).toBe(0);

      const liveImp = await invokeCliJson<{ assets: Array<{ skillName: string }> }>(sandbox, [
        "share",
        "import",
        zipPath,
      ]);
      expect(liveImp.exitCode).toBe(0);
      expect(liveImp.envelope.data.assets.map((a) => a.skillName).sort()).toEqual(
        ["auto-demo", "scaffold-demo"].sort(),
      );

      // 5. `assistant install`
      const assistRes = await invokeCliJson<{
        installed: boolean;
        updated: boolean;
        asset: { skillName: string };
      }>(sandbox, ["assistant", "install"]);
      expect(assistRes.exitCode).toBe(0);
      expect(assistRes.envelope.data.installed).toBe(true);
      expect(assistRes.envelope.data.updated).toBe(false);
      expect(assistRes.envelope.data.asset.skillName).toBe("skill-studio-assistant");

      // 6. Verify human-readable CLI outputs (help, scan, doctor, enable) contain ZERO forbidden raw jargon
      const helpOut = await invokeCli(sandbox, ["--help"]);
      const scanOut = await invokeCli(sandbox, ["scan"]);
      const docOut = await invokeCli(sandbox, ["doctor"]);
      const combinedHumanText = [
        helpOut.stdout,
        scanOut.stdout,
        docOut.stdout,
        humanEnable.stdout,
        humanDisable.stdout,
      ].join("\n");

      for (const jargon of FORBIDDEN_RAW_JARGON) {
        expect(combinedHumanText).not.toContain(jargon);
      }
    } finally {
      engineCtx.close();
    }
  });
});
