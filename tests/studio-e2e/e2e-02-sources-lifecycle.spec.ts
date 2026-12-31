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

test.describe("Skill Studio Desktop E2E-02 (Isolated Sandbox)", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us2-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-02: add source -> follow & selective collect -> preview shared-dir linkage & enable -> same-name managed atomic switch -> disable keeping collection", async () => {
    const otherLibDir = path.join(sandbox.workspaceDir, "other-registered-lib");
    const mainLibDir = path.join(sandbox.workspaceDir, "main-us2-lib");

    // Seed a secondary registered library with an active link in Claude to verify "其他已登记库受管" badge
    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(seedCtx, { dir: otherLibDir, name: "备用团队库", activate: false });
      const otherSkillDir = sandbox.writeSampleSkill(path.join(otherLibDir, "skills"), "team-only");
      writeLibraryAssetsFile(otherLibDir, {
        schemaVersion: "1.0",
        defaultUpdatePolicy: "standard",
        assets: [
          {
            assetId: createAssetId(),
            skillName: "team-only",
            kind: "native",
            authoringMode: "handwritten",
            sourceRef: "skills/team-only",
            activeStableSnapshotId: null,
            updatePolicy: "inherit",
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z",
          },
        ],
      });
      fs.symlinkSync(otherSkillDir, path.join(sandbox.hostDirs.claude, "team-only"));

      initLibrary(seedCtx, { dir: mainLibDir, name: "主力资产库", activate: true });
    } finally {
      seedCtx.close();
    }

    // Prepare multi-skill Source A and same-name Source B in sandbox
    const sourceADir = sandbox.createTempDir("e2e-source-a");
    sandbox.writeSampleSkill(path.join(sourceADir, "skills"), "code-helper", {
      body: "# Code Helper from Source A (v1)\n",
    });
    sandbox.writeSampleSkill(path.join(sourceADir, "skills"), "unselected-skill", {
      body: "# Unselected Skill\n",
    });

    const sourceBDir = sandbox.createTempDir("e2e-source-b");
    sandbox.writeSampleSkill(sourceBDir, "code-helper", {
      body: "# Code Helper from Source B (v2)\n",
    });

    const demoProjectDir = sandbox.createProjectDir("demo-web-project");

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const window = await electronApp.firstWindow();

      // 1. Navigate to Sources view -> register Source A with follow enabled
      await window.getByTestId("nav-sources").click();
      await window.getByLabel("来源地址").fill(sourceADir);
      await window.getByRole("button", { name: "添加并扫描" }).click();

      await expect(window.getByRole("heading", { name: "我的来源（1）" })).toBeVisible();
      // Select ONLY code-helper (leave unselected-skill unchecked) and collect
      await window.getByLabel("选择收藏 code-helper").check();
      await window
        .getByRole("region", { name: "按需勾选收藏面板" })
        .getByRole("button", { name: "加入技能库" })
        .click();
      await expect(window.getByText(/已加入 1 项 Skill \[code-helper\]/)).toBeVisible();

      // Verify unselected-skill NOT in library and all global host dirs have 0 new files (only pre-seeded team-only in claude)
      expect(readLibraryAssetsFile(mainLibDir).assets).toHaveLength(1);
      expect(fs.readdirSync(sandbox.hostDirs.codex)).toHaveLength(0);
      expect(fs.readdirSync(sandbox.hostDirs.antigravity)).toHaveLength(0);
      expect(fs.readdirSync(sandbox.hostDirs.agents)).toHaveLength(0);

      // 2. Upstream Source A adds a new skill -> Refresh discoveries -> shows in discoveries without auto-collecting -> unfollow clears discoveries
      sandbox.writeSampleSkill(path.join(sourceADir, "skills"), "fresh-upstream-skill");
      await window.getByRole("button", { name: "刷新新技能" }).click();
      const discoverySection = window.getByRole("region", { name: "关注来源新发现列表" });
      await expect(discoverySection).toContainText("fresh-upstream-skill");
      expect(readLibraryAssetsFile(mainLibDir).assets).toHaveLength(1);

      await window.getByRole("button", { name: "暂停提醒" }).click();
      await expect(discoverySection).not.toContainText("fresh-upstream-skill");

      // 3. Register Source B with same-name `code-helper` -> collect -> both coexist with distinct assetIds
      await window.getByLabel("来源地址").fill(sourceBDir);
      await window.getByRole("button", { name: "添加并扫描" }).click();
      await window.getByLabel("选择收藏 code-helper").check();
      await window.getByRole("button", { name: "加入并去开启" }).click();

      // Wait until navigation to Agents view completes and both assets exist on disk
      await expect(window.getByTestId("view-agents")).toBeVisible();
      const assetsAfterBoth = readLibraryAssetsFile(mainLibDir).assets;
      expect(assetsAfterBoth).toHaveLength(2);
      const realSourceA = fs.realpathSync(sourceADir);
      const realSourceB = fs.realpathSync(sourceBDir);
      const assetA = assetsAfterBoth.find((a) => a.upstreamOrigin?.repoUrl === realSourceA);
      const assetB = assetsAfterBoth.find((a) => a.upstreamOrigin?.repoUrl === realSourceB);
      expect(assetA).toBeDefined();
      expect(assetB).toBeDefined();
      if (!assetA || !assetB) throw new Error("expected both same-name assets");
      expect(assetA.assetId).not.toBe(assetB.assetId);

      // 4. Now in AgentsView: verify "其他已登记库受管" & honest "工具识别：未知" on pre-seeded installation
      const matrixTable = window.getByRole("table", { name: "AI 工具与项目启用状态矩阵" });
      await expect(matrixTable).toContainText("team-only");
      await expect(matrixTable).toContainText("其他技能库管理中");
      await expect(matrixTable).toContainText("工具识别：未知");

      // 5. Register demoProject -> enable assetA to project scope on BOTH codex + antigravity (shared .agents/skills)
      await window.getByLabel("登记项目目录路径").fill(demoProjectDir);
      await window.getByLabel("项目显示名称").fill("Demo Web Project");
      await window.getByRole("button", { name: "登记项目" }).click();
      await expect(window.getByText(/已登记项目：Demo Web Project/)).toBeVisible();

      await selectStudioOption(window, "选择目标受管资产", assetA.assetId);
      await selectStudioOption(window, "选择安装作用域", "project");
      await window.getByLabel("勾选目标 AI 工具 antigravity").check();
      await window.getByRole("button", { name: "预览并启用..." }).click();

      const planDialog = window.getByRole("dialog", { name: "AI 工具启停变更确认" });
      await expect(planDialog).toContainText("共用技能文件夹提醒");
      await expect(planDialog).toContainText("OpenAI Codex、Google Antigravity、Shared Agents");
      await expect(planDialog).toContainText("只需改动 1 处即可同时生效");
      await planDialog.getByRole("button", { name: "确认开启" }).click();

      const projectSharedSymlink = path.join(demoProjectDir, ".agents", "skills", "code-helper");
      await expect(window.getByText(/已完成启用：code-helper/)).toBeVisible();
      expect(fs.lstatSync(projectSharedSymlink).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(path.join(projectSharedSymlink, "SKILL.md"), "utf8")).toContain(
        "Code Helper from Source A (v1)",
      );

      // 6. Select same-name assetB -> preview enable on same project -> verify switch impact comparison & 1-step atomic switch
      await selectStudioOption(window, "选择目标受管资产", assetB.assetId);
      await window.getByRole("button", { name: "预览并启用..." }).click();

      await expect(planDialog).toContainText("同名技能版本替换确认");
      // Technical IDs are collapsed by default and visible upon expanding "查看技术详情"
      await expect(planDialog).not.toContainText(assetA.assetId);
      await planDialog.getByRole("button", { name: "查看技术详情" }).click();
      await expect(planDialog).toContainText(assetA.assetId);
      await expect(planDialog).toContainText(assetB.assetId);
      await planDialog.getByRole("button", { name: "确认替换并开启" }).click();

      await expect(window.getByText(/已完成同名技能版本切换/)).toBeVisible();
      expect(fs.readFileSync(path.join(projectSharedSymlink, "SKILL.md"), "utf8")).toContain(
        "Code Helper from Source B (v2)",
      );

      // 7. Disable assetB on project -> removes symlink while keeping both collected assets in Library
      await window.getByRole("button", { name: "预览并停用..." }).click();
      await planDialog.getByRole("button", { name: "确认关闭" }).click();

      await expect(window.getByText(/已完成停用：code-helper/)).toBeVisible();
      expect(fs.existsSync(projectSharedSymlink)).toBe(false);
      expect(readLibraryAssetsFile(mainLibDir).assets).toHaveLength(2);
    } finally {
      await electronApp.close();
    }
  });
});
