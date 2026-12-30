import fs from "node:fs";
import path from "node:path";
import { runCli } from "@skill-studio/cli";
import {
  archiveAsset,
  bindWorkflowDependency,
  compileVisualWorkflow,
  createNativeAsset,
  createStudioEngineContext,
  executeCollect,
  executeEnablement,
  executeRemoveAsset,
  executeUpdate,
  getWorkflowDocument,
  getWorkflowImpact,
  initLibrary,
  planEnablement,
  planRemoveAsset,
  planUpdate,
  previewCompiledWorkflow,
  resolveLibrarySourceAssetDir,
  resolveWorkflowExternalConflict,
  saveWorkflowSpec,
  validateWorkflowDag,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, SKILL_STUDIO_SCHEMA_VERSION, StudioError } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

function mustExist<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to exist`);
  }
  return value;
}

async function invokeCliJson<T = Record<string, unknown>>(
  sandbox: StudioSandbox,
  args: readonly string[],
): Promise<{
  exitCode: number;
  envelope: {
    ok: boolean;
    command: string;
    dryRun: boolean;
    data: T;
    warnings: string[];
    errors: Array<{ code: string; message: string; details?: Record<string, unknown> }>;
  };
}> {
  let stdout = "";
  const exitCode = await runCli([...args, "--json"], {
    env: sandbox.env,
    cwd: sandbox.workspaceDir,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: () => {},
  });
  return { exitCode, envelope: JSON.parse(stdout) };
}

describe("US7 Engine & CLI: two-layer composite workflows, DAG/ambiguous guards, dual-mode SHA-256 drift & lifecycle hooks (T058)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us7-workflows-");
    libDir = path.join(sandbox.workspaceDir, "workflow-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libDir, name: "组合工作流测试库", activate: true });
    } finally {
      ctx.close();
    }
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("enforces compositeLayer <= 2 (regular skills = 0), blocks DFS cycles, requires explicit binding on >= 2 candidates (UNBOUND_AMBIGUOUS), and blocks same-name dual-assetId collisions with 0 host writes", async () => {
    const srcA = sandbox.createTempDir("src-review-a");
    const srcB = sandbox.createTempDir("src-review-b");
    sandbox.writeSampleSkill(srcA, "code-reviewer", {
      description: "First upstream code reviewer skill candidate for workflow binding.",
      body: "# Code Reviewer A v1\n",
    });
    sandbox.writeSampleSkill(srcB, "code-reviewer", {
      description: "Second upstream code reviewer skill candidate for workflow binding.",
      body: "# Code Reviewer B v1\n",
    });

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      // Collect 2 same-name `code-reviewer` external assets + 1 shared native skill `doc-writer`
      const colA = await executeCollect(ctx, {
        sourceIdOrLocator: srcA,
        skillNames: ["code-reviewer"],
      });
      const colB = await executeCollect(ctx, {
        sourceIdOrLocator: srcB,
        skillNames: ["code-reviewer"],
      });
      const reviewerA = mustExist(colA.assets[0], "reviewerA");
      const reviewerB = mustExist(colB.assets[0], "reviewerB");
      expect(reviewerA.assetId).not.toBe(reviewerB.assetId);

      const docWriter = createNativeAsset(ctx, {
        skillName: "doc-writer",
        kind: "native",
        description: "Reusable technical documentation writer skill.",
      }).asset;

      // Regular non-composite skills must report compositeLayer === 0
      const nativeDag = validateWorkflowDag(ctx, { assetId: docWriter.assetId });
      expect(nativeDag.compositeLayer).toBe(0);
      expect(nativeDag.valid).toBe(true);

      // Layer-1 visual composite workflow `quality-gate-wf` depending on `code-reviewer` and `doc-writer`
      const wfLayer1 = createNativeAsset(ctx, {
        skillName: "quality-gate-wf",
        kind: "composite",
        authoringMode: "visual",
        description: "First-layer composite workflow combining code review and doc updates.",
      }).asset;

      const doc1 = getWorkflowDocument(ctx, { assetId: wfLayer1.assetId });
      const currentSpec1 = mustExist(doc1.visualSpec, "wfLayer1 initial visualSpec");

      saveWorkflowSpec(ctx, {
        assetId: wfLayer1.assetId,
        spec: {
          ...currentSpec1,
          portableDependencies: [
            { slotKey: "review", skillName: "code-reviewer" },
            { slotKey: "docs", skillName: "doc-writer" },
          ],
          stages: [
            {
              stageId: "stg-review",
              order: 1,
              title: "Run Code Review",
              dependencySlotKey: "review",
              goal: "Audit changed files for defects and regressions.",
              inputs: ["Git diff", "Repository rules"],
              outputs: ["Structured review findings"],
              requiresHumanConfirmation: true,
              stopConditions: [
                "Stop and wait if critical findings remain unresolved or unconfirmed.",
              ],
            },
            {
              stageId: "stg-docs",
              order: 2,
              title: "Sync Documentation",
              dependencySlotKey: "docs",
              goal: "Update technical documentation matching verified changes.",
              inputs: ["Approved review findings"],
              outputs: ["Updated docs summary"],
              requiresHumanConfirmation: false,
              stopConditions: ["Stop if public contract changed without approved migration note."],
            },
          ],
        },
      });

      // Before explicit binding: `code-reviewer` has 2 candidates -> MUST be UNBOUND_AMBIGUOUS (never auto-guessed!)
      const beforeBindDag = validateWorkflowDag(ctx, { assetId: wfLayer1.assetId });
      expect(beforeBindDag.valid).toBe(false);
      expect(beforeBindDag.issues.some((i) => i.code === "UNBOUND_AMBIGUOUS")).toBe(true);
      const reviewSlotRes = beforeBindDag.slotResolutions.find((s) => s.slotKey === "review");
      expect(reviewSlotRes?.status).toBe("UNBOUND_AMBIGUOUS");
      expect(reviewSlotRes?.resolvedAssetId).toBeNull();

      // Enablement MUST block the entire batch with 0 writes while UNBOUND_AMBIGUOUS
      const blockedPlan = planEnablement(ctx, {
        action: "enable",
        assetId: wfLayer1.assetId,
        targets: ["codex"],
      });
      expect(blockedPlan.canExecute).toBe(false);
      expect(() =>
        executeEnablement(ctx, {
          action: "enable",
          assetId: wfLayer1.assetId,
          targets: ["codex"],
        }),
      ).toThrowError(StudioError);
      expect(fs.readdirSync(sandbox.hostDirs.codex)).toEqual([]);

      // Explicitly bind `review` -> reviewerA
      const bound1 = bindWorkflowDependency(ctx, {
        workflowAssetId: wfLayer1.assetId,
        slotKey: "review",
        targetAssetId: reviewerA.assetId,
      });
      expect(bound1.dagReport.valid).toBe(true);
      expect(bound1.dagReport.compositeLayer).toBe(1);

      // Layer-2 handwritten composite workflow `release-train-wf` referencing `quality-gate-wf` (layer 1) AND `doc-writer` (shared 0-layer skill)
      const wfLayer2 = createNativeAsset(ctx, {
        skillName: "release-train-wf",
        kind: "composite",
        authoringMode: "handwritten",
        description: "Second-layer composite release workflow reusing quality-gate-wf.",
        body: "# Release Train Workflow (Handwritten Authority)\n\nCustom handwritten workflow body.\n",
      }).asset;

      const handwrittenOriginalMd = getWorkflowDocument(ctx, {
        assetId: wfLayer2.assetId,
      }).skillMdContent;

      saveWorkflowSpec(ctx, {
        assetId: wfLayer2.assetId,
        handwrittenManifest: {
          schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
          portableDependencies: [
            { slotKey: "gate", skillName: "quality-gate-wf" },
            { slotKey: "shared-docs", skillName: "doc-writer" },
          ],
        },
      });

      // Handwritten SKILL.md stays 100% untouched & skill-workflow.json is written
      const wfLayer2Dir = resolveLibrarySourceAssetDir(libDir, wfLayer2);
      expect(fs.existsSync(path.join(wfLayer2Dir, "skill-workflow.json"))).toBe(true);
      expect(fs.readFileSync(path.join(wfLayer2Dir, "SKILL.md"), "utf8")).toBe(
        handwrittenOriginalMd,
      );

      const layer2Dag = validateWorkflowDag(ctx, { assetId: wfLayer2.assetId });
      expect(layer2Dag.valid).toBe(true);
      expect(layer2Dag.compositeLayer).toBe(2);
      // Shared dependency `doc-writer` appears only ONCE in expandedDependencies
      expect(
        layer2Dag.expandedDependencies.filter((d) => d.assetId === docWriter.assetId),
      ).toHaveLength(1);

      // Attempt Layer-3 composite workflow `mega-pipeline-wf` referencing `release-train-wf` -> REJECTED (compositeLayer 3 > 2)!
      const wfLayer3 = createNativeAsset(ctx, {
        skillName: "mega-pipeline-wf",
        kind: "composite",
        authoringMode: "handwritten",
        description: "Invalid third-layer composite workflow.",
      }).asset;

      expect(() =>
        saveWorkflowSpec(ctx, {
          assetId: wfLayer3.assetId,
          handwrittenManifest: {
            schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
            portableDependencies: [{ slotKey: "train", skillName: "release-train-wf" }],
          },
        }),
      ).toThrowError(StudioError);

      try {
        saveWorkflowSpec(ctx, {
          assetId: wfLayer3.assetId,
          handwrittenManifest: {
            schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
            portableDependencies: [{ slotKey: "train", skillName: "release-train-wf" }],
          },
        });
      } catch (err) {
        const studioErr = err as StudioError;
        expect(studioErr.code).toBe("CONFLICT_BLOCKED");
        expect(studioErr.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
        expect(studioErr.message).toMatch(/2|层/);
      }

      // Attempt DFS cycle: make `quality-gate-wf` reference `release-train-wf` (`release-train-wf -> quality-gate-wf -> release-train-wf`) -> REJECTED!
      const latestDoc1 = getWorkflowDocument(ctx, { assetId: wfLayer1.assetId });
      expect(() =>
        saveWorkflowSpec(ctx, {
          assetId: wfLayer1.assetId,
          spec: {
            ...mustExist(latestDoc1.visualSpec, "latestDoc1.visualSpec"),
            portableDependencies: [
              { slotKey: "review", skillName: "code-reviewer" },
              { slotKey: "docs", skillName: "doc-writer" },
              { slotKey: "back-edge", skillName: "release-train-wf" },
            ],
          },
        }),
      ).toThrowError(StudioError);

      // Also verify direct disk cycle tampering is caught by `validateWorkflowDag` (DFS cycle block)
      const cyclicSpecPath = path.join(
        wfLayer3.sourceRef.split("/").reduce((acc, s) => path.join(acc, s), libDir),
        "skill-workflow.json",
      );
      fs.writeFileSync(
        cyclicSpecPath,
        JSON.stringify(
          {
            schemaVersion: "1.0",
            portableDependencies: [{ slotKey: "self-loop", skillName: "mega-pipeline-wf" }],
          },
          null,
          2,
        ),
        "utf8",
      );
      const selfCycleReport = validateWorkflowDag(ctx, { assetId: wfLayer3.assetId });
      expect(selfCycleReport.valid).toBe(false);
      expect(selfCycleReport.issues.some((i) => i.code === "DAG_CYCLE")).toBe(true);
      // Clean up self-loop on wfLayer3
      fs.writeFileSync(
        cyclicSpecPath,
        JSON.stringify({ schemaVersion: "1.0", portableDependencies: [] }, null, 2),
        "utf8",
      );

      // Same-name dual-assetId collision in expanded graph:
      // If `release-train-wf` adds a slot `alt-review` for `code-reviewer` and tries to bind `reviewerB`
      // while `quality-gate-wf` is bound to `reviewerA`, they collide on install slot `code-reviewer`!
      saveWorkflowSpec(ctx, {
        assetId: wfLayer2.assetId,
        handwrittenManifest: {
          schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
          portableDependencies: [
            { slotKey: "gate", skillName: "quality-gate-wf" },
            { slotKey: "shared-docs", skillName: "doc-writer" },
            { slotKey: "alt-review", skillName: "code-reviewer" },
          ],
        },
      });
      expect(() =>
        bindWorkflowDependency(ctx, {
          workflowAssetId: wfLayer2.assetId,
          slotKey: "alt-review",
          targetAssetId: reviewerB.assetId,
        }),
      ).toThrowError(StudioError);

      // Binding `alt-review` to the SAME `reviewerA` succeeds and deduplicates cleanly!
      const sameBind = bindWorkflowDependency(ctx, {
        workflowAssetId: wfLayer2.assetId,
        slotKey: "alt-review",
        targetAssetId: reviewerA.assetId,
      });
      expect(sameBind.dagReport.valid).toBe(true);

      // Enable `release-train-wf` on Codex -> installs `code-reviewer` (reviewerA), `doc-writer` (deduplicated once!), `quality-gate-wf`, and `release-train-wf`
      const enableWf2Plan = planEnablement(ctx, {
        action: "enable",
        assetId: wfLayer2.assetId,
        targets: ["codex"],
      });
      expect(enableWf2Plan.canExecute).toBe(true);
      expect(enableWf2Plan.items.map((i) => path.basename(i.installPath)).sort()).toEqual([
        "code-reviewer",
        "doc-writer",
        "quality-gate-wf",
        "release-train-wf",
      ]);

      const execWf2 = executeEnablement(ctx, {
        action: "enable",
        assetId: wfLayer2.assetId,
        targets: ["codex"],
        planDigest: enableWf2Plan.planDigest,
      });
      expect(execWf2.executed).toBe(true);
      expect(execWf2.changedInstallPaths).toHaveLength(4);
      expect(
        fs.readFileSync(path.join(sandbox.hostDirs.codex, "code-reviewer", "SKILL.md"), "utf8"),
      ).toContain("Code Reviewer A v1");
    } finally {
      ctx.close();
    }
  });

  it("protects referenced dependencies from disable/archive-disable/remove (exit code 2), preserves dependencies on workflow disable, reports direct/indirect impact on upgrade without mutating workflow, and pauses on external SKILL.md hand-edits", async () => {
    const upstreamDir = sandbox.createTempDir("upstream-base");
    sandbox.writeSampleSkill(upstreamDir, "lint-scanner", {
      description: "Static lint scanner skill used by composite workflows.",
      body: "# Lint Scanner v1\n",
    });

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: upstreamDir,
        skillNames: ["lint-scanner"],
      });
      const lintAsset = mustExist(collected.assets[0], "lintAsset");

      const wf1 = createNativeAsset(ctx, {
        skillName: "ci-stage-wf",
        kind: "composite",
        authoringMode: "visual",
        description: "First-layer CI verification workflow.",
      }).asset;
      const spec1 = mustExist(
        getWorkflowDocument(ctx, { assetId: wf1.assetId }).visualSpec,
        "wf1 spec",
      );
      saveWorkflowSpec(ctx, {
        assetId: wf1.assetId,
        spec: {
          ...spec1,
          portableDependencies: [{ slotKey: "lint", skillName: "lint-scanner" }],
          stages: [
            {
              stageId: "s1",
              order: 1,
              title: "Static Lint",
              dependencySlotKey: "lint",
              goal: "Run deterministic static analysis.",
              inputs: ["Workspace files"],
              outputs: ["Lint report"],
              requiresHumanConfirmation: true,
              stopConditions: ["Stop immediately if lint errors remain."],
            },
          ],
        },
      });

      const wf2 = createNativeAsset(ctx, {
        skillName: "ship-pipeline-wf",
        kind: "composite",
        authoringMode: "visual",
        description: "Second-layer shipping workflow wrapping ci-stage-wf.",
      }).asset;
      const spec2 = mustExist(
        getWorkflowDocument(ctx, { assetId: wf2.assetId }).visualSpec,
        "wf2 spec",
      );
      saveWorkflowSpec(ctx, {
        assetId: wf2.assetId,
        spec: {
          ...spec2,
          portableDependencies: [{ slotKey: "ci", skillName: "ci-stage-wf" }],
          stages: [
            {
              stageId: "s-ship",
              order: 1,
              title: "Verify CI Stage",
              dependencySlotKey: "ci",
              goal: "Run full CI stage before release approval.",
              inputs: ["Release candidate commit"],
              outputs: ["Verified CI sign-off"],
              requiresHumanConfirmation: true,
              stopConditions: ["Stop if user has not approved CI summary."],
            },
          ],
        },
      });

      // Enable wf2 on Codex (installs lint-scanner, ci-stage-wf, ship-pipeline-wf)
      const enPlan = planEnablement(ctx, {
        action: "enable",
        assetId: wf2.assetId,
        targets: ["codex"],
      });
      executeEnablement(ctx, {
        action: "enable",
        assetId: wf2.assetId,
        targets: ["codex"],
        planDigest: enPlan.planDigest,
      });

      // 1. Disabling `lint-scanner` while `ci-stage-wf` & `ship-pipeline-wf` are enabled MUST fail with DEPENDENCY_REFERENCED (exitCode 2)
      expect(() =>
        executeEnablement(ctx, {
          action: "disable",
          assetId: lintAsset.assetId,
          targets: ["codex"],
        }),
      ).toThrowError(StudioError);

      // 2. Archiving `lint-scanner` with `disableEnablements: true` MUST fail with DEPENDENCY_REFERENCED (exitCode 2)
      try {
        archiveAsset(ctx, { assetId: lintAsset.assetId, disableEnablements: true });
        expect.unreachable("Should block archive --disable on referenced dependency");
      } catch (err) {
        expect((err as StudioError).code).toBe("DEPENDENCY_REFERENCED");
        expect((err as StudioError).exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
      }

      // 3. Disabling outer workflow `ship-pipeline-wf` & `ci-stage-wf` preserves underlying `lint-scanner` on Codex!
      const disWf2 = planEnablement(ctx, {
        action: "disable",
        assetId: wf2.assetId,
        targets: ["codex"],
      });
      executeEnablement(ctx, {
        action: "disable",
        assetId: wf2.assetId,
        targets: ["codex"],
        planDigest: disWf2.planDigest,
      });
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "ship-pipeline-wf"))).toBe(false);
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "ci-stage-wf"))).toBe(true);
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "lint-scanner"))).toBe(true);

      const disWf1 = planEnablement(ctx, {
        action: "disable",
        assetId: wf1.assetId,
        targets: ["codex"],
      });
      executeEnablement(ctx, {
        action: "disable",
        assetId: wf1.assetId,
        targets: ["codex"],
        planDigest: disWf1.planDigest,
      });
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "lint-scanner"))).toBe(true);

      // Disable `lint-scanner` on Codex so only workflow references remain, then verify `asset remove` STILL blocks with exitCode 2 listing BOTH direct and indirect workflows!
      const disLint = planEnablement(ctx, {
        action: "disable",
        assetId: lintAsset.assetId,
        targets: ["codex"],
      });
      executeEnablement(ctx, {
        action: "disable",
        assetId: lintAsset.assetId,
        targets: ["codex"],
        planDigest: disLint.planDigest,
      });

      const rmPlan = planRemoveAsset(ctx, { assetId: lintAsset.assetId });
      expect(rmPlan.canRemove).toBe(false);
      expect(rmPlan.blockingWorkflows.map((w) => w.workflowSkillName).sort()).toEqual([
        "ci-stage-wf",
        "ship-pipeline-wf",
      ]);
      try {
        executeRemoveAsset(ctx, { assetId: lintAsset.assetId });
        expect.unreachable("Should block removing referenced asset");
      } catch (err) {
        expect((err as StudioError).code).toBe("DEPENDENCY_REFERENCED");
        expect((err as StudioError).exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
      }

      // 4. Upgrade underlying `lint-scanner` -> reports direct (`ci-stage-wf`) and indirect (`ship-pipeline-wf`) affected workflows WITHOUT mutating workflow files or snapshot versions!
      const wf1Dir = resolveLibrarySourceAssetDir(libDir, wf1);
      const wf1SpecBefore = fs.readFileSync(path.join(wf1Dir, "workflow.spec.json"), "utf8");
      const wf1MdBefore = fs.readFileSync(path.join(wf1Dir, "SKILL.md"), "utf8");

      const impact = getWorkflowImpact(ctx, { assetId: lintAsset.assetId });
      expect(impact.directReferrers.map((r) => r.workflowSkillName)).toEqual(["ci-stage-wf"]);
      expect(impact.indirectReferrers.map((r) => r.workflowSkillName)).toEqual([
        "ship-pipeline-wf",
      ]);

      sandbox.writeSampleSkill(upstreamDir, "lint-scanner", {
        description: "Static lint scanner skill used by composite workflows.",
        body: "# Lint Scanner v2-upgraded\n",
      });
      const updPlan = await planUpdate(ctx, { batch: true });
      expect(
        updPlan.affectedWorkflows.map((w) => `${w.workflowSkillName}:${w.relationDepth}`).sort(),
      ).toEqual(["ci-stage-wf:direct", "ship-pipeline-wf:indirect"]);
      const updRes = await executeUpdate(ctx, {
        batch: true,
        planDigest: updPlan.planDigest,
      });
      expect(updRes.succeeded).toHaveLength(1);
      expect(updRes.affectedWorkflows).toHaveLength(2);
      // Zero mutation on workflow source files!
      expect(fs.readFileSync(path.join(wf1Dir, "workflow.spec.json"), "utf8")).toBe(wf1SpecBefore);
      expect(fs.readFileSync(path.join(wf1Dir, "SKILL.md"), "utf8")).toBe(wf1MdBefore);

      // 5. External hand-edit on visual workflow `SKILL.md` -> `generatedSkillMdSha256` drift pauses overwrite and returns diff!
      const externalHandEditedMd = `${wf1MdBefore}\n## Hand-Edited Custom Note\n\nPreserve my external note!\n`;
      fs.writeFileSync(path.join(wf1Dir, "SKILL.md"), externalHandEditedMd, "utf8");

      const preview = previewCompiledWorkflow(ctx, { assetId: wf1.assetId });
      expect(preview.hasExternalConflict).toBe(true);
      expect(preview.diffText).toContain("Hand-Edited Custom Note");

      try {
        compileVisualWorkflow(ctx, { assetId: wf1.assetId });
        expect.unreachable("Should pause overwrite when SKILL.md was edited externally");
      } catch (err) {
        const studioErr = err as StudioError;
        expect(studioErr.code).toBe("CONFLICT_BLOCKED");
        expect(studioErr.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
        expect(String(studioErr.details?.diffText ?? "")).toContain("Hand-Edited Custom Note");
      }
      // Verify file on disk was NOT overwritten!
      expect(fs.readFileSync(path.join(wf1Dir, "SKILL.md"), "utf8")).toBe(externalHandEditedMd);

      // Resolve external conflict via `regenerate-from-spec` using conflictPlanDigest
      const resolved = resolveWorkflowExternalConflict(ctx, {
        assetId: wf1.assetId,
        resolution: "regenerate-from-spec",
        planDigest: mustExist(preview.conflictPlanDigest, "conflictPlanDigest"),
      });
      expect(resolved.authoringMode).toBe("visual");
      expect(fs.readFileSync(path.join(wf1Dir, "SKILL.md"), "utf8")).toBe(wf1MdBefore);
    } finally {
      ctx.close();
    }

    // 6. Verify CLI `workflow validate | compile --dry-run | bind | impact` parity
    const ctx2 = createStudioEngineContext({ env: sandbox.env });
    let wf1Id = "";
    let lintId = "";
    try {
      const docAssets = fs.readFileSync(path.join(libDir, "library-assets.json"), "utf8");
      const parsed = JSON.parse(docAssets) as {
        assets: Array<{ assetId: string; skillName: string }>;
      };
      wf1Id = mustExist(parsed.assets.find((a) => a.skillName === "ci-stage-wf")?.assetId, "wf1Id");
      lintId = mustExist(
        parsed.assets.find((a) => a.skillName === "lint-scanner")?.assetId,
        "lintId",
      );
    } finally {
      ctx2.close();
    }

    const cliBind = await invokeCliJson(sandbox, [
      "workflow",
      "bind",
      wf1Id,
      "--slot",
      "lint",
      "--target-asset",
      lintId,
    ]);
    expect(cliBind.exitCode).toBe(0);

    const cliValidate = await invokeCliJson<{ valid: boolean; compositeLayer: number }>(sandbox, [
      "workflow",
      "validate",
      wf1Id,
    ]);
    expect(cliValidate.exitCode).toBe(0);
    expect(cliValidate.envelope.data.valid).toBe(true);
    expect(cliValidate.envelope.data.compositeLayer).toBe(1);

    const cliCompileDry = await invokeCliJson(sandbox, ["workflow", "compile", wf1Id, "--dry-run"]);
    expect(cliCompileDry.exitCode).toBe(0);
    expect(cliCompileDry.envelope.dryRun).toBe(true);

    const cliImpact = await invokeCliJson<{
      directReferrers: Array<{ workflowSkillName: string }>;
      indirectReferrers: Array<{ workflowSkillName: string }>;
    }>(sandbox, ["workflow", "impact", lintId]);
    expect(cliImpact.exitCode).toBe(0);
    expect(cliImpact.envelope.data.directReferrers).toHaveLength(1);
    expect(cliImpact.envelope.data.indirectReferrers).toHaveLength(1);
  });
});
