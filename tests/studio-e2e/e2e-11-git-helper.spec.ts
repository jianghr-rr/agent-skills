import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";
import {
  commitSelectedFiles,
  createNativeAsset,
  createStudioEngineContext,
  executeCollect,
  initLibrary,
  pushLibrary,
  saveAssetTextFile,
} from "@skill-studio/engine";
import { selectStudioOption } from "../helpers/studio-e2e-select.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

test.describe("Skill Studio Desktop E2E-11: Optional Controlled Git Sync Helper & Merge Conflict Halt (T069)", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us8-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-11: non-Git seamless compatibility -> inspect Git library file diff -> commit & push checked subset -> verify 0 auto-commit on 3rd-party update & immediate halt on merge conflict", async () => {
    const plainLibDir = path.join(sandbox.workspaceDir, "e2e-plain-lib");
    const bareRemoteDir = path.join(sandbox.workspaceDir, "e2e-remote.git");
    execFileSync("git", ["init", "--bare", "-b", "main", bareRemoteDir], { stdio: "ignore" });

    const gitLibDir = path.join(sandbox.workspaceDir, "e2e-git-lib");
    fs.mkdirSync(gitLibDir, { recursive: true });
    execFileSync("git", ["init", "-b", "main", gitLibDir], { stdio: "ignore" });
    execFileSync("git", ["-C", gitLibDir, "config", "user.email", "e2e@example.com"]);
    execFileSync("git", ["-C", gitLibDir, "config", "user.name", "E2E Author"]);
    execFileSync("git", ["-C", gitLibDir, "remote", "add", "origin", bareRemoteDir]);

    const upstreamDir = sandbox.createTempDir("e2e-git-upstream");
    sandbox.writeSampleSkill(upstreamDir, "upstream-helper", {
      description: "Upstream helper skill v1.",
      body: "# Upstream Helper v1\n",
    });

    let plainLibId = "";
    let gitLibId = "";
    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      plainLibId = initLibrary(seedCtx, {
        dir: plainLibDir,
        name: "普通非 Git 目录库",
        activate: false,
      }).library.libraryId;

      gitLibId = initLibrary(seedCtx, {
        dir: gitLibDir,
        name: "Git 同步个人库",
        activate: true,
      }).library.libraryId;

      await executeCollect(seedCtx, {
        sourceIdOrLocator: upstreamDir,
        skillNames: ["upstream-helper"],
      });

      const nativeSkill = createNativeAsset(seedCtx, {
        skillName: "git-e2e-skill",
        description: "Personal skill managed in Git library.",
        body: "# Git E2E Skill v1\n",
      }).asset;

      // Commit baseline & push to bare remote
      await commitSelectedFiles(seedCtx, {
        files: [
          "skill-studio.library.json",
          "sources.json",
          "library-assets.json",
          "collections.lock.json",
          "skills/git-e2e-skill/SKILL.md",
        ],
        message: "chore: initial git library baseline",
      });
      await pushLibrary(seedCtx, { remote: "origin", branch: "main" });

      // Prepare 2 uncommitted changes: modified SKILL.md (to select) + untracked draft note (to leave unselected)
      saveAssetTextFile(seedCtx, {
        assetId: nativeSkill.assetId,
        relativePath: "SKILL.md",
        content: [
          "---",
          "name: git-e2e-skill",
          'description: "Personal skill managed in Git library v2."',
          "---",
          "",
          "# Git E2E Skill v2-ready-to-commit",
          "",
        ].join("\n"),
      });
      saveAssetTextFile(seedCtx, {
        assetId: nativeSkill.assetId,
        relativePath: "references/wip-unselected.md",
        content: "# Work In Progress (keep uncommitted)\n",
      });
    } finally {
      seedCtx.close();
    }

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const win = await electronApp.firstWindow();

      // 1. Switch temporarily to non-Git library -> verify calm 0-error compatibility in Settings & status bar
      await selectStudioOption(win, "切换当前活动资产库", plainLibId);
      await expect(win.getByTestId("status-bar-git-badge")).toContainText("本地非 Git 目录");
      await win.getByTestId("nav-settings").click();
      await expect(win.getByRole("note", { name: "非 Git 普通目录兼容说明" })).toBeVisible();

      // 2. Switch back to Git library -> verify third-party skill update makes ZERO automatic Git commits!
      await selectStudioOption(win, "切换当前活动资产库", gitLibId);
      const commitsBeforeUpgrade = Number(
        execFileSync("git", ["-C", gitLibDir, "rev-list", "--count", "HEAD"], {
          encoding: "utf8",
        }).trim(),
      );
      expect(commitsBeforeUpgrade).toBe(1);

      sandbox.writeSampleSkill(upstreamDir, "upstream-helper", {
        description: "Upstream helper skill v2.",
        body: "# Upstream Helper v2\n",
      });
      await win.getByTestId("nav-updates").click();
      await win.getByRole("button", { name: "立即检查更新" }).click();
      await win.getByRole("button", { name: "单独升级" }).click();
      await expect(win.getByText(/已安全升级 "upstream-helper"/)).toBeVisible();

      const commitsAfterUpgrade = Number(
        execFileSync("git", ["-C", gitLibDir, "rev-list", "--count", "HEAD"], {
          encoding: "utf8",
        }).trim(),
      );
      expect(commitsAfterUpgrade).toBe(1);

      // 3. Open Settings -> Git Sync Panel -> view file diff & commit ONLY `skills/git-e2e-skill/SKILL.md`
      await win.getByTestId("nav-settings").click();
      const gitPanel = win.getByRole("region", { name: "可选受控 Git 同步助手" });
      await expect(gitPanel).toContainText("skills/git-e2e-skill/SKILL.md");
      await expect(gitPanel).toContainText("skills/git-e2e-skill/references/wip-unselected.md");

      await gitPanel.getByLabel("查看文件差异 skills/git-e2e-skill/SKILL.md").click();
      await expect(gitPanel.getByRole("region", { name: "Git 文件差异预览" })).toContainText(
        "Git E2E Skill v2-ready-to-commit",
      );

      await gitPanel.getByLabel("勾选提交文件 skills/git-e2e-skill/SKILL.md").check();
      await gitPanel.getByLabel("Git 提交说明").fill("feat(skill): commit v2 skill markdown only");
      await gitPanel.getByRole("button", { name: /提交所选文件/ }).click();

      await expect(gitPanel.getByText(/已主动提交所选的 1 个文件/)).toBeVisible();
      // Unselected files (`wip-unselected.md` & `collections.lock.json`) remain in working tree!
      const filesRegion = gitPanel.getByRole("region", { name: "Git 变更文件列表" });
      await expect(filesRegion).toContainText("skills/git-e2e-skill/references/wip-unselected.md");
      await expect(filesRegion).not.toContainText("skills/git-e2e-skill/SKILL.md");

      // Commit remaining files & push to origin
      await gitPanel.getByRole("button", { name: "全选变更" }).click();
      await gitPanel.getByLabel("Git 提交说明").fill("chore: commit remaining lock and notes");
      await gitPanel.getByRole("button", { name: /提交所选文件/ }).click();
      await expect(filesRegion).toContainText("工作区干净");

      await gitPanel.getByRole("button", { name: "推送本地提交 (Git Push)" }).click();
      await expect(gitPanel.getByText("已推送本地提交至远端仓库")).toBeVisible();
      await expect(gitPanel).toContainText("待推送提交（领先）：0");

      // 4. Simulate concurrent conflicting commit from peer device + local commit -> Git Pull halts safely!
      const peerDir = path.join(sandbox.workspaceDir, "e2e-git-peer");
      execFileSync("git", ["clone", bareRemoteDir, peerDir], { stdio: "ignore" });
      execFileSync("git", ["-C", peerDir, "config", "user.email", "peer@example.com"]);
      execFileSync("git", ["-C", peerDir, "config", "user.name", "Peer"]);

      fs.writeFileSync(
        path.join(peerDir, "skills", "git-e2e-skill", "references", "wip-unselected.md"),
        "# Conflicting Edit From Peer Device\n",
        "utf8",
      );
      execFileSync("git", ["-C", peerDir, "add", "."]);
      execFileSync("git", ["-C", peerDir, "commit", "-m", "feat: peer conflicting note"]);
      execFileSync("git", ["-C", peerDir, "push", "origin", "main"], { stdio: "ignore" });

      fs.writeFileSync(
        path.join(gitLibDir, "skills", "git-e2e-skill", "references", "wip-unselected.md"),
        "# Conflicting Edit From Local Desktop\n",
        "utf8",
      );
      await gitPanel.getByRole("button", { name: "刷新 Git 状态" }).click();
      await gitPanel
        .getByLabel("勾选提交文件 skills/git-e2e-skill/references/wip-unselected.md")
        .check();
      await gitPanel.getByLabel("Git 提交说明").fill("feat: local conflicting note");
      await gitPanel.getByRole("button", { name: /提交所选文件/ }).click();

      await gitPanel.getByRole("button", { name: "拉取远端更新 (Git Pull)" }).click();

      const conflictAlert = gitPanel.getByRole("alert", { name: "Git 合并冲突安全停机提示" });
      await expect(conflictAlert).toBeVisible();
      await expect(conflictAlert).toContainText("检测到复杂 Git 合并冲突");
      await expect(conflictAlert).toContainText(
        "skills/git-e2e-skill/references/wip-unselected.md",
      );
      await expect(
        gitPanel.getByRole("button", { name: "推送本地提交 (Git Push)" }),
      ).toBeDisabled();
    } finally {
      await electronApp.close();
    }
  });
});
