import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";
import {
  createStudioEngineContext,
  initLibrary,
  readLibraryAssetsFile,
  writeLibraryAssetsFile,
} from "@skill-studio/engine";
import { createAssetId } from "@skill-studio/shared";
import { selectStudioOption } from "../helpers/studio-e2e-select.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

test.describe("Skill Studio Desktop E2E-01 & E2E-07 (Isolated Sandbox)", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us1-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-01: first launch onboarding -> create non-Git library -> read-only multi-host scan -> ownership view with 0 file mutations", async () => {
    // Pre-populate external real directory in Codex and external symlink in Claude
    const extRealDir = sandbox.writeSampleSkill(sandbox.hostDirs.codex, "ext-real-tool");
    const thirdPartyDir = sandbox.writeSampleSkill(
      sandbox.createTempDir("external-repo"),
      "ext-linked-tool",
    );
    const extLinkPath = path.join(sandbox.hostDirs.claude, "ext-linked-tool");
    fs.symlinkSync(thirdPartyDir, extLinkPath);

    const beforeRealStat = fs.lstatSync(extRealDir);
    const beforeRealMdStat = fs.lstatSync(path.join(extRealDir, "SKILL.md"));
    const beforeLinkStat = fs.lstatSync(extLinkPath);

    const nonGitLibPath = path.join(sandbox.workspaceDir, "my-first-library");

    const coldStartBeginMs = performance.now();
    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const window = await electronApp.firstWindow();
      await expect(
        window.getByRole("heading", {
          name: "欢迎使用 Skill Studio — 创建或打开您的本地技能库",
        }),
      ).toBeVisible();
      const coldStartInteractiveMs = performance.now() - coldStartBeginMs;
      // Performance gate (plan.md / T072): Desktop cold start to interactive < 2s (2000ms)
      expect(coldStartInteractiveMs).toBeLessThan(2000);

      await window.getByLabel("资产库目录路径").fill(nonGitLibPath);
      await window.getByLabel("资产库名称").fill("我的非Git技能库");
      await window.getByRole("button", { name: "创建并激活资产库" }).click();

      // Verify non-Git library activated cleanly in UI and L1 manifests written on disk
      await expect(window.getByText("非 Git 普通目录（本地功能完整可用）")).toBeVisible();
      expect(fs.existsSync(path.join(nonGitLibPath, "skill-studio.library.json"))).toBe(true);
      expect(fs.existsSync(path.join(nonGitLibPath, "sources.json"))).toBe(true);
      expect(fs.existsSync(path.join(nonGitLibPath, "library-assets.json"))).toBe(true);
      expect(fs.existsSync(path.join(nonGitLibPath, "collections.lock.json"))).toBe(true);

      // Trigger read-only host scan and verify ownership & honest "未知" load state
      await window.getByRole("button", { name: "扫描本机 AI 工具" }).click();
      const scanTable = window.getByRole("table", { name: "AI 工具技能扫描结果表" });
      await expect(scanTable).toContainText("ext-real-tool");
      await expect(scanTable).toContainText("电脑原有文件夹（未接入管理）");
      await expect(scanTable).toContainText("ext-linked-tool");
      await expect(scanTable).toContainText("电脑原有快捷连接（未接入管理）");
      await expect(scanTable).toContainText("未知");

      // Verify 0 mtime / inode modifications on pre-existing external installations
      const afterRealStat = fs.lstatSync(extRealDir);
      const afterRealMdStat = fs.lstatSync(path.join(extRealDir, "SKILL.md"));
      const afterLinkStat = fs.lstatSync(extLinkPath);
      expect(afterRealStat.ino).toBe(beforeRealStat.ino);
      expect(afterRealStat.mtimeMs).toBe(beforeRealStat.mtimeMs);
      expect(afterRealMdStat.ino).toBe(beforeRealMdStat.ino);
      expect(afterRealMdStat.mtimeMs).toBe(beforeRealMdStat.mtimeMs);
      expect(afterLinkStat.ino).toBe(beforeLinkStat.ino);
      expect(afterLinkStat.mtimeMs).toBe(beforeLinkStat.mtimeMs);
    } finally {
      await electronApp.close();
    }
  });

  test("E2E-07: edit Chinese notes & tags -> search hit -> periodic review unknown state & mark reviewed -> archive preserves content & host link + controlled remove guard", async () => {
    const libDir = path.join(sandbox.workspaceDir, "knowledge-e2e-lib");
    const secondLibDir = path.join(sandbox.workspaceDir, "secondary-empty-lib");
    const reviewAssetId = createAssetId();
    const secondaryAssetId = createAssetId();

    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    let codexSymlinkPath = "";
    try {
      initLibrary(seedCtx, { dir: secondLibDir, name: "备用第二技能库", activate: false });
      initLibrary(seedCtx, { dir: libDir, name: "个人知识验证库", activate: true });
      const reviewSkillDir = sandbox.writeSampleSkill(path.join(libDir, "skills"), "code-reviewer");
      sandbox.writeSampleSkill(path.join(libDir, "skills"), "doc-writer");

      writeLibraryAssetsFile(libDir, {
        schemaVersion: "1.0",
        defaultUpdatePolicy: "standard",
        assets: [
          {
            assetId: reviewAssetId,
            skillName: "code-reviewer",
            kind: "native",
            authoringMode: "handwritten",
            sourceRef: "skills/code-reviewer",
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            createdAt: "2026-10-01T00:00:00.000Z",
            updatedAt: "2026-10-01T00:00:00.000Z",
          },
          {
            assetId: secondaryAssetId,
            skillName: "doc-writer",
            kind: "native",
            authoringMode: "handwritten",
            sourceRef: "skills/doc-writer",
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            createdAt: "2026-12-28T00:00:00.000Z",
            updatedAt: "2026-12-28T00:00:00.000Z",
          },
        ],
      });

      codexSymlinkPath = path.join(sandbox.hostDirs.codex, "code-reviewer");
      fs.symlinkSync(reviewSkillDir, codexSymlinkPath);
    } finally {
      seedCtx.close();
    }

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const window = await electronApp.firstWindow();

      // Overview periodic review card shows overdue asset with honest unknown invocation state
      const reviewSection = window.getByRole("region", { name: "定期回顾清单" });
      await expect(reviewSection).toContainText("code-reviewer");
      await expect(reviewSection).toContainText("调用记录：未知（暂无工具运行记录）");

      // Navigate to Library view and edit Chinese personal metadata
      await window.getByTestId("nav-library").click();
      await window.getByRole("button", { name: /code-reviewer/ }).click();

      await window.getByLabel("中文名称").fill("代码审查专家");
      await window.getByLabel("用途说明").fill("深度审查边界条件与异常处理");
      await window.getByLabel("个人分类").fill("代码质量");
      await window.getByLabel("标签").fill("审查, 核心规范");
      await window.getByLabel("个人维护备注").fill("重点检查边界条件与并发安全");
      await window.getByRole("button", { name: "保存个人知识" }).click();
      await expect(window.getByText("个人知识已保存")).toBeVisible();

      // Search by Chinese note keyword -> hits code-reviewer, filters out doc-writer
      const assetListRegion = window.getByRole("region", { name: "受管技能资产列表" });
      await window.getByLabel("搜索技能资产").fill("并发安全");
      await expect(assetListRegion).toContainText("代码审查专家 (code-reviewer)");
      await expect(assetListRegion).not.toContainText("doc-writer");

      await window.getByLabel("搜索技能资产").fill("");
      await expect(assetListRegion).toContainText("doc-writer");

      // Return to Overview and mark asset reviewed
      await window.getByTestId("nav-overview").click();
      await expect(reviewSection).toContainText("代码审查专家 (code-reviewer)");
      await reviewSection.getByRole("button", { name: "标记已复核" }).click();
      await expect(window.getByText("当前没有超过阈值待复核的资产。")).toBeVisible();

      // Back to Library -> archive asset (default preserves existing host symlink & content)
      await window.getByTestId("nav-library").click();
      await window.getByRole("button", { name: /代码审查专家/ }).click();
      await window.getByRole("button", { name: "归档资产" }).click();
      await expect(window.getByText("已归档资产（完整保留内容与个人知识历史）")).toBeVisible();

      // Removed from default "全部" view, preserved in "已归档" tab AND filesystem symlink untouched
      await expect(assetListRegion).not.toContainText("代码审查专家");
      expect(fs.lstatSync(codexSymlinkPath).isSymbolicLink()).toBe(true);
      expect(fs.existsSync(path.join(libDir, "skills", "code-reviewer", "SKILL.md"))).toBe(true);

      await window.getByRole("tab", { name: "已归档" }).click();
      await expect(assetListRegion).toContainText("代码审查专家 (code-reviewer)");

      // Controlled removal guard: blocked while still enabled in Codex
      await window.getByRole("button", { name: "移除资产..." }).click();
      const removeDialog = window.getByRole("dialog", { name: "移除受管资产确认" });
      await expect(removeDialog).toContainText("当前无法移除（活跃启用或工作流依赖保护阻断）");
      await expect(removeDialog).toContainText(codexSymlinkPath);
      await removeDialog.getByRole("button", { name: "取消" }).click();
      expect(readLibraryAssetsFile(libDir).assets).toHaveLength(2);

      // Switching active library resets stale asset detail drawer cleanly without error alerts
      await selectStudioOption(window, "切换当前活动资产库", { label: "备用第二技能库" });
      await expect(
        window.getByRole("complementary", { name: "资产详情与个人知识抽屉" }),
      ).toHaveCount(0);
    } finally {
      await electronApp.close();
    }
  });
});
