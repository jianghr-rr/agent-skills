import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";
import { createNativeAsset, createStudioEngineContext, initLibrary } from "@skill-studio/engine";
import { selectStudioOption } from "../helpers/studio-e2e-select.js";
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
      await expect(nav).toContainText("技能与组合");
      await expect(nav).toContainText("工具与维护");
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

  test("E2E-12c: unified StudioSelect replaces all native selects, aligns 30px topbar, renders template subtitles, supports empty-value round-trip, theme sync, and full keyboard navigation", async () => {
    const longLibName = "超长名称技能库用于验证顶栏单行省略号截断效果不挤压右侧控件测试库";
    const libADir = path.join(sandbox.workspaceDir, "select-lib-a");
    const libBDir = path.join(sandbox.workspaceDir, "select-lib-b");
    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(seedCtx, { dir: libADir, name: longLibName, activate: true });
      createNativeAsset(seedCtx, {
        skillName: "alpha-skill",
        description: "Sample asset for unified select verification.",
        body: "# Alpha Skill\n",
      });
      createNativeAsset(seedCtx, {
        skillName: "sample-flow",
        kind: "composite",
        authoringMode: "visual",
        description: "Sample visual workflow for 960x640 split canvas and theme sync check.",
      });
      initLibrary(seedCtx, { dir: libBDir, name: "次要验证技能库", activate: false });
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

      // 1. Verify zero native <select> across all primary views
      for (const navId of [
        "nav-overview",
        "nav-library",
        "nav-agents",
        "nav-workflows",
        "nav-updates",
        "nav-settings",
      ]) {
        await win.getByTestId(navId).click();
        await expect(win.locator("select")).toHaveCount(0);
      }

      // 2. Topbar 30px exact alignment + zero horizontal overflow with 40+ char library name
      const topbarMetrics = await win.evaluate(() => {
        const contextGroup = document.querySelector(".ag-topbar__context-group");
        const themeSwitcher = document.querySelector('[data-testid="theme-switcher"]');
        const refreshBtn = document.querySelector('button[aria-label="刷新状态"]');
        if (!contextGroup || !themeSwitcher || !refreshBtn) {
          throw new Error("Missing topbar elements");
        }
        return {
          contextHeight: Math.round(contextGroup.getBoundingClientRect().height),
          themeHeight: Math.round(themeSwitcher.getBoundingClientRect().height),
          refreshHeight: Math.round(refreshBtn.getBoundingClientRect().height),
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      expect(topbarMetrics.contextHeight).toBe(30);
      expect(topbarMetrics.themeHeight).toBe(30);
      expect(topbarMetrics.refreshHeight).toBe(30);
      expect(topbarMetrics.scrollWidth).toBeLessThanOrEqual(topbarMetrics.innerWidth);

      // 3. Portal popover bounds stay strictly inside viewport & library switching works
      const topbarTrigger = win.getByRole("combobox", { name: "切换当前活动资产库" });
      await topbarTrigger.click();
      const topbarListbox = win.getByRole("listbox");
      await expect(topbarListbox).toBeVisible();
      const popoverBox = await topbarListbox.boundingBox();
      const viewport = await win.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }));
      expect(popoverBox).not.toBeNull();
      if (popoverBox) {
        expect(popoverBox.x).toBeGreaterThanOrEqual(0);
        expect(popoverBox.y).toBeGreaterThanOrEqual(0);
        expect(popoverBox.x + popoverBox.width).toBeLessThanOrEqual(viewport.width);
        expect(popoverBox.y + popoverBox.height).toBeLessThanOrEqual(viewport.height);
      }
      await topbarListbox.getByRole("option", { name: "次要验证技能库", exact: true }).click();
      await expect(topbarListbox).toBeHidden();
      await expect(topbarTrigger).toContainText("次要验证技能库");

      // Switch back to libA for template & empty-value checks
      await selectStudioOption(win, "切换当前活动资产库", { label: longLibName });

      // 4. Library template subtitles shown when open, omitted in collapsed trigger, plus full keyboard loop
      await win.getByTestId("nav-library").click();
      const templateTrigger = win.getByRole("combobox", { name: "选择新建模板" });
      await templateTrigger.focus();
      await win.keyboard.press("Enter");

      const templateListbox = win.getByRole("listbox");
      await expect(templateListbox).toBeVisible();
      await expect(templateListbox).toContainText("仅含 SKILL.md 流程与规范");
      await expect(templateListbox).toContainText("附带参考资料与模板资产目录");
      await expect(templateListbox).toContainText("附带自包含 Node ESM 脚本骨架");

      // ArrowDown -> Enter selects second template ("scaffold") & keeps trigger concise
      await expect(
        templateListbox.getByRole("option", { name: "模板：纯说明指导型", exact: true }),
      ).toBeFocused();
      await win.keyboard.press("ArrowDown");
      await expect(
        templateListbox.getByRole("option", { name: "模板：项目模板与资料型", exact: true }),
      ).toBeFocused();
      await win.keyboard.press("Enter");
      await expect(templateListbox).toBeHidden();
      await expect(templateTrigger).toHaveText("模板：项目模板与资料型");
      await expect(templateTrigger).not.toContainText("附带参考资料与模板资产目录");
      await expect(templateTrigger).toBeFocused();

      // Reopen via keyboard, move highlight, Escape cancels cleanly and restores focus
      await win.keyboard.press("Enter");
      await expect(templateListbox).toBeVisible();
      await expect(
        templateListbox.getByRole("option", { name: "模板：项目模板与资料型", exact: true }),
      ).toBeFocused();
      await win.keyboard.press("ArrowDown");
      await win.keyboard.press("Escape");
      await expect(templateListbox).toBeHidden();
      await expect(templateTrigger).toHaveText("模板：项目模板与资料型");
      await expect(templateTrigger).toBeFocused();

      // 5. Switch to Light theme -> portaled listbox inherits light elevated surface live, then restore Dark theme
      await win.getByTestId("theme-option-light").click();
      await expect(win.locator("html")).toHaveAttribute("data-theme", "light");
      await templateTrigger.click();
      await expect(templateListbox).toBeVisible();
      const lightPopoverBg = await win
        .locator(".ag-select-content")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(lightPopoverBg).toBe("rgb(255, 255, 255)");
      await win.keyboard.press("Escape");
      await expect(templateListbox).toBeHidden();

      await win.getByTestId("theme-option-dark").click();
      await expect(win.locator("html")).toHaveAttribute("data-theme", "dark");
      await win.evaluate(() => {
        window.localStorage.removeItem("skill-studio.ui.theme-preference");
      });

      // 6. Workflows 960x640 canvas split non-overflow, dark/light theme sync & Impact tab empty-value sentinel round-trip
      await win.getByTestId("nav-workflows").click();
      await expect(win.getByTestId("workflow-canvas")).toBeVisible();
      await expect(win.getByTestId("workflow-inspector")).toBeVisible();

      const wfDarkMetrics = await win.evaluate(() => {
        const flowEl = document.querySelector(".ag-wf-canvas-shell .react-flow");
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          windowScrollY: window.scrollY,
          flowBg: flowEl ? getComputedStyle(flowEl).backgroundColor : "",
        };
      });
      expect(wfDarkMetrics.scrollWidth).toBeLessThanOrEqual(wfDarkMetrics.innerWidth);
      expect(wfDarkMetrics.windowScrollY).toBe(0);
      expect(wfDarkMetrics.flowBg).toBe("rgb(14, 16, 21)");

      await win.getByTestId("theme-option-light").click();
      await expect(win.locator("html")).toHaveAttribute("data-theme", "light");
      const wfLightBg = await win
        .locator(".ag-wf-canvas-shell .react-flow")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(wfLightBg).toBe("rgb(246, 248, 251)");

      await win.getByTestId("theme-option-dark").click();
      await expect(win.locator("html")).toHaveAttribute("data-theme", "dark");
      await win.evaluate(() => {
        window.localStorage.removeItem("skill-studio.ui.theme-preference");
      });

      await win.getByRole("tab", { name: "引用影响" }).click();
      const impactTrigger = win.getByRole("combobox", { name: "选择技能查看引用影响" });
      await expect(impactTrigger).toContainText("（请选择技能查看引用方）");
      await selectStudioOption(win, "选择技能查看引用影响", { labelContains: "alpha-skill" });
      await expect(impactTrigger).toContainText("alpha-skill");
      await selectStudioOption(win, "选择技能查看引用影响", "");
      await expect(impactTrigger).toContainText("（请选择技能查看引用方）");
    } finally {
      await electronApp.close();
    }
  });
});
