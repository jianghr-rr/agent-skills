import fs from "node:fs";
import path from "node:path";
import {
  buildWorkflowStageGateEvalsBaseline,
  compileVisualWorkflow,
  copyDirectorySafeSync,
  createNativeAsset,
  createStudioEngineContext,
  getWorkflowDocument,
  initLibrary,
  resolveLibrarySourceAssetDir,
  saveWorkflowSpec,
} from "@skill-studio/engine";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { validateSkills } from "../../src/lifecycle/validate.js";
import { evalsFileSchema } from "../../src/schemas/evals.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

describe("US7 Tier 2 & Tier 3 Verification: standalone workflow export portability & stage/stop-condition evals schema (T058)", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us7-export-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("exports compiled two-layer visual workflows into a Skill-Studio-free isolated directory that passes validateSkills({ strict: true }) 100%, and validates Tier 3 stage-confirmation & stop-condition evals schema (cases-defined / schema-valid, distinct from live host sessions)", () => {
    const libDir = path.join(sandbox.workspaceDir, "export-source-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });

    let layer1Dir = "";
    let layer2Dir = "";

    try {
      initLibrary(ctx, { dir: libDir, name: "导出独立性测试库", activate: true });

      const baseExplore = createNativeAsset(ctx, {
        skillName: "idea-explorer",
        kind: "native",
        description:
          "Explore problem space and compare candidate approaches before implementation.",
      }).asset;
      expect(baseExplore.kind).toBe("native");

      // Layer 1 visual composite workflow
      const wfLayer1 = createNativeAsset(ctx, {
        skillName: "design-discovery-flow",
        kind: "composite",
        authoringMode: "visual",
        description:
          "Coordinate structured problem exploration and option comparison with explicit human confirmation gates.",
      }).asset;

      const doc1 = getWorkflowDocument(ctx, { assetId: wfLayer1.assetId });
      if (!doc1.visualSpec) {
        throw new Error("Expected initial visualSpec for wfLayer1");
      }

      saveWorkflowSpec(ctx, {
        assetId: wfLayer1.assetId,
        spec: {
          ...doc1.visualSpec,
          portableDependencies: [
            {
              slotKey: "explore",
              skillName: "idea-explorer",
              sourceHint: "https://github.com/example-org/portable-skills",
            },
          ],
          stages: [
            {
              stageId: "stage-explore",
              order: 1,
              title: "Explore Approaches",
              dependencySlotKey: "explore",
              goal: "Clarify user constraints and compare 2-3 distinct implementation options.",
              inputs: ["Feature objective", "Repository architecture docs"],
              outputs: ["Option trade-off matrix", "Recommended direction"],
              requiresHumanConfirmation: true,
              stopConditions: [
                "Stop and wait for explicit user choice before drafting any implementation plan.",
                "If the host environment does not support automatic sub-skill invocation, execute stage instructions inline or ask the user to invoke idea-explorer manually and pause.",
              ],
            },
          ],
        },
      });
      compileVisualWorkflow(ctx, { assetId: wfLayer1.assetId });
      layer1Dir = resolveLibrarySourceAssetDir(libDir, wfLayer1);

      // Layer 2 visual composite workflow composing Layer 1
      const wfLayer2 = createNativeAsset(ctx, {
        skillName: "spec-delivery-pipeline",
        kind: "composite",
        authoringMode: "visual",
        description:
          "Orchestrate two-layer discovery and specification handoff with human confirmation gates and deterministic stop conditions.",
      }).asset;

      const doc2 = getWorkflowDocument(ctx, { assetId: wfLayer2.assetId });
      if (!doc2.visualSpec) {
        throw new Error("Expected initial visualSpec for wfLayer2");
      }

      saveWorkflowSpec(ctx, {
        assetId: wfLayer2.assetId,
        spec: {
          ...doc2.visualSpec,
          portableDependencies: [
            {
              slotKey: "discovery",
              skillName: "design-discovery-flow",
            },
          ],
          stages: [
            {
              stageId: "stage-1-discovery",
              order: 1,
              title: "Run Design Discovery",
              dependencySlotKey: "discovery",
              goal: "Complete structured option discovery and secure user approval.",
              inputs: ["Raw user request"],
              outputs: ["Approved approach summary"],
              requiresHumanConfirmation: true,
              stopConditions: [
                "Stop immediately if user has not explicitly approved a candidate direction.",
              ],
            },
            {
              stageId: "stage-2-spec",
              order: 2,
              title: "Synthesize Portable Specification",
              goal: "Produce a reviewable specification from approved discovery outputs.",
              inputs: ["Approved approach summary"],
              outputs: ["Structured Markdown specification draft"],
              requiresHumanConfirmation: true,
              stopConditions: [
                "Stop before any code generation or unapproved repository file mutation.",
              ],
            },
          ],
        },
      });
      compileVisualWorkflow(ctx, { assetId: wfLayer2.assetId });
      layer2Dir = resolveLibrarySourceAssetDir(libDir, wfLayer2);
    } finally {
      ctx.close();
    }

    // Copy compiled workflow packages into a completely empty, standalone directory detached from Skill Studio
    const standaloneRoot = sandbox.createTempDir("standalone-skill-repo");
    const standaloneSkillsDir = path.join(standaloneRoot, "skills");
    const standaloneEvalsDir = path.join(standaloneRoot, "evals");
    fs.mkdirSync(standaloneSkillsDir, { recursive: true });
    fs.mkdirSync(standaloneEvalsDir, { recursive: true });

    copyDirectorySafeSync(layer1Dir, path.join(standaloneSkillsDir, "design-discovery-flow"));
    copyDirectorySafeSync(layer2Dir, path.join(standaloneSkillsDir, "spec-delivery-pipeline"));

    // Assert zero @skill-studio/* runtime lock-in, zero machine absolute paths, and zero evals/ inside runtime skill dirs
    for (const exportedName of ["design-discovery-flow", "spec-delivery-pipeline"]) {
      const exportedSkillDir = path.join(standaloneSkillsDir, exportedName);
      expect(fs.existsSync(path.join(exportedSkillDir, "evals"))).toBe(false);
      const skillMd = fs.readFileSync(path.join(exportedSkillDir, "SKILL.md"), "utf8");
      expect(skillMd).not.toContain("@skill-studio/");
      expect(skillMd).not.toContain(["$", "{CLAUDE_SKILL_DIR}"].join(""));
      expect(skillMd).toContain("Stop");

      const pkgJson = JSON.parse(
        fs.readFileSync(path.join(exportedSkillDir, "package.json"), "utf8"),
      ) as Record<string, unknown>;
      expect(pkgJson.dependencies).toBeUndefined();
      expect(pkgJson.devDependencies).toBeUndefined();
    }

    // Tier 3 evals baseline generation & schema validation (explicitly marked `cases-defined / schema-valid`, NOT live LLM host execution)
    for (const [skillName, sourceDir] of [
      ["design-discovery-flow", layer1Dir],
      ["spec-delivery-pipeline", layer2Dir],
    ] as const) {
      const specRaw = JSON.parse(
        fs.readFileSync(path.join(sourceDir, "workflow.spec.json"), "utf8"),
      );
      const tier3Report = buildWorkflowStageGateEvalsBaseline(specRaw);
      expect(tier3Report.verificationLevel).toBe("cases-defined/schema-valid");
      expect(tier3Report.liveHostEvaluated).toBe(false);

      const parsedEvals = evalsFileSchema.parse(tier3Report.evalsFile);
      expect(parsedEvals.skill).toBe(skillName);
      expect(parsedEvals.cases.some((c) => c.type === "positive" && c.expectedTrigger)).toBe(true);
      expect(parsedEvals.cases.some((c) => c.type === "negative" && !c.expectedTrigger)).toBe(true);
      expect(parsedEvals.cases.some((c) => c.type === "boundary")).toBe(true);

      const evalDestDir = path.join(standaloneEvalsDir, skillName);
      fs.mkdirSync(evalDestDir, { recursive: true });
      fs.writeFileSync(
        path.join(evalDestDir, "evals.json"),
        `${JSON.stringify(parsedEvals, null, 2)}\n`,
        "utf8",
      );
    }

    // Tier 2 strict standalone validation via `validateSkills({ repoRoot: standaloneRoot, strict: true })`
    const validation = validateSkills({
      repoRoot: standaloneRoot,
      strict: true,
    });
    expect(validation.issues).toEqual([]);
    expect(validation.ok).toBe(true);
    expect(validation.checkedSkills.sort()).toEqual([
      "design-discovery-flow",
      "spec-delivery-pipeline",
    ]);
  });
});
