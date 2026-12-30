import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";
import {
  createStudioEngineContext,
  execFileSafe,
  executeCollect,
  executeEnablement,
  initLibrary,
  planCollect,
  planEnablement,
  updatePersonalMetadata,
} from "@skill-studio/engine";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

async function gitCommitRepo(repoDir: string, message: string): Promise<void> {
  if (!fs.existsSync(path.join(repoDir, ".git"))) {
    await execFileSafe("git", ["init", "-b", "main"], { cwd: repoDir });
    await execFileSafe("git", ["config", "user.email", "e2e@example.com"], { cwd: repoDir });
    await execFileSafe("git", ["config", "user.name", "E2E Sandbox"], { cwd: repoDir });
  }
  await execFileSafe("git", ["add", "-A"], { cwd: repoDir });
  await execFileSafe("git", ["commit", "-m", message], { cwd: repoDir });
}

function mustExist<T>(val: T | null | undefined, label: string): T {
  if (val === null || val === undefined) {
    throw new Error(`Expected ${label} to exist`);
  }
  return val;
}

test.describe("Skill Studio Desktop E2E-03 & E2E-10 (Isolated Sandbox)", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us3-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-03: subpath update check -> view file diff -> batch upgrade preserving Chinese notes & host link -> single-asset rollback", async () => {
    const libDir = path.join(sandbox.workspaceDir, "e2e-03-lib");
    const monorepoDir = sandbox.createTempDir("e2e-03-monorepo");
    sandbox.writeSampleSkill(path.join(monorepoDir, "skills"), "doc-polisher", {
      body: "# Doc Polisher v1.0\n",
      extraFiles: { "references/style.md": "Style rules v1\n" },
    });
    sandbox.writeSampleSkill(path.join(monorepoDir, "skills"), "unrelated-sibling", {
      body: "# Unrelated Sibling v1.0\n",
    });
    await gitCommitRepo(monorepoDir, "feat: v1 monorepo");

    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(seedCtx, { dir: libDir, name: "更新回退桌面库", activate: true });
      const cPlan = await planCollect(seedCtx, {
        sourceIdOrLocator: monorepoDir,
        skillNames: ["doc-polisher"],
      });
      const collected = await executeCollect(seedCtx, {
        sourceIdOrLocator: monorepoDir,
        skillNames: ["doc-polisher"],
        planDigest: cPlan.planDigest,
      });
      const docAsset = mustExist(collected.assets[0], "docAsset");

      updatePersonalMetadata(seedCtx, {
        assetId: docAsset.assetId,
        zhName: "文档润色专家",
        tags: ["技术写作", "无损升级"],
        notesMarkdown: "无论升级多少次都必须100%保留的中文维护备注",
      });

      const ePlan = planEnablement(seedCtx, {
        action: "enable",
        assetId: docAsset.assetId,
        targets: ["codex"],
        scope: "global",
      });
      executeEnablement(seedCtx, {
        action: "enable",
        assetId: docAsset.assetId,
        targets: ["codex"],
        scope: "global",
        planDigest: ePlan.planDigest,
      });
    } finally {
      seedCtx.close();
    }

    const codexSkillMd = path.join(sandbox.hostDirs.codex, "doc-polisher", "SKILL.md");
    expect(fs.readFileSync(codexSkillMd, "utf8")).toContain("Doc Polisher v1.0");

    // 1. Modify ONLY unrelated-sibling before launching -> verify 0 false-positive alert
    sandbox.writeSampleSkill(path.join(monorepoDir, "skills"), "unrelated-sibling", {
      body: "# Unrelated Sibling v2.0\n",
    });
    await gitCommitRepo(monorepoDir, "feat: sibling only");

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const window = await electronApp.firstWindow();
      await window.getByTestId("nav-updates").click();

      await window.getByRole("button", { name: "立即检查更新" }).click();
      const updateList = window.getByRole("region", { name: "更新中心资产列表" });
      await expect(updateList).toContainText("文档润色专家 (doc-polisher)");
      await expect(updateList).toContainText("状态：已是最新");

      // 2. Commit v2 change to doc-polisher -> check updates -> inspect file diff
      sandbox.writeSampleSkill(path.join(monorepoDir, "skills"), "doc-polisher", {
        body: "# Doc Polisher v2.0\n",
        extraFiles: { "references/style.md": "Style rules v2 enhanced\n" },
      });
      await gitCommitRepo(monorepoDir, "feat: doc-polisher v2");

      await window.getByRole("button", { name: "立即检查更新" }).click();
      await expect(updateList).toContainText("状态：有可用更新");

      await window.getByRole("button", { name: "查看文件差异" }).click();
      const diffRegion = window.getByRole("region", { name: "文件级差异对比视图" });
      await expect(diffRegion).toContainText("references/style.md");
      await expect(diffRegion).toContainText("+Style rules v2 enhanced");

      // 3. Batch update preview & confirm -> host link reads v2.0
      await window.getByRole("button", { name: "预览批量更新..." }).click();
      const batchDialog = window.getByRole("dialog", { name: "批量更新确认预览" });
      await expect(batchDialog).toContainText("doc-polisher");
      await batchDialog.getByRole("button", { name: "确认执行批量更新" }).click();

      const summaryRegion = window.getByRole("region", { name: "批量更新执行结果汇总" });
      await expect(summaryRegion).toContainText("成功升级（1 项）");
      expect(fs.readFileSync(codexSkillMd, "utf8")).toContain("Doc Polisher v2.0");

      // 4. Verify Chinese personal metadata & search survived upstream upgrade 100%
      await window.getByTestId("nav-library").click();
      await window.getByLabel("搜索技能资产").fill("必须100%保留的中文维护备注");
      const libRegion = window.getByRole("region", { name: "受管技能资产列表" });
      await expect(libRegion).toContainText("文档润色专家 (doc-polisher)");

      // 5. Return to Updates -> open Rollback drawer -> rollback to v1.0
      await window.getByTestId("nav-updates").click();
      await window.getByRole("button", { name: "历史版本回退..." }).click();
      const rbDialog = window.getByRole("dialog", { name: "历史版本回退抽屉" });
      await expect(rbDialog).toContainText("校验正常");
      await rbDialog.getByRole("button", { name: "回退至此版本" }).click();

      await expect(window.getByText(/精确回退至历史版本/)).toBeVisible();
      expect(fs.readFileSync(codexSkillMd, "utf8")).toContain("Doc Polisher v1.0");
    } finally {
      await electronApp.close();
    }
  });

  test("E2E-10: upstream unreachable check-failed classification, local tampering pause, partial batch failure isolation & corrupted rollback protection", async () => {
    const libDir = path.join(sandbox.workspaceDir, "e2e-10-lib");
    const repoTamper = sandbox.createTempDir("e2e-10-repo-tamper");
    sandbox.writeSampleSkill(repoTamper, "tampered-guard", { body: "# Tampered Guard v1.0\n" });

    const repoFlaky = sandbox.createTempDir("e2e-10-repo-flaky");
    sandbox.writeSampleSkill(repoFlaky, "flaky-remote", { body: "# Flaky Remote v1.0\n" });

    let tamperedL2CurrentDir = "";
    let flakyAssetId = "";
    let flakyV1TreeSha = "";

    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(seedCtx, { dir: libDir, name: "异常恢复保护库", activate: true });

      const p1 = await planCollect(seedCtx, {
        sourceIdOrLocator: repoTamper,
        skillNames: ["tampered-guard"],
      });
      const c1 = await executeCollect(seedCtx, {
        sourceIdOrLocator: repoTamper,
        skillNames: ["tampered-guard"],
        planDigest: p1.planDigest,
      });
      const tamperedAsset = mustExist(c1.assets[0], "tamperedAsset");
      tamperedL2CurrentDir = seedCtx.managedStore.getExternalCurrentSkillLink(
        tamperedAsset.assetId,
        "tampered-guard",
      );

      const p2 = await planCollect(seedCtx, {
        sourceIdOrLocator: repoFlaky,
        skillNames: ["flaky-remote"],
      });
      const c2 = await executeCollect(seedCtx, {
        sourceIdOrLocator: repoFlaky,
        skillNames: ["flaky-remote"],
        planDigest: p2.planDigest,
      });
      const flakyAsset = mustExist(c2.assets[0], "flakyAsset");
      flakyAssetId = flakyAsset.assetId;
      flakyV1TreeSha = mustExist(c2.locks[0], "flakyV1Lock").lockedTreeSha256;

      // Enable flaky-remote in Codex to verify its active installation survives upstream failure
      const enPlan = planEnablement(seedCtx, {
        action: "enable",
        assetId: flakyAsset.assetId,
        targets: ["codex"],
        scope: "global",
      });
      executeEnablement(seedCtx, {
        action: "enable",
        assetId: flakyAsset.assetId,
        targets: ["codex"],
        scope: "global",
        planDigest: enPlan.planDigest,
      });
    } finally {
      seedCtx.close();
    }

    // Prepare v2 in both repos + unauthorized local edit inside tampered-guard L2 directory
    sandbox.writeSampleSkill(repoTamper, "tampered-guard", { body: "# Tampered Guard v2.0\n" });
    sandbox.writeSampleSkill(repoFlaky, "flaky-remote", { body: "# Flaky Remote v2.0\n" });
    fs.appendFileSync(path.join(tamperedL2CurrentDir, "SKILL.md"), "\nManual local hotfix!\n");

    const codexFlakyMd = path.join(sandbox.hostDirs.codex, "flaky-remote", "SKILL.md");

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const window = await electronApp.firstWindow();
      await window.getByTestId("nav-updates").click();

      // 1. Check updates: tampered-guard marked as local-modified protection; flaky-remote has v2 candidate
      await window.getByRole("button", { name: "立即检查更新" }).click();
      const updateList = window.getByRole("region", { name: "更新中心资产列表" });
      await expect(updateList).toContainText("本地修改保护（检测到未授权修改，已自动暂停覆盖）");

      // 2. Simulate upstream outage on repoFlaky right before batch update execution
      fs.rmSync(repoFlaky, { recursive: true, force: true });

      await window.getByRole("button", { name: "预览批量更新..." }).click();
      const batchDialog = window.getByRole("dialog", { name: "批量更新确认预览" });
      await expect(batchDialog).toContainText("本地修改保护自动暂停（1 项）：tampered-guard");
      await batchDialog.getByRole("button", { name: "确认执行批量更新" }).click();

      // Verify tampered-guard paused (local hotfix preserved) & flaky-remote failed safely (v1.0 preserved!)
      const summaryRegion = window.getByRole("region", { name: "批量更新执行结果汇总" });
      await expect(summaryRegion).toContainText("需人工处理 / 本地修改保护暂停（1 项）");
      await expect(summaryRegion).toContainText("更新失败 · 已保留原有可用版本（1 项）");
      expect(fs.readFileSync(path.join(tamperedL2CurrentDir, "SKILL.md"), "utf8")).toContain(
        "Manual local hotfix!",
      );
      expect(fs.readFileSync(codexFlakyMd, "utf8")).toContain("Flaky Remote v1.0");

      // 3. Re-run check while repoFlaky is unreachable -> explicitly distinguishes check-failed from up-to-date
      await window.getByRole("button", { name: "立即检查更新" }).click();
      await expect(updateList).toContainText(
        "检查失败（上游不可达或限流 [UPSTREAM_MISSING]，非已是最新）",
      );

      // 4. Create a corrupted fake historical revision directory in L2 and verify rollback blocks cleanly without breaking v1.0
      const fakeCorruptedSha = "a".repeat(64);
      const corruptedDir = path.join(
        sandbox.appDataDir,
        "managed-store",
        "external",
        flakyAssetId,
        "revisions",
        fakeCorruptedSha,
        "flaky-remote",
      );
      fs.mkdirSync(corruptedDir, { recursive: true });
      fs.writeFileSync(path.join(corruptedDir, "SKILL.md"), "corrupted mismatched sha content");

      const flakyCard = window.getByRole("article", { name: "更新资产卡片 flaky-remote" });
      await flakyCard.getByRole("button", { name: "历史版本回退..." }).click();
      const rbDialog = window.getByRole("dialog", { name: "历史版本回退抽屉" });
      await expect(rbDialog).toContainText(flakyV1TreeSha.slice(0, 12));
      await expect(rbDialog).toContainText("恢复材料损坏或缺失");
      await rbDialog.getByRole("button", { name: "回退至此版本" }).click();

      await expect(window.getByRole("alert")).toContainText("摘要校验失败");
      expect(fs.readFileSync(codexFlakyMd, "utf8")).toContain("Flaky Remote v1.0");
    } finally {
      await electronApp.close();
    }
  });
});
