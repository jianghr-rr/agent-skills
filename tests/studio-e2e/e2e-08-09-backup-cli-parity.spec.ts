import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { _electron as electron, expect, test } from "@playwright/test";
import { runCli } from "@skill-studio/cli";
import {
  computeDirectoryTreeSha256,
  createNativeAsset,
  createStudioEngineContext,
  executeCollect,
  executeEnablement,
  initLibrary,
  planEnablement,
  publishStableSnapshot,
  updatePersonalMetadata,
} from "@skill-studio/engine";
import { selectStudioOption } from "../helpers/studio-e2e-select.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

async function invokeCliJson<T = Record<string, unknown>>(
  sandbox: StudioSandbox,
  args: readonly string[],
): Promise<{
  exitCode: number;
  envelope: {
    ok: boolean;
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

test.describe("Skill Studio Desktop E2E-08 & E2E-09 (Isolated Sandbox)", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us6-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-08: read-only Doctor view + zero-credential backup export -> air-gapped fresh sandbox restore (0 host writes before reconfirmation) -> corrupted backup rejected with 0 overwrite", async () => {
    const libDir = path.join(sandbox.workspaceDir, "e2e-backup-source-lib");
    const upstreamDir = sandbox.createTempDir("e2e-backup-upstream");
    sandbox.writeSampleSkill(upstreamDir, "offline-helper", {
      body: "# Offline Helper v1\n",
    });

    // Seed Doctor anomalies (broken external link + precedence shadowing) to verify read-only DoctorView
    const brokenExtLink = path.join(sandbox.hostDirs.claude, "dangling-ext");
    fs.symlinkSync(path.join(sandbox.workspaceDir, "missing", "dangling-ext"), brokenExtLink);
    sandbox.writeSampleSkill(sandbox.hostDirs.antigravity, "shadow-skill");
    sandbox.writeSampleSkill(sandbox.hostDirs.agents, "shadow-skill");

    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(seedCtx, { dir: libDir, name: "离线备份源库", activate: true });
      const nativeRes = createNativeAsset(seedCtx, {
        skillName: "arch-playbook",
        description: "Architecture playbook for offline restore verification.",
        body: "# Architecture Playbook v1\n",
      });
      publishStableSnapshot(seedCtx, {
        assetId: nativeRes.asset.assetId,
        versionLabel: "v0.1.0",
      });
      updatePersonalMetadata(seedCtx, {
        assetId: nativeRes.asset.assetId,
        zhName: "架构实战手册",
        tags: ["离线备份", "核心"],
        notesMarkdown: "换机断网恢复后依然能搜到这条独家备注",
      });
      const enPlan = planEnablement(seedCtx, {
        action: "enable",
        assetId: nativeRes.asset.assetId,
        targets: ["codex"],
      });
      executeEnablement(seedCtx, {
        action: "enable",
        assetId: nativeRes.asset.assetId,
        targets: ["codex"],
        planDigest: enPlan.planDigest,
      });

      await executeCollect(seedCtx, {
        sourceIdOrLocator: upstreamDir,
        skillNames: ["offline-helper"],
      });
    } finally {
      seedCtx.close();
    }

    const archivePath = path.join(sandbox.workspaceDir, "e2e-full.skillstudio-backup.tar.gz");
    const secretToken = ["ghp", "_NeverEchoOrExportThisSecretToken987654"].join("");

    // Part A: Source machine — verify read-only Doctor, save Keychain PAT (no plaintext echo), and export backup
    const sourceApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const win = await sourceApp.firstWindow();

      // Check DoctorView 6-category read-only diagnostics
      await win.getByTestId("nav-doctor").click();
      await expect(win.getByRole("note", { name: "健康检查只读安全声明" })).toBeVisible();
      await expect(win.getByRole("region", { name: "2. 失效外部链接" })).toContainText(
        "dangling-ext",
      );
      await expect(win.getByRole("region", { name: "5. AI 工具优先级同名遮蔽" })).toContainText(
        "shadow-skill",
      );
      // Confirm Doctor left broken external link untouched
      expect(fs.lstatSync(brokenExtLink).isSymbolicLink()).toBe(true);

      // Navigate to Settings -> save PAT in memory keychain -> assert never echoed in UI
      await win.getByTestId("nav-settings").click();
      await win.getByLabel("GitHub 个人访问令牌").fill(secretToken);
      await win.getByRole("button", { name: "保存令牌至钥匙串" }).click();
      await expect(win.getByText("已配置（不回显明文）")).toBeVisible();
      await expect(win.getByLabel("GitHub 个人访问令牌")).toHaveValue("");
      expect(await win.content()).not.toContain(secretToken);

      // Export offline backup archive
      await win.getByLabel("备份包输出路径").fill(archivePath);
      await win.getByRole("button", { name: "导出离线备份包" }).click();
      await expect(win.getByText(/已导出零凭据离线备份包/)).toBeVisible();
      expect(fs.existsSync(archivePath)).toBe(true);

      const tarContent = zlib.gunzipSync(fs.readFileSync(archivePath)).toString("utf8");
      expect(tarContent).not.toContain(secretToken);
    } finally {
      await sourceApp.close();
    }

    // Delete upstream directory so restore is guaranteed 100% offline
    fs.rmSync(upstreamDir, { recursive: true, force: true });

    // Part B: Brand-new isolated air-gapped machine — restore assets & Chinese notes with 0 host writes before reconfirmation, and block corrupted archive
    const targetMachine = createStudioSandbox("studio-e2e-us6-target-");
    try {
      const restoredLibDir = path.join(targetMachine.workspaceDir, "airgapped-restored-lib");
      const targetEnv = {
        ...targetMachine.toElectronLaunchEnv(),
        SKILL_STUDIO_SIMULATE_UPSTREAM_FAILURE: "NETWORK_ERROR",
      };

      const targetApp = await electron.launch({
        args: [DESKTOP_MAIN_ENTRY],
        env: targetEnv,
      });

      try {
        const win = await targetApp.firstWindow();
        await win.getByTestId("nav-settings").click();

        await win.getByLabel("待恢复备份包路径").fill(archivePath);
        await win.getByLabel("恢复目标资产库目录").fill(restoredLibDir);
        await win.getByRole("button", { name: "校验并预览恢复计划" }).click();

        const confirmPanel = win.getByRole("region", { name: "离线恢复确认面板" });
        await expect(confirmPanel).toContainText("SHA-256 完整性校验通过");
        await expect(confirmPanel).toContainText("arch-playbook@codex(global)");
        await expect(
          confirmPanel.getByLabel("确认在新设备重建原 AI 工具启用软链接"),
        ).not.toBeChecked();

        await confirmPanel.getByRole("button", { name: "确认执行离线恢复" }).click();
        await expect(
          win.getByText(/已完成离线恢复：共恢复 2 项资产，重建工具链接 0 条/),
        ).toBeVisible();

        // Host directories remain 100% untouched before host reconfirmation
        expect(fs.readdirSync(targetMachine.hostDirs.codex)).toEqual([]);
        expect(fs.readdirSync(targetMachine.hostDirs.claude)).toEqual([]);

        // Verify Chinese notes & assets are searchable in Library view
        await win.getByTestId("nav-library").click();
        await win.getByLabel("搜索技能资产").fill("独家备注");
        const listRegion = win.getByRole("region", { name: "受管技能资产列表" });
        await expect(listRegion).toContainText("架构实战手册 (arch-playbook)");

        // Tamper with archive bytes -> Settings restore preview rejects corrupted archive with 0 bytes overwritten!
        const rawTar = Buffer.from(zlib.gunzipSync(fs.readFileSync(archivePath)));
        const idx = rawTar.indexOf("Offline Helper v1");
        expect(idx).toBeGreaterThan(0);
        rawTar[idx] = "Z".charCodeAt(0);
        const badArchivePath = path.join(
          targetMachine.workspaceDir,
          "corrupted.skillstudio-backup.tar.gz",
        );
        fs.writeFileSync(badArchivePath, zlib.gzipSync(rawTar));
        const beforeTreeSha = computeDirectoryTreeSha256(restoredLibDir);

        await win.getByTestId("nav-settings").click();
        await win.getByLabel("待恢复备份包路径").fill(badArchivePath);
        await win.getByLabel("恢复目标资产库目录").fill(restoredLibDir);
        await win.getByRole("button", { name: "校验并预览恢复计划" }).click();

        await expect(win.getByRole("alert")).toContainText("完整性核验失败");
        expect(computeDirectoryTreeSha256(restoredLibDir)).toBe(beforeTreeSha);
      } finally {
        await targetApp.close();
      }
    } finally {
      targetMachine.assertRealHomeUntouched();
      targetMachine.cleanup();
    }
  });

  test("E2E-09: CLI collect/enable/update -> Desktop refresh syncs immediately -> Desktop edit/disable -> CLI --json query matches 100%", async () => {
    const libDir = path.join(sandbox.workspaceDir, "e2e-parity-lib");
    const repoDir = sandbox.createTempDir("e2e-parity-upstream");
    sandbox.writeSampleSkill(repoDir, "cross-sync-skill", {
      body: "# Cross Sync Skill v1\n",
    });

    await invokeCliJson(sandbox, ["library", "init", libDir, "--activate"]);

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const win = await electronApp.firstWindow();

      // 1. Run CLI collect + enable + upstream v2 update while Desktop app is open
      const col = await invokeCliJson<{ assets: Array<{ assetId: string }> }>(sandbox, [
        "collect",
        repoDir,
        "--skill",
        "cross-sync-skill",
      ]);
      expect(col.exitCode).toBe(0);
      const assetId = col.envelope.data.assets[0]?.assetId ?? "";

      const en = await invokeCliJson(sandbox, ["enable", assetId, "--target", "codex"]);
      expect(en.exitCode).toBe(0);

      sandbox.writeSampleSkill(repoDir, "cross-sync-skill", {
        body: "# Cross Sync Skill v2-from-cli\n",
      });
      await invokeCliJson(sandbox, ["update", "check"]);
      const upd = await invokeCliJson(sandbox, ["update", "apply", "--batch"]);
      expect(upd.exitCode).toBe(0);

      // 2. Refresh Desktop UI -> Library and Agents views immediately reflect CLI state!
      await win.getByRole("button", { name: "刷新状态" }).click();
      await win.getByTestId("nav-library").click();
      await expect(win.getByRole("region", { name: "受管技能资产列表" })).toContainText(
        "cross-sync-skill",
      );

      await win.getByRole("button", { name: /cross-sync-skill/ }).click();
      const editor = win.getByRole("region", { name: "资产文档编辑器" });
      await expect(editor.getByLabel("Markdown 源码编辑器")).toHaveValue(
        /Cross Sync Skill v2-from-cli/,
      );

      // 3. Mutate Chinese personal metadata in Desktop UI & disable Codex link in AgentsView
      await win.getByLabel("中文名称").fill("跨端双向同步技能");
      await win.getByLabel("个人维护备注").fill("桌面端写入备注供 CLI 核验");
      await win.getByRole("button", { name: "保存个人知识" }).click();
      await expect(win.getByText("个人知识已保存")).toBeVisible();

      await win.getByTestId("nav-agents").click();
      await selectStudioOption(win, "选择目标受管资产", assetId);
      await win.getByRole("button", { name: "预览并停用..." }).click();
      const planDialog = win.getByRole("dialog", { name: "AI 工具启停变更确认" });
      await planDialog.getByRole("button", { name: "确认关闭" }).click();
      await expect(win.getByText(/已完成停用：cross-sync-skill/)).toBeVisible();

      // 4. Query from CLI `--json` -> reflects Desktop Chinese metadata and disabled host link 100%
      const cliList = await invokeCliJson<{
        assets: Array<{ asset: { assetId: string }; personalMeta: { zhName: string } }>;
      }>(sandbox, ["asset", "list", "--search", "桌面端写入备注"]);
      expect(cliList.exitCode).toBe(0);
      expect(cliList.envelope.data.assets).toHaveLength(1);
      expect(cliList.envelope.data.assets[0]?.personalMeta.zhName).toBe("跨端双向同步技能");

      const cliScan = await invokeCliJson<{ evaluations: unknown[] }>(sandbox, [
        "scan",
        "--target",
        "codex",
      ]);
      expect(cliScan.exitCode).toBe(0);
      expect(cliScan.envelope.data.evaluations).toHaveLength(0);
    } finally {
      await electronApp.close();
    }
  });
});
