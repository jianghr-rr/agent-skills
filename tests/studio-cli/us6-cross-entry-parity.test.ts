import fs from "node:fs";
import path from "node:path";
import { runCli } from "@skill-studio/cli";
import {
  createStudioEngineContext,
  type HealthDiagnosticReport,
  type StudioEngineContext,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, type HostEnablementEvaluation } from "@skill-studio/shared";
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

async function invokeCliJson<T = Record<string, unknown>>(
  sandbox: StudioSandbox,
  args: readonly string[],
): Promise<{
  exitCode: number;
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

function createDesktopIpcTestHarness(sandbox: StudioSandbox): {
  router: StudioIpcRouter;
  close(): void;
} {
  let ctx: StudioEngineContext | null = null;
  const router = new StudioIpcRouter(() => {
    if (!ctx) {
      ctx = createStudioEngineContext({ env: sandbox.env });
    }
    return ctx;
  });
  registerUs1LibraryHandlers(router);
  registerUs2SourceEnableHandlers(router);
  registerUs3UpdateHandlers(router);
  registerUs4AuthoringHandlers(router);
  registerUs5ExternalHandlers(router);
  registerUs6DoctorBackupHandlers(router);
  registerFoundationsV2Handlers(router);

  return {
    router,
    close() {
      ctx?.close();
      ctx = null;
    },
  };
}

describe("US6 CLI & Desktop IPC Cross-Entry Parity (T052 / T055 / AC-27)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(async () => {
    sandbox = createStudioSandbox("studio-us6-parity-");
    libDir = path.join(sandbox.workspaceDir, "parity-lib");
    const init = await invokeCliJson(sandbox, ["library", "init", libDir, "--activate"]);
    expect(init.exitCode).toBe(0);
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("guarantees 100% identical ownership, conflict, doctor & backup results and bidirectional state sync between CLI and Desktop IPC", async () => {
    const desktop = createDesktopIpcTestHarness(sandbox);
    try {
      // Seed external installations, shadowing, broken link, and a multi-skill source
      sandbox.writeSampleSkill(sandbox.hostDirs.codex, "unmanaged-blocker");
      sandbox.writeSampleSkill(sandbox.hostDirs.antigravity, "shadow-demo");
      sandbox.writeSampleSkill(sandbox.hostDirs.agents, "shadow-demo");
      fs.symlinkSync(
        path.join(sandbox.workspaceDir, "nowhere", "broken-ext"),
        path.join(sandbox.hostDirs.claude, "broken-ext"),
      );

      const srcRepo = sandbox.createTempDir("parity-src-repo");
      sandbox.writeSampleSkill(srcRepo, "unmanaged-blocker", { body: "# Managed Blocker v1\n" });
      sandbox.writeSampleSkill(srcRepo, "sync-helper", { body: "# Sync Helper v1\n" });

      // 1. CLI collect -> Desktop IPC `asset:list` sees identical assets immediately
      const cliCollect = await invokeCliJson<{
        assets: Array<{ assetId: string; skillName: string }>;
      }>(sandbox, ["collect", srcRepo, "--skill", "unmanaged-blocker", "--skill", "sync-helper"]);
      expect(cliCollect.exitCode).toBe(0);
      const blockerId =
        cliCollect.envelope.data.assets.find((a) => a.skillName === "unmanaged-blocker")?.assetId ??
        "";
      const syncHelperId =
        cliCollect.envelope.data.assets.find((a) => a.skillName === "sync-helper")?.assetId ?? "";

      const ipcList1 = await desktop.router.dispatch<
        Array<{ asset: { assetId: string; skillName: string } }>
      >("asset:list", {});
      expect(ipcList1.ok).toBe(true);
      expect(ipcList1.data?.map((a) => a.asset.assetId).sort()).toEqual(
        [blockerId, syncHelperId].sort(),
      );

      // 2. Identical conflict decision & zero side effects on preview (`enable --dry-run` vs `enablement:plan`)
      const projectDir = sandbox.createProjectDir("parity-web-app");
      await desktop.router.dispatch("project:register", { dir: projectDir, name: "Parity Web" });

      const cliConflict = await invokeCliJson<{
        plan: { canExecute: boolean; items: Array<{ conflictReason: string | null }> };
      }>(sandbox, ["enable", blockerId, "--target", "codex", "--dry-run"]);
      expect(cliConflict.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);

      const ipcConflict = await desktop.router.dispatch<{
        canExecute: boolean;
        items: Array<{ conflictReason: string | null }>;
      }>("enablement:plan", {
        action: "enable",
        assetId: blockerId,
        targets: ["codex"],
        scope: "global",
      });
      expect(ipcConflict.ok).toBe(true);
      expect(ipcConflict.data?.canExecute).toBe(false);
      expect(ipcConflict.data?.items[0]?.conflictReason).toBe(
        cliConflict.envelope.data.plan.items[0]?.conflictReason,
      );

      // Shared project directory preview (`codex` + `antigravity` -> `.agents/skills`) produces 0 writes on both ends
      const cliSharedDry = await invokeCliJson<{
        plan: { items: Array<{ sharedHosts: string[]; installPath: string }> };
      }>(sandbox, [
        "enable",
        syncHelperId,
        "--target",
        "codex,antigravity",
        "--scope",
        "project",
        "--project",
        projectDir,
        "--dry-run",
      ]);
      expect(cliSharedDry.exitCode).toBe(0);

      const ipcSharedPlan = await desktop.router.dispatch<{
        planDigest: string;
        items: Array<{ sharedHosts: string[]; installPath: string }>;
      }>("enablement:plan", {
        action: "enable",
        assetId: syncHelperId,
        targets: ["codex", "antigravity"],
        scope: "project",
        projectDir,
      });
      expect(ipcSharedPlan.ok).toBe(true);
      expect(ipcSharedPlan.data?.items).toHaveLength(1);
      expect(ipcSharedPlan.data?.items[0]?.sharedHosts).toEqual(
        cliSharedDry.envelope.data.plan.items[0]?.sharedHosts,
      );
      expect(fs.existsSync(path.join(projectDir, ".agents", "skills", "sync-helper"))).toBe(false);

      // 3. Desktop IPC executes enablement & Chinese metadata update -> CLI `scan` and `asset list` see exact state
      const ipcExecEn = await desktop.router.dispatch("enablement:execute", {
        action: "enable",
        assetId: syncHelperId,
        targets: ["codex", "antigravity"],
        scope: "project",
        projectDir,
        planDigest: ipcSharedPlan.data?.planDigest,
      });
      expect(ipcExecEn.ok).toBe(true);

      await desktop.router.dispatch("asset:updatePersonalMeta", {
        assetId: syncHelperId,
        zhName: "跨端同步助手",
        tags: ["一致性"],
      });

      const cliSearch = await invokeCliJson<{
        assets: Array<{ asset: { assetId: string }; personalMeta: { zhName: string } }>;
      }>(sandbox, ["asset", "list", "--search", "跨端同步助手"]);
      expect(cliSearch.exitCode).toBe(0);
      expect(cliSearch.envelope.data.assets[0]?.asset.assetId).toBe(syncHelperId);

      // 4. `scan` and `doctor` parity between CLI (`--fail-on-issues` exitCode 4) and Desktop IPC
      const cliScan = await invokeCliJson<{ evaluations: HostEnablementEvaluation[] }>(sandbox, [
        "scan",
        "--all-targets",
      ]);
      const ipcScan = await desktop.router.dispatch<{ evaluations: HostEnablementEvaluation[] }>(
        "scan:hosts",
        { allTargets: true },
      );
      expect(cliScan.envelope.data.evaluations).toEqual(ipcScan.data?.evaluations);

      const cliDocOk = await invokeCliJson<HealthDiagnosticReport>(sandbox, ["doctor"]);
      expect(cliDocOk.exitCode).toBe(0);

      const cliDocFail = await invokeCliJson<HealthDiagnosticReport>(sandbox, [
        "doctor",
        "--fail-on-issues",
      ]);
      expect(cliDocFail.exitCode).toBe(CLI_EXIT_CODES.HEALTH_OR_GIT_CONFLICT);

      const ipcDoc = await desktop.router.dispatch<HealthDiagnosticReport>("doctor:run", {
        allTargets: true,
      });
      expect(ipcDoc.ok).toBe(true);
      expect(ipcDoc.data?.issues).toEqual(cliDocOk.envelope.data.issues);

      // 5. CLI `backup export --out` & `backup restore --from` round-trip
      const archivePath = path.join(sandbox.workspaceDir, "cli-parity.skillstudio-backup.tar.gz");
      const cliExport = await invokeCliJson(sandbox, ["backup", "export", "--out", archivePath]);
      expect(cliExport.exitCode).toBe(0);
      expect(fs.existsSync(archivePath)).toBe(true);

      const ipcInspect = await desktop.router.dispatch<{ manifest: { assetCount: number } }>(
        "backup:inspectArchive",
        { archivePath },
      );
      expect(ipcInspect.ok).toBe(true);
      expect(ipcInspect.data?.manifest.assetCount).toBe(2);

      const dryRestore = await invokeCliJson(sandbox, [
        "backup",
        "restore",
        "--from",
        archivePath,
        "--dry-run",
      ]);
      expect(dryRestore.exitCode).toBe(0);
    } finally {
      desktop.close();
    }
  });
});
