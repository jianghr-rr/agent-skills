import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";
import {
  createStudioEngineContext,
  executeCollect,
  initLibrary,
  readLibraryAssetsFile,
} from "@skill-studio/engine";
import { selectStudioOption } from "../helpers/studio-e2e-select.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

function gitCommitCount(repoDir: string): number {
  return Number(
    execFileSync("git", ["-C", repoDir, "rev-list", "--count", "HEAD"], {
      encoding: "utf8",
    }).trim(),
  );
}

test.describe("Skill Studio Desktop E2E-05 (Isolated Sandbox)", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us4-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-05: create/edit native source -> stable host unaffected by unpublished edits -> publish snapshot takes effect -> fork readonly third-party asset into adapted copy", async () => {
    const libDir = path.join(sandbox.workspaceDir, "authoring-e2e-lib");
    fs.mkdirSync(libDir, { recursive: true });
    execFileSync("git", ["init", libDir], { stdio: "ignore" });
    execFileSync("git", ["-C", libDir, "config", "user.email", "e2e@example.com"]);
    execFileSync("git", ["-C", libDir, "config", "user.name", "E2E Author"]);

    const upstreamRepo = sandbox.createTempDir("third-party-upstream");
    sandbox.writeSampleSkill(upstreamRepo, "sec-auditor", {
      body: "# Security Auditor Upstream v1\n",
    });

    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    let externalAssetId = "";
    try {
      initLibrary(seedCtx, { dir: libDir, name: "自研快照验证库", activate: true });
      const collected = await executeCollect(seedCtx, {
        sourceIdOrLocator: upstreamRepo,
        skillNames: ["sec-auditor"],
      });
      externalAssetId = collected.assets[0]?.assetId ?? "";
    } finally {
      seedCtx.close();
    }
    execFileSync("git", ["-C", libDir, "add", "."]);
    execFileSync("git", ["-C", libDir, "commit", "-m", "chore: seed library"], {
      stdio: "ignore",
    });
    expect(gitCommitCount(libDir)).toBe(1);

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const window = await electronApp.firstWindow();

      // 1. Create native asset from Library view
      await window.getByTestId("nav-library").click();
      await window.getByLabel("新资产 Skill 名称").fill("api-designer");
      await window.getByLabel("新资产描述").fill("Design clean REST contracts.");
      await window.getByRole("button", { name: "新建自研资产" }).click();
      await expect(
        window.getByText(/已新建技能：api-designer（skills\/api-designer）/),
      ).toBeVisible();

      const editor = window.getByRole("region", { name: "资产文档编辑器" });
      await expect(
        editor.getByRole("heading", { name: "文档阅读与编辑：api-designer" }),
      ).toBeVisible();
      await expect(editor).toContainText("当前生效正式版：尚未保存");

      const nativeAsset = readLibraryAssetsFile(libDir).assets.find(
        (a) => a.skillName === "api-designer" && a.kind === "native",
      );
      expect(nativeAsset).toBeDefined();
      const nativeAssetId = nativeAsset?.assetId ?? "";

      // 2. Publish stable snapshot v0.1.0
      await editor.getByRole("button", { name: "保存为正式版" }).click();
      const publishDialog = window.getByRole("dialog", { name: "发布稳定快照" });
      await publishDialog.getByLabel("快照版本标签").fill("v0.1.0");
      await publishDialog.getByRole("button", { name: "确认保存正式版" }).click();
      await expect(window.getByText("已保存为正式版 v0.1.0")).toBeVisible();
      await expect(editor).toContainText("当前生效正式版：v0.1.0");

      // 3. Enable in global Codex (stable mode) via Agents view
      await window.getByTestId("nav-agents").click();
      await selectStudioOption(window, "选择目标受管资产", nativeAssetId);
      await window.getByRole("button", { name: "预览并启用..." }).click();
      const planDialog = window.getByRole("dialog", { name: "AI 工具启停变更确认" });
      await planDialog.getByRole("button", { name: "确认开启" }).click();
      await expect(window.getByText(/已完成启用：api-designer/)).toBeVisible();

      const codexSkillMd = path.join(sandbox.hostDirs.codex, "api-designer", "SKILL.md");
      const stableBaseline = fs.readFileSync(codexSkillMd, "utf8");
      expect(stableBaseline).toContain("Design clean REST contracts.");

      // 4. Edit dev source in built-in Markdown editor -> stable host 0% drift, 0 auto Git commits
      await window.getByTestId("nav-library").click();
      await window
        .getByRole("button", { name: /api-designer/ })
        .first()
        .click();
      await expect(
        editor.getByRole("heading", { name: "文档阅读与编辑：api-designer" }),
      ).toBeVisible();

      const devContent = [
        "---",
        "name: api-designer",
        'description: "Design clean REST contracts with pagination."',
        "---",
        "",
        "# API Designer v0.2.0",
        "",
        "Unpublished WIP guidance.",
        "",
      ].join("\n");
      await editor.getByLabel("Markdown 源码编辑器").fill(devContent);
      await expect(editor.getByRole("region", { name: "Markdown 实时预览" })).toContainText(
        "API Designer v0.2.0",
      );
      await editor.getByRole("button", { name: "保存草稿" }).click();
      await expect(window.getByText(/已保存草稿文件：SKILL.md/)).toBeVisible();

      expect(fs.readFileSync(path.join(libDir, "skills", "api-designer", "SKILL.md"), "utf8")).toBe(
        devContent,
      );
      expect(fs.readFileSync(codexSkillMd, "utf8")).toBe(stableBaseline);
      expect(gitCommitCount(libDir)).toBe(1);

      await editor.getByRole("button", { name: "对比草稿与正式版" }).click();
      await expect(editor.getByRole("region", { name: "开发态与稳定快照差异" })).toContainText(
        "有 1 个文件改动",
      );

      // 5. Publish v0.2.0 -> stable host immediately serves new content, still 0 auto Git commits
      await editor.getByRole("button", { name: "保存为正式版" }).click();
      await publishDialog.getByLabel("快照版本标签").fill("v0.2.0");
      await publishDialog.getByRole("button", { name: "确认保存正式版" }).click();
      await expect(window.getByText("已保存为正式版 v0.2.0")).toBeVisible();
      expect(fs.readFileSync(codexSkillMd, "utf8")).toContain("API Designer v0.2.0");
      expect(gitCommitCount(libDir)).toBe(1);

      // 5b. Dirty editor auto-save on publish + project-scope `dev` live mode in AgentsView
      const dirtyPublishContent = devContent.replace(
        "# API Designer v0.2.0",
        "# API Designer v0.2.1 AutoSaved",
      );
      await editor.getByLabel("Markdown 源码编辑器").fill(dirtyPublishContent);
      await editor.getByRole("button", { name: "保存为正式版" }).click();
      await expect(publishDialog).toContainText("检测到当前文件（SKILL.md）有未保存的草稿改动");
      await publishDialog.getByLabel("快照版本标签").fill("v0.2.1");
      await publishDialog.getByRole("button", { name: "确认保存正式版" }).click();
      await expect(window.getByText("已保存为正式版 v0.2.1")).toBeVisible();
      expect(fs.readFileSync(codexSkillMd, "utf8")).toContain("API Designer v0.2.1 AutoSaved");

      const devProjectDir = sandbox.createProjectDir("live-dev-project");
      await window.getByTestId("nav-agents").click();
      await window.getByLabel("登记项目目录路径").fill(devProjectDir);
      await window.getByRole("button", { name: "登记项目" }).click();
      await expect(window.getByText(/已登记项目/)).toBeVisible();
      await selectStudioOption(window, "选择目标受管资产", nativeAssetId);
      await selectStudioOption(window, "选择安装作用域", "project");
      await selectStudioOption(window, "选择启用模式", "dev");
      await window.getByRole("button", { name: "预览并启用..." }).click();
      await planDialog.getByRole("button", { name: "确认开启" }).click();
      await expect(window.getByText(/已完成启用：api-designer/)).toBeVisible();
      expect(fs.realpathSync(path.join(devProjectDir, ".agents", "skills", "api-designer"))).toBe(
        fs.realpathSync(path.join(libDir, "skills", "api-designer")),
      );

      await window.getByTestId("nav-library").click();

      // 6. Third-party readonly asset -> readonly banner, then fork into adapted copy
      await window
        .getByRole("button", { name: /sec-auditor/ })
        .first()
        .click();
      await expect(
        editor.getByRole("heading", { name: "文档阅读与编辑：sec-auditor" }),
      ).toBeVisible();
      await expect(editor.getByRole("note", { name: "只读原版提示" })).toBeVisible();
      await expect(editor.getByLabel("Markdown 源码编辑器")).toHaveAttribute("readonly", "");
      await expect(editor.getByRole("button", { name: "保存草稿" })).toHaveCount(0);

      await editor.getByRole("button", { name: "创建我的修改版" }).click();
      await expect(window.getByText(/已创建我的修改版：skills\/sec-auditor/)).toBeVisible();

      const assetsAfterFork = readLibraryAssetsFile(libDir).assets;
      const adapted = assetsAfterFork.find(
        (a) => a.skillName === "sec-auditor" && a.kind === "adapted",
      );
      expect(adapted).toBeDefined();
      expect(adapted?.assetId).not.toBe(externalAssetId);
      expect(
        fs.readFileSync(path.join(libDir, "skills", "sec-auditor", "SKILL.md"), "utf8"),
      ).toContain("Security Auditor Upstream v1");
      expect(assetsAfterFork.find((a) => a.assetId === externalAssetId)?.kind).toBe("external");
    } finally {
      await electronApp.close();
    }
  });
});
