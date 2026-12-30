import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";
import { createNativeAsset, createStudioEngineContext, initLibrary } from "@skill-studio/engine";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

test.describe("Skill Studio Desktop E2E-12: Antigravity Theme System & Fixed Split-Pane Workspace", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-ui-theme-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-12a: first launch defaults to dark theme, switches dark/light/system live, persists across relaunch, and falls back safely on invalid storage", async () => {
    const firstLaunch = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const win = await firstLaunch.firstWindow();
      const shell = win.getByTestId("skill-studio-shell");
      await expect(shell).toBeVisible();

      // 1. Default first-launch state MUST be dark mode
      await expect(win.locator("html")).toHaveAttribute("data-theme", "dark");
      await expect(win.locator("html")).toHaveAttribute("data-theme-preference", "dark");
      const darkBg = await shell.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(darkBg).toBe("rgb(14, 16, 21)");

      // 2. Grouped pure-Chinese navigation without legacy English bracket clutter
      const nav = win.getByRole("navigation", { name: "主导航" });
      await expect(nav).toContainText("工作台");
      await expect(nav).toContainText("资产与编排");
      await expect(nav).toContainText("宿主与系统");
      await expect(win.getByTestId("nav-overview")).toHaveText("概览");
      await expect(win.getByTestId("nav-library")).toHaveText("技能库");

      // 3. Switch to Light theme -> live surface update & localStorage persistence
      const switcher = win.getByTestId("theme-switcher");
      await switcher.getByTestId("theme-option-light").click();
      await expect(win.locator("html")).toHaveAttribute("data-theme", "light");
      await expect(win.locator("html")).toHaveAttribute("data-theme-preference", "light");

      const lightBg = await shell.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(lightBg).toBe("rgb(246, 248, 251)");

      const storedPref = await win.evaluate(() =>
        window.localStorage.getItem("skill-studio.ui.theme-preference"),
      );
      expect(storedPref).toBe("light");
    } finally {
      await firstLaunch.close();
    }

    // 4. Relaunch against the same isolated sandbox appDataDir -> restores "light" automatically
    const secondLaunch = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const win2 = await secondLaunch.firstWindow();
      await expect(win2.getByTestId("skill-studio-shell")).toBeVisible();
      await expect(win2.locator("html")).toHaveAttribute("data-theme", "light");
      await expect(win2.locator("html")).toHaveAttribute("data-theme-preference", "light");

      // Switch to System mode -> data-theme-preference updates to "system"
      await win2.getByTestId("theme-option-system").click();
      await expect(win2.locator("html")).toHaveAttribute("data-theme-preference", "system");

      // 5. Inject corrupted preference value and reload -> safely falls back to "dark"
      await win2.evaluate(() => {
        window.localStorage.setItem("skill-studio.ui.theme-preference", "invalid-corrupted-mode");
      });
      await win2.reload();
      await expect(win2.getByTestId("skill-studio-shell")).toBeVisible();
      await expect(win2.locator("html")).toHaveAttribute("data-theme", "dark");
      await expect(win2.locator("html")).toHaveAttribute("data-theme-preference", "dark");
    } finally {
      await secondLaunch.close();
    }
  });

  test("E2E-12b: 960x640 fixed-viewport shell non-overflow & Library master-detail independent scroll with co-displayed knowledge and editor", async () => {
    const libDir = path.join(sandbox.workspaceDir, "split-pane-lib");
    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(seedCtx, { dir: libDir, name: "分栏工作台验证库", activate: true });
      const longMarkdownLines = Array.from(
        { length: 80 },
        (_, idx) => `- Guideline item ${idx + 1}: keep studio panes independently scrollable.`,
      ).join("\n");

      createNativeAsset(seedCtx, {
        skillName: "alpha-architect",
        description: "Primary skill with long markdown body for split scroll testing.",
        body: `# Alpha Architect\n\n${longMarkdownLines}\n`,
      });

      for (let i = 1; i <= 16; i++) {
        const padded = String(i).padStart(2, "0");
        createNativeAsset(seedCtx, {
          skillName: `batch-skill-${padded}`,
          description: `Sample managed skill #${padded} for master list overflow.`,
        });
      }
    } finally {
      seedCtx.close();
    }

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const win = await electronApp.firstWindow();
      await electronApp.evaluate(({ BrowserWindow }) => {
        const mainWin = BrowserWindow.getAllWindows()[0];
        mainWin?.setSize(960, 640);
      });

      await win.getByTestId("nav-library").click();

      // Empty inspector guidance before selection
      const inspector = win.getByTestId("library-inspector-pane");
      await expect(inspector).toContainText("从左侧列表选择一项技能资产");

      // Verify zero horizontal window overflow at 960x640 minimum supported size
      const overflowCheck = await win.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        windowScrollY: window.scrollY,
      }));
      expect(overflowCheck.scrollWidth).toBeLessThanOrEqual(overflowCheck.innerWidth);
      expect(overflowCheck.windowScrollY).toBe(0);

      // Select alpha-architect -> personal knowledge drawer AND document editor co-display immediately
      await win.getByRole("button", { name: /alpha-architect/ }).click();
      await expect(
        win.getByRole("complementary", { name: "资产详情与个人知识抽屉" }),
      ).toBeVisible();
      await expect(win.getByRole("region", { name: "资产文档编辑器" })).toBeVisible();

      const beforeNavTop = await win
        .getByRole("navigation", { name: "主导航" })
        .evaluate((el) => el.getBoundingClientRect().top);

      // Scroll right inspector pane to bottom -> left master list scrollTop & sidebar top stay invariant
      const scrollMetrics = await win.evaluate(() => {
        const masterEl = document.querySelector('[data-testid="library-master-list"]');
        const inspectorEl = document.querySelector('[data-testid="library-inspector-pane"]');
        if (!(masterEl instanceof HTMLElement) || !(inspectorEl instanceof HTMLElement)) {
          throw new Error("Missing split-pane scroll containers");
        }
        masterEl.scrollTop = 0;
        inspectorEl.scrollTop = inspectorEl.scrollHeight;
        return {
          masterScrollHeight: masterEl.scrollHeight,
          masterClientHeight: masterEl.clientHeight,
          masterScrollTopAfterRightScroll: masterEl.scrollTop,
          inspectorScrollTop: inspectorEl.scrollTop,
          windowScrollY: window.scrollY,
        };
      });

      expect(scrollMetrics.masterScrollHeight).toBeGreaterThan(scrollMetrics.masterClientHeight);
      expect(scrollMetrics.inspectorScrollTop).toBeGreaterThan(0);
      expect(scrollMetrics.masterScrollTopAfterRightScroll).toBe(0);
      expect(scrollMetrics.windowScrollY).toBe(0);

      const afterNavTop = await win
        .getByRole("navigation", { name: "主导航" })
        .evaluate((el) => el.getBoundingClientRect().top);
      expect(afterNavTop).toBe(beforeNavTop);
    } finally {
      await electronApp.close();
    }
  });
});
