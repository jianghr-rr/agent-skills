import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";
import {
  createNativeAsset,
  createStudioEngineContext,
  executeCollect,
  initLibrary,
} from "@skill-studio/engine";
import { selectStudioOption } from "../helpers/studio-e2e-select.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

test.describe("Skill Studio Desktop E2E-06: Three-Pane Workflow Canvas, One-Click Binding, Handwritten Topology & Conflict Guard", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us7-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-06: modal create & Chinese canvas defaults -> mid-edge insert & reorder -> auto-bind single pick & explicit ambiguous candidate binding -> handwritten topology -> 3rd-layer block & whole-set enablement -> impact tab & external edit conflict guard", async () => {
    const libDir = path.join(sandbox.workspaceDir, "e2e-workflows-lib");
    const upstreamA = sandbox.createTempDir("e2e-wf-upstream-a");
    const upstreamB = sandbox.createTempDir("e2e-wf-upstream-b");

    sandbox.writeSampleSkill(upstreamA, "code-reviewer", {
      description: "Primary code review checklist skill v1.",
      body: "# Code Reviewer A v1\n",
    });
    sandbox.writeSampleSkill(upstreamB, "code-reviewer", {
      description: "Alternative code review checklist skill v1.",
      body: "# Code Reviewer B v1\n",
    });

    let reviewerAId = "";
    const seedCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(seedCtx, { dir: libDir, name: "工作流端到端资产库", activate: true });
      const colA = await executeCollect(seedCtx, {
        sourceIdOrLocator: upstreamA,
        skillNames: ["code-reviewer"],
      });
      await executeCollect(seedCtx, {
        sourceIdOrLocator: upstreamB,
        skillNames: ["code-reviewer"],
      });
      reviewerAId = colA.assets[0]?.assetId ?? "";
      createNativeAsset(seedCtx, {
        skillName: "doc-helper",
        kind: "native",
        description: "Shared documentation helper skill.",
      });
    } finally {
      seedCtx.close();
    }
    expect(reviewerAId).toMatch(/^ast_/);

    const electronApp = await electron.launch({
      args: [DESKTOP_MAIN_ENTRY],
      env: sandbox.toElectronLaunchEnv(),
    });

    try {
      const win = await electronApp.firstWindow();
      await win.getByTestId("nav-workflows").click();

      // Empty state without permanent creation form clutter
      await expect(win.getByText("还没有组合工作流")).toBeVisible();
      await expect(win.getByLabel("新工作流名称")).toHaveCount(0);

      // 1. Create Layer-1 visual composite workflow `review-doc-flow` via modal
      await win.getByRole("button", { name: "+ 新建工作流" }).click();
      const createDialog = win.getByRole("dialog", { name: "新建组合工作流" });
      await expect(createDialog).toBeVisible();
      await createDialog.getByLabel("新工作流名称").fill("review-doc-flow");
      await selectStudioOption(win, "工作流创作模式", "visual");
      await createDialog
        .getByLabel("新工作流描述")
        .fill("First-layer visual workflow orchestrating code review and documentation sync.");
      await createDialog.getByRole("button", { name: "创建工作流" }).click();
      await expect(createDialog).toBeHidden();
      await expect(win.getByText(/已创建组合工作流 "review-doc-flow"/)).toBeVisible();

      // Verify canvas renders Trigger Node + Chinese initial Stage Node with zero inline form inputs
      const canvas = win.getByTestId("workflow-canvas");
      await expect(canvas).toBeVisible();
      const initialStageNode = win.getByTestId("workflow-node-stage-stage-1");
      await expect(initialStageNode).toContainText("#1");
      await expect(initialStageNode).toContainText("初始步骤");
      await expect(initialStageNode).toContainText("⏸ 人工确认");
      await expect(initialStageNode.locator("input, textarea, select")).toHaveCount(0);

      // Verify zero legacy jargon in visible workspace copy
      const viewText = await win.getByTestId("view-workflows").innerText();
      for (const forbidden of [
        "宿主",
        "纳管",
        "workflow.spec.json",
        "Frontmatter description",
        "Human Confirmation Gate",
        "DAG 校验",
        "Initial Stage",
      ]) {
        expect(viewText).not.toContain(forbidden);
      }

      // Select Stage #1 -> edit title & quick-pick `doc-helper` directly from library
      await initialStageNode.click();
      const inspector = win.getByTestId("workflow-inspector");
      await inspector.getByLabel("步骤标题").fill("Sync Technical Docs");
      await selectStudioOption(win, "调用的子技能", {
        labelContains: "从技能库选用：doc-helper",
      });
      await expect(initialStageNode).toContainText("doc-helper");

      // Select Trigger Node -> add manual name-only `code-reviewer` (2 same-name candidates!) via advanced fold
      await win.getByTestId("workflow-node-trigger").click();
      await expect(inspector.getByRole("region", { name: "子技能 doc-helper" })).toBeVisible();
      await inspector.getByRole("button", { name: "高级：手动添加未入库技能" }).click();
      await inspector.getByLabel("未入库技能名称").fill("code-reviewer");
      await inspector.getByRole("button", { name: "添加到依赖清单" }).click();

      // Insert a new stage via "+ 添加步骤", configure it, and move it up to #1
      await canvas.getByRole("button", { name: "+ 添加步骤" }).click();
      const secondStageNode = win.getByTestId("workflow-node-stage-stage-2");
      await expect(secondStageNode).toContainText("步骤 2");
      await inspector.getByLabel("步骤标题").fill("Audit Code Changes");
      await selectStudioOption(win, "调用的子技能", { labelContains: "code-reviewer" });
      await inspector.getByRole("button", { name: "阶段输入、交接输出与停止条件" }).click();
      await inspector.getByLabel("停止条件").fill("Stop immediately if blocking defects exist.");

      // Move `Audit Code Changes` up to #1 position
      await inspector.getByRole("button", { name: "上移步骤" }).click();
      await expect(secondStageNode).toContainText("#1");
      await expect(initialStageNode).toContainText("#2");

      // Also verify all connecting SVG edges AND mid-edge `+` insertion buttons render visibly between every stage
      await expect(canvas.locator(".react-flow__edge-path")).toHaveCount(2);
      const firstEdgeBox = await canvas.locator(".react-flow__edge-path").first().boundingBox();
      const secondEdgeBox = await canvas.locator(".react-flow__edge-path").nth(1).boundingBox();
      expect(firstEdgeBox?.height ?? 0).toBeGreaterThan(35);
      expect(secondEdgeBox?.height ?? 0).toBeGreaterThan(35);

      await canvas.getByRole("button", { name: "在第 1 步前插入步骤" }).click();
      const insertedMidStage = win.getByTestId("workflow-node-stage-stage-3");
      await expect(insertedMidStage).toContainText("#1");
      await expect(insertedMidStage).toContainText("步骤 1");
      await expect(canvas.locator(".react-flow__edge-path")).toHaveCount(3);
      await inspector.getByRole("button", { name: "删除步骤" }).click();
      await expect(insertedMidStage).toHaveCount(0);
      await expect(canvas.locator(".react-flow__edge-path")).toHaveCount(2);
      await expect(secondStageNode).toContainText("#1");
      await expect(initialStageNode).toContainText("#2");

      // Save workflow -> `doc-helper` auto-binds cleanly, while ambiguous `code-reviewer` requires explicit version pick!
      await win.getByRole("button", { name: "保存并编译工作流" }).click();
      await expect(
        win.getByText(/已保存分步编排并编译标准 SKILL.md：review-doc-flow/),
      ).toBeVisible();
      await expect(win.getByRole("region", { name: "工作流工具栏" })).toContainText("有待处理依赖");

      await win.getByTestId("workflow-node-trigger").click();
      await expect(inspector.getByRole("region", { name: "子技能 doc-helper" })).toContainText(
        "已选定版本",
      );
      const reviewerSlotCard = inspector.getByRole("region", { name: "子技能 code-reviewer" });
      await expect(reviewerSlotCard).toContainText("多个同名技能，请手动选择版本");

      // Verify compiled SKILL.md in "SKILL.md 预览" tab reflects reordered Stage 1 -> Stage 2
      await win.getByRole("tab", { name: "SKILL.md 预览" }).click();
      const previewRegion = win.getByRole("region", { name: "标准 SKILL.md 预览" });
      await expect(previewRegion).toContainText("### Stage 1: Audit Code Changes");
      await expect(previewRegion).toContainText("### Stage 2: Sync Technical Docs");
      await previewRegion.getByRole("button", { name: "复制内容" }).click();

      // Switch back to "画布编排" tab and explicitly bind `code-reviewer` to `reviewerAId`
      await win.getByRole("tab", { name: "画布编排" }).click();
      await selectStudioOption(win, "选择 code-reviewer 的版本", reviewerAId);
      await reviewerSlotCard.getByRole("button", { name: "确认使用此版本" }).click();
      await expect(win.getByRole("region", { name: "工作流工具栏" })).toContainText("依赖就绪");

      await inspector.getByRole("button", { name: "查看技术详情" }).click();
      await expect(inspector).toContainText("1 / 2 层");

      // 2. Create Layer-2 visual workflow `release-master-flow` via one-click library picks & single-click save+bind
      await win.getByRole("button", { name: "+ 新建工作流" }).click();
      await win.getByLabel("新工作流名称").fill("release-master-flow");
      await win
        .getByLabel("新工作流描述")
        .fill("Second-layer release workflow reusing review-doc-flow and shared doc-helper.");
      await win.getByRole("button", { name: "创建工作流" }).click();

      await selectStudioOption(win, "从技能库选择子技能", { labelContains: "doc-helper" });
      await win.getByTestId("workflow-node-stage-stage-1").click();
      await selectStudioOption(win, "调用的子技能", {
        labelContains: "从技能库选用：review-doc-flow",
      });
      await win.getByRole("button", { name: "保存并编译工作流" }).click();
      await expect(win.getByRole("region", { name: "工作流工具栏" })).toContainText("依赖就绪");
      await win.getByTestId("workflow-node-trigger").click();
      await inspector.getByRole("button", { name: "查看技术详情" }).click();
      await expect(inspector).toContainText("2 / 2 层");

      // 3. Attempt Layer-3 workflow `over-limit-flow` -> deterministically blocked!
      await win.getByRole("button", { name: "+ 新建工作流" }).click();
      await win.getByLabel("新工作流名称").fill("over-limit-flow");
      await win
        .getByLabel("新工作流描述")
        .fill("Third-layer composite workflow that must be blocked by the 2-layer ceiling.");
      await win.getByRole("button", { name: "创建工作流" }).click();

      await selectStudioOption(win, "从技能库选择子技能", {
        labelContains: "release-master-flow",
      });
      await win.getByRole("button", { name: "保存并编译工作流" }).click();
      await expect(win.getByRole("alert")).toContainText("超过最大允许的 2 层上限");

      // 4. Create Handwritten workflow `manual-ops-flow` -> read-only topology, zero SKILL.md overwrite & jump to Library
      await win.getByRole("button", { name: "+ 新建工作流" }).click();
      await win.getByLabel("新工作流名称").fill("manual-ops-flow");
      await selectStudioOption(win, "工作流创作模式", "handwritten");
      await win
        .getByLabel("新工作流描述")
        .fill("Handwritten workflow preserving custom markdown untouched.");
      await win.getByRole("button", { name: "创建工作流" }).click();

      const manualSkillMdPath = path.join(libDir, "skills", "manual-ops-flow", "SKILL.md");
      const customHandwrittenMd = `${fs.readFileSync(manualSkillMdPath, "utf8")}\n## Custom Handwritten Body\n`;
      fs.writeFileSync(manualSkillMdPath, customHandwrittenMd, "utf8");

      await expect(win.getByTestId("workflow-node-handwritten-root")).toBeVisible();
      await selectStudioOption(win, "从技能库选择子技能", { labelContains: "doc-helper" });
      await win.getByRole("button", { name: "保存依赖配置" }).click();
      await expect(win.getByText(/已保存依赖配置（SKILL\.md 原文保持不变）/)).toBeVisible();
      await expect(win.getByTestId("workflow-node-handwritten-slot-doc-helper")).toContainText(
        "已选定版本",
      );
      expect(fs.readFileSync(manualSkillMdPath, "utf8")).toBe(customHandwrittenMd);

      await inspector.getByRole("button", { name: "前往技能库编辑正文" }).click();
      await expect(win.getByTestId("view-library")).toBeVisible();

      // 5. Return to Workflows -> switch to `release-master-flow` -> whole-set deduplicated enablement in AgentsView
      await win.getByTestId("nav-workflows").click();
      await selectStudioOption(win, "选择当前工作流", {
        labelContains: "release-master-flow",
      });

      await win.getByRole("button", { name: "前往应用工具开启" }).click();
      await win.getByRole("button", { name: "预览并启用..." }).click();

      const planDialog = win.getByRole("dialog", { name: "AI 工具启停变更确认" });
      await expect(planDialog).toContainText("涉及目录变更：4 处");
      await planDialog.getByRole("button", { name: "确认开启" }).click();
      await expect(win.getByText(/已完成启用：release-master-flow/)).toBeVisible();

      expect(fs.readdirSync(sandbox.hostDirs.codex).sort()).toEqual([
        "code-reviewer",
        "doc-helper",
        "release-master-flow",
        "review-doc-flow",
      ]);

      // 6. Upgrade underlying `code-reviewer` (upstreamA -> v2) and verify direct & indirect affected workflows alert!
      sandbox.writeSampleSkill(upstreamA, "code-reviewer", {
        description: "Primary code review checklist skill v2.",
        body: "# Code Reviewer A v2-upgraded\n",
      });
      await win.getByTestId("nav-updates").click();
      await win.getByRole("button", { name: "立即检查更新" }).click();
      const reviewerACard = win
        .getByRole("article", { name: "更新资产卡片 code-reviewer" })
        .filter({ hasText: "有可用更新" });
      await reviewerACard.getByRole("button", { name: "单独升级" }).click();

      const batchSummary = win.getByRole("region", { name: "批量更新执行结果汇总" });
      await expect(batchSummary).toContainText("review-doc-flow (direct)");
      await expect(batchSummary).toContainText("release-master-flow (indirect)");

      // 7. External editor hand-edit on `skills/review-doc-flow/SKILL.md` -> impact tab check & conflict pause modal!
      const wf1SkillMdPath = path.join(libDir, "skills", "review-doc-flow", "SKILL.md");
      const beforeExternalMd = fs.readFileSync(wf1SkillMdPath, "utf8");
      const handEditedMd = `${beforeExternalMd}\n## External Vim Override Section\n\nDo not silently clobber me!\n`;
      fs.writeFileSync(wf1SkillMdPath, handEditedMd, "utf8");

      await win.getByTestId("nav-workflows").click();

      // Verify "引用影响" tab shows direct & indirect referrers cleanly
      await win.getByRole("tab", { name: "引用影响" }).click();
      await selectStudioOption(win, "选择技能查看引用影响", reviewerAId);
      const impactRegion = win.getByRole("region", { name: "引用影响分析" });
      await expect(impactRegion).toContainText("review-doc-flow");
      await expect(impactRegion).toContainText("release-master-flow");

      // Switch back to "画布编排", select `review-doc-flow`, edit trigger description -> conflict modal pauses overwrite!
      await win.getByRole("tab", { name: "画布编排" }).click();
      await selectStudioOption(win, "选择当前工作流", {
        labelContains: "review-doc-flow",
      });

      await win
        .getByLabel("工作流触发描述")
        .fill("Updated visual workflow description triggering conflict detection.");
      await win.getByRole("button", { name: "保存并编译工作流" }).click();

      const conflictDialog = win.getByRole("dialog", { name: "外部编辑器修改冲突裁决" });
      await expect(conflictDialog).toBeVisible();
      await expect(conflictDialog).toContainText("External Vim Override Section");
      expect(fs.readFileSync(wf1SkillMdPath, "utf8")).toBe(handEditedMd);

      await conflictDialog.getByRole("button", { name: "按分步编排重新生成覆盖" }).click();
      await expect(win.getByText("已确认按分步编排重新生成 SKILL.md 并同步摘要")).toBeVisible();
      expect(fs.readFileSync(wf1SkillMdPath, "utf8")).toContain(
        "Updated visual workflow description triggering conflict detection.",
      );
    } finally {
      await electronApp.close();
    }
  });
});
