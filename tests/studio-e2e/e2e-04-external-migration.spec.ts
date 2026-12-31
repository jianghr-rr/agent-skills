import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";
import {
  createStudioEngineContext,
  initLibrary,
  readLibraryAssetsFile,
} from "@skill-studio/engine";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

test.describe("Skill Studio Desktop E2E-04 (Isolated Sandbox)", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us5-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-04: discover external installs with provenance confidence -> import independent copy keeping original -> review migration plan and explicitly adopt locally modified asset as adapted", async () => {
    const libDir = path.join(sandbox.workspaceDir, "migration-lib");
    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(seedCtx, { dir: libDir, name: "存量迁移验证库", activate: true });
    } finally {
      seedCtx.close();
    }

    // Verified: symlink into git clone with origin remote, plus uncommitted local tweak
    const upstream = sandbox.createTempDir("e2e-upstream");
    execFileSync("git", ["init", "-b", "main", upstream], { stdio: "ignore" });
    execFileSync("git", ["-C", upstream, "config", "user.email", "u@example.com"]);
    execFileSync("git", ["-C", upstream, "config", "user.name", "U"]);
    sandbox.writeSampleSkill(path.join(upstream, "skills"), "code-review", {
      body: "# Code Review v1\n",
    });
    execFileSync("git", ["-C", upstream, "add", "."]);
    execFileSync("git", ["-C", upstream, "commit", "-m", "init"], { stdio: "ignore" });
    const clone = path.join(sandbox.workspaceDir, "e2e-clone");
    execFileSync("git", ["clone", "-q", upstream, clone], { stdio: "ignore" });
    const cloneSkillDir = path.join(clone, "skills", "code-review");
    fs.appendFileSync(path.join(cloneSkillDir, "SKILL.md"), "\nMy local review rule.\n");
    const verifiedLink = path.join(sandbox.hostDirs.codex, "code-review");
    fs.symlinkSync(cloneSkillDir, verifiedLink);

    // Unverified name-only real directory, and protected speckit-* directory
    const nameOnlyDir = sandbox.writeSampleSkill(sandbox.hostDirs.claude, "brainstorming");
    const speckitDir = sandbox.writeSampleSkill(sandbox.hostDirs.agents, "speckit-plan");

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const window = await electronApp.firstWindow();
      await window.getByTestId("nav-library").click();
      await window.getByRole("tab", { name: "外部安装" }).click();

      const panel = window.getByRole("region", { name: "未接管外部安装列表" });
      const nameOnlyCard = panel.getByRole("article", { name: "外部安装 brainstorming" });
      const verifiedCard = panel.getByRole("article", { name: "外部安装 code-review" });
      const speckitCard = panel.getByRole("article", { name: "外部安装 speckit-plan" });

      await expect(nameOnlyCard).toContainText("来源未核实（仅名称匹配）");
      await expect(nameOnlyCard).toContainText("来源未核实，仅支持复制副本");
      await expect(verifiedCard).toContainText("来源已核实");
      await expect(verifiedCard).toContainText("检测到本地修改");
      await expect(speckitCard).toContainText("开发工具自带技能，不直接接管");
      await expect(speckitCard.getByRole("button", { name: "预览并接入管理..." })).toHaveCount(0);
      await expect(speckitCard.getByRole("button", { name: "复制副本到技能库" })).toHaveCount(0);

      // Authorized read-only upstream check
      await verifiedCard.getByRole("button", { name: "检查上游更新" }).click();
      await expect(verifiedCard).toContainText("检查更新结果：");
      expect(fs.readlinkSync(verifiedLink)).toBe(cloneSkillDir);

      // Import independent copy: original stays untouched
      await nameOnlyCard.getByRole("button", { name: "复制副本到技能库" }).click();
      await expect(
        window.getByText(/已复制副本到我的技能库：brainstorming（我的修改版）/).first(),
      ).toBeVisible();
      expect(fs.lstatSync(nameOnlyDir).isDirectory()).toBe(true);
      expect(fs.lstatSync(nameOnlyDir).isSymbolicLink()).toBe(false);
      expect(
        readLibraryAssetsFile(libDir).assets.some(
          (a) => a.skillName === "brainstorming" && a.kind === "adapted",
        ),
      ).toBe(true);

      // Review migration plan and explicitly adopt locally modified asset
      await verifiedCard.getByRole("button", { name: "预览并接入管理..." }).click();
      const dialog = window.getByRole("dialog", { name: "外部安装接管迁移计划" });
      await expect(dialog).toContainText("检测到本地修改，将保存为“我的修改版”");
      await expect(dialog).toContainText("adopt-rollback");
      await dialog.getByRole("button", { name: "确认交由技能库管理" }).click();
      await expect(window.getByText(/已交由技能库管理：code-review（我的修改版）/)).toBeVisible();

      expect(fs.lstatSync(verifiedLink).isSymbolicLink()).toBe(true);
      expect(fs.readlinkSync(verifiedLink)).not.toBe(cloneSkillDir);
      expect(fs.readFileSync(path.join(verifiedLink, "SKILL.md"), "utf8")).toContain(
        "My local review rule.",
      );
      expect(
        fs.readFileSync(path.join(libDir, "skills", "code-review", "SKILL.md"), "utf8"),
      ).toContain("My local review rule.");
      expect(fs.readFileSync(path.join(cloneSkillDir, "SKILL.md"), "utf8")).toContain(
        "My local review rule.",
      );
      expect(fs.lstatSync(speckitDir).isDirectory()).toBe(true);
    } finally {
      await electronApp.close();
    }
  });
});
