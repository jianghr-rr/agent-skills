import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditSkillDirectory,
  createNativeAsset,
  createStudioEngineContext,
  exportShareArchive,
  extractZipArchiveSafeSync,
  initLibrary,
  materializeAssistantSkillPackage,
  publishStableSnapshot,
  savePreset,
  updatePersonalMetadata,
} from "@skill-studio/engine";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { evalsFileSchema } from "../../src/schemas/evals.js";
import { validateSkillRepository } from "../../src/validators/skill-validator.js";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function collectAllTextInDirectory(dir: string): string {
  const chunks: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      chunks.push(collectAllTextInDirectory(full));
    } else if (entry.isFile()) {
      chunks.push(fs.readFileSync(full, "utf8"));
    }
  }
  return chunks.join("\n");
}

describe("Feature 023 Tier 2 Export Portability & Tier 3 Companion Skill Evals Verification (T029)", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-tier2-export-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("Tier 2: strips 100% of L3 personal notes/tags/categories from exported .zip bundles and passes strict standalone skill validation", () => {
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const libDir = path.join(sandbox.workspaceDir, "author-lib");
      initLibrary(ctx, { dir: libDir, name: "作者私人库", activate: true });

      const s1 = createNativeAsset(ctx, {
        skillName: "clean-guide-skill",
        templateId: "guidance",
      });
      const s2 = createNativeAsset(ctx, {
        skillName: "clean-script-skill",
        templateId: "automation",
      });
      publishStableSnapshot(ctx, { assetId: s1.asset.assetId });
      publishStableSnapshot(ctx, { assetId: s2.asset.assetId });

      // Attach sensitive personal notes, custom categories, and private tags in L3 SQLite
      updatePersonalMetadata(ctx, {
        assetId: s1.asset.assetId,
        zhName: "私人内部代号A",
        category: "绝密个人分类_DO_NOT_LEAK",
        tags: ["PRIVATE_TAG_ALPHA"],
        purposeSummary: "PRIVATE_PURPOSE_SUMMARY_7788",
        notesMarkdown: "私人吐槽备注：INTERNAL_ONLY_NOTE_MARKER_X99",
      });

      const preset = savePreset(ctx, {
        name: "对外开源分享组合",
        assetIds: [s1.asset.assetId, s2.asset.assetId],
      });

      const zipOut = path.join(sandbox.workspaceDir, "public-share.zip");
      const exported = exportShareArchive(ctx, {
        outputZipPath: zipOut,
        presetId: preset.preset.presetId,
      });
      const exportedNames = exported.exportedSkills.map((s) => s.skillName).sort();
      expect(exportedNames).toEqual(["clean-guide-skill", "clean-script-skill"]);

      // Unzip into a completely isolated standalone temporary skill repository
      const standaloneRepo = sandbox.createTempDir("standalone-verify-repo");
      const unpackedDir = sandbox.createTempDir("unpacked-zip");
      extractZipArchiveSafeSync(zipOut, unpackedDir);

      // Zero private L3 markers or local sandbox paths anywhere in the ZIP payload!
      const allZipText = collectAllTextInDirectory(unpackedDir);
      expect(allZipText).not.toContain("绝密个人分类_DO_NOT_LEAK");
      expect(allZipText).not.toContain("PRIVATE_TAG_ALPHA");
      expect(allZipText).not.toContain("PRIVATE_PURPOSE_SUMMARY_7788");
      expect(allZipText).not.toContain("INTERNAL_ONLY_NOTE_MARKER_X99");
      expect(allZipText).not.toContain("私人内部代号A");
      expect(allZipText).not.toContain(sandbox.workspaceDir);

      // Move extracted skills (`<skillName>/SKILL.md`) into `standaloneRepo/skills/<skillName>/` and verify strict portability + audit!
      const skillsRoot = path.join(standaloneRepo, "skills");
      fs.mkdirSync(skillsRoot, { recursive: true });
      for (const skillName of exportedNames) {
        const destSkillDir = path.join(skillsRoot, skillName);
        fs.cpSync(path.join(unpackedDir, skillName), destSkillDir, {
          recursive: true,
        });
        const audit = auditSkillDirectory(destSkillDir, { isExternal: false });
        expect(audit.highestLevel).toBe("pass");
        expect(audit.issues).toEqual([]);
      }

      const validation = validateSkillRepository({
        repoRoot: standaloneRepo,
        strict: true,
      });
      // Filter out only the monorepo-internal ADR-0002 package.json / evals-baseline checks; zero portability, frontmatter, link, host-syntax, or secret issues!
      const portabilityAndContentIssues = validation.issues.filter(
        (iss) => iss.rule !== "package-json-exists" && iss.rule !== "evals-baseline",
      );
      expect(portabilityAndContentIssues).toEqual([]);
    } finally {
      ctx.close();
    }
  });

  it("Tier 2 & Tier 3: built-in skill-studio-assistant passes strict standalone validation, 3-tier audit, and evals.json behavioral coverage", () => {
    const standaloneRepo = sandbox.createTempDir("assistant-standalone-repo");
    const skillDest = path.join(standaloneRepo, "skills", "skill-studio-assistant");
    const evalDestDir = path.join(standaloneRepo, "evals", "skill-studio-assistant");

    materializeAssistantSkillPackage(skillDest);
    fs.mkdirSync(evalDestDir, { recursive: true });
    const evalSourcePath = path.join(REPO_ROOT, "evals", "skill-studio-assistant", "evals.json");
    fs.copyFileSync(evalSourcePath, path.join(evalDestDir, "evals.json"));

    // 1. Tier 3 evals.json schema & red-line coverage check
    const rawEvals = JSON.parse(fs.readFileSync(evalSourcePath, "utf8"));
    const parsedEvals = evalsFileSchema.parse(rawEvals);
    expect(parsedEvals.skill).toBe("skill-studio-assistant");
    expect(parsedEvals.cases.filter((c) => c.type === "positive").length).toBeGreaterThanOrEqual(3);
    expect(parsedEvals.cases.filter((c) => c.type === "negative").length).toBeGreaterThanOrEqual(2);
    expect(parsedEvals.cases.filter((c) => c.type === "boundary").length).toBeGreaterThanOrEqual(4);

    // 2. Tier 2 standalone strict skill repository validator (0 errors, 0 warnings!)
    const strictValidation = validateSkillRepository({
      repoRoot: standaloneRepo,
      strict: true,
    });
    expect(strictValidation.issues).toEqual([]);
    expect(strictValidation.ok).toBe(true);

    // 3. Skill Studio 3-tier audit in strict native mode (0 issues!)
    const audit = auditSkillDirectory(skillDest, { isExternal: false });
    expect(audit.highestLevel).toBe("pass");
    expect(audit.issues).toEqual([]);
  });
});
