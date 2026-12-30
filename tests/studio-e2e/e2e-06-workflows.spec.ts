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
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_MAIN_ENTRY = path.join(REPO_ROOT, "apps/desktop/out/main/index.js");

test.describe("Skill Studio Desktop E2E-06: Two-Layer Visual Workflows, Binding, Deduplicated Enable & Conflict Guard (T064)", () => {
  let sandbox: StudioSandbox;

  test.beforeEach(() => {
    sandbox = createStudioSandbox("studio-e2e-us7-");
  });

  test.afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  test("E2E-06: visual stage builder & reorder -> explicit ambiguous candidate binding -> 3rd-layer block & whole-set deduplicated enablement -> upstream upgrade impact alert -> external edit SHA-256 conflict pause", async () => {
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

      // 1. Create Layer-1 visual composite workflow `review-doc-flow`
      await win.getByLabel("新工作流名称").fill("review-doc-flow");
      await win.getByLabel("工作流创作模式").selectOption("visual");
      await win
        .getByLabel("新工作流描述")
        .fill("First-layer visual workflow orchestrating code review and documentation sync.");
      await win.getByRole("button", { name: "新建组合工作流" }).click();
      await expect(win.getByText(/已创建组合工作流 "review-doc-flow"/)).toBeVisible();

      // Add 2 portable dependency slots (`review -> code-reviewer` [2 candidates!], `docs -> doc-helper`)
      await win.getByLabel("新增槽位标识").fill("review");
      await win.getByLabel("期望依赖 Skill 名称").fill("code-reviewer");
      await win.getByRole("button", { name: "+ 添加依赖槽位" }).click();

      await win.getByLabel("新增槽位标识").fill("docs");
      await win.getByLabel("期望依赖 Skill 名称").fill("doc-helper");
      await win.getByRole("button", { name: "+ 添加依赖槽位" }).click();

      // Configure stage-1 & add stage-2, then reorder stage-2 above stage-1
      await win.getByLabel("阶段标题 stage-1").fill("Sync Technical Docs");
      await win.getByLabel("阶段关联槽位 stage-1").selectOption("docs");

      await win.getByRole("button", { name: "+ 添加工作流阶段" }).click();
      await win.getByLabel("阶段标题 stage-2").fill("Audit Code Changes");
      await win.getByLabel("阶段关联槽位 stage-2").selectOption("review");
      await win.getByLabel("停止条件 stage-2").fill("Stop immediately if blocking defects exist.");

      // Drag/move stage-2 to Stage #1 position
      await win.getByLabel("上移阶段 stage-2").click();

      // Save workflow spec -> should report UNBOUND_AMBIGUOUS on `review` slot before explicit binding!
      await win.getByRole("button", { name: "保存并编译工作流" }).click();
      await expect(
        win.getByText(/已保存可视化编排配置并重新编译标准 SKILL.md：review-doc-flow/),
      ).toBeVisible();
      await expect(win.getByRole("region", { name: "依赖槽位行 review" })).toContainText(
        "UNBOUND_AMBIGUOUS",
      );

      // Verify compiled SKILL.md preview reflects reordered Stage 1: Audit Code Changes -> Stage 2: Sync Technical Docs
      const previewRegion = win.getByRole("region", { name: "标准 SKILL.md 编译预览" });
      await expect(previewRegion).toContainText("### Stage 1: Audit Code Changes");
      await expect(previewRegion).toContainText("### Stage 2: Sync Technical Docs");

      // 2. Explicitly bind ambiguous slot `review` to `reviewerAId`
      await win.getByLabel("绑定候选资产 review").selectOption(reviewerAId);
      await win.getByRole("button", { name: "显式绑定槽位 review" }).click();
      await expect(win.getByText("通过（无环路 · 绑定完整）")).toBeVisible();
      await expect(win.getByText("1 / 2 层")).toBeVisible();

      // 3. Create Layer-2 visual workflow `release-master-flow` referencing `review-doc-flow` + shared `doc-helper`
      await win.getByLabel("新工作流名称").fill("release-master-flow");
      await win.getByLabel("工作流创作模式").selectOption("visual");
      await win
        .getByLabel("新工作流描述")
        .fill("Second-layer release workflow reusing review-doc-flow and shared doc-helper.");
      await win.getByRole("button", { name: "新建组合工作流" }).click();

      await win.getByLabel("新增槽位标识").fill("gate");
      await win.getByLabel("期望依赖 Skill 名称").fill("review-doc-flow");
      await win.getByRole("button", { name: "+ 添加依赖槽位" }).click();

      await win.getByLabel("新增槽位标识").fill("shared-docs");
      await win.getByLabel("期望依赖 Skill 名称").fill("doc-helper");
      await win.getByRole("button", { name: "+ 添加依赖槽位" }).click();

      await win.getByLabel("阶段关联槽位 stage-1").selectOption("gate");
      await win.getByRole("button", { name: "保存并编译工作流" }).click();
      await expect(win.getByText("2 / 2 层")).toBeVisible();
      await expect(win.getByText("通过（无环路 · 绑定完整）")).toBeVisible();

      // 4. Attempt Layer-3 workflow `over-limit-flow` referencing `release-master-flow` -> deterministically blocked!
      await win.getByLabel("新工作流名称").fill("over-limit-flow");
      await win
        .getByLabel("新工作流描述")
        .fill("Third-layer composite workflow that must be blocked by the 2-layer ceiling.");
      await win.getByRole("button", { name: "新建组合工作流" }).click();

      await win.getByLabel("新增槽位标识").fill("too-deep");
      await win.getByLabel("期望依赖 Skill 名称").fill("release-master-flow");
      await win.getByRole("button", { name: "+ 添加依赖槽位" }).click();
      await win.getByRole("button", { name: "保存并编译工作流" }).click();
      await expect(win.getByRole("alert")).toContainText("超过最大允许的 2 层上限");

      // 5. Switch back to `release-master-flow` -> navigate to AgentsView and execute whole-set deduplicated enablement!
      const wfSelect = win.getByLabel("选择当前组合工作流");
      const releaseOptionValue = await wfSelect
        .locator("option", { hasText: "release-master-flow" })
        .getAttribute("value");
      if (!releaseOptionValue) {
        throw new Error("Expected release-master-flow option value");
      }
      await wfSelect.selectOption(releaseOptionValue);

      await win.getByRole("button", { name: "前往宿主管理整套去重启用" }).click();
      await win.getByRole("button", { name: "预览并启用..." }).click();

      const planDialog = win.getByRole("dialog", { name: "宿主启停变更确认" });
      await expect(planDialog).toContainText("实际底层物理操作数: 4");
      await planDialog.getByRole("button", { name: "确认执行启用" }).click();
      await expect(win.getByText(/已完成启用：release-master-flow/)).toBeVisible();

      // Verify shared `doc-helper` + bound `code-reviewer` (reviewerA) + `review-doc-flow` + `release-master-flow` are all installed once!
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

      // 7. External editor hand-edit on `skills/review-doc-flow/SKILL.md` -> pause overwrite & display diff modal!
      const wf1SkillMdPath = path.join(libDir, "skills", "review-doc-flow", "SKILL.md");
      const beforeExternalMd = fs.readFileSync(wf1SkillMdPath, "utf8");
      const handEditedMd = `${beforeExternalMd}\n## External Vim Override Section\n\nDo not silently clobber me!\n`;
      fs.writeFileSync(wf1SkillMdPath, handEditedMd, "utf8");

      await win.getByTestId("nav-workflows").click();
      const reviewFlowOptionVal = await win
        .getByLabel("选择当前组合工作流")
        .locator("option", { hasText: "review-doc-flow" })
        .getAttribute("value");
      if (!reviewFlowOptionVal) {
        throw new Error("Expected review-doc-flow option value");
      }
      await win.getByLabel("选择当前组合工作流").selectOption(reviewFlowOptionVal);

      // Check direct/indirect impact explorer in WorkflowsView as well
      await win.getByLabel("选择资产查看工作流影响树").selectOption(reviewerAId);
      await expect(win.getByRole("region", { name: "底层资产工作流影响树" })).toContainText(
        "review-doc-flow",
      );
      await expect(win.getByRole("region", { name: "底层资产工作流影响树" })).toContainText(
        "release-master-flow",
      );

      // Attempt to save visual spec -> overwrite MUST pause immediately and pop conflict dialog with diff!
      await win
        .getByLabel("编辑工作流描述")
        .fill("Updated visual workflow description triggering conflict detection.");
      await win.getByRole("button", { name: "保存并编译工作流" }).click();

      const conflictDialog = win.getByRole("dialog", { name: "外部编辑器修改冲突裁决" });
      await expect(conflictDialog).toBeVisible();
      await expect(conflictDialog).toContainText("External Vim Override Section");
      // Disk file MUST remain untouched before user confirms resolution!
      expect(fs.readFileSync(wf1SkillMdPath, "utf8")).toBe(handEditedMd);

      // Explicitly resolve via "按可视化配置重新生成覆盖"
      await conflictDialog.getByRole("button", { name: "按可视化配置重新生成覆盖" }).click();
      await expect(win.getByText("已确认按可视化配置重新生成 SKILL.md 并同步摘要")).toBeVisible();
      expect(fs.readFileSync(wf1SkillMdPath, "utf8")).toContain(
        "Updated visual workflow description triggering conflict detection.",
      );
    } finally {
      await electronApp.close();
    }
  });
});
