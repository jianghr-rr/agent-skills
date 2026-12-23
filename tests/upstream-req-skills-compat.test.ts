import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  doctorSkills,
  installSkills,
  listSkills,
  syncSkillVersions,
  uninstallSkills,
  validateSkills,
} from "../src/cli/commands.js";
import { parseFrontmatter, parseYamlObject } from "../src/lib/frontmatter.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TARGET_SKILLS = ["brainstorming", "grill-with-docs", "to-prd"] as const;
type TargetSkillName = (typeof TARGET_SKILLS)[number];

const EXPECTED_INVOCATION: Record<TargetSkillName, "model-invoked" | "user-invoked"> = {
  brainstorming: "model-invoked",
  "grill-with-docs": "user-invoked",
  "to-prd": "user-invoked",
};

const EXPECTED_COPYRIGHT: Record<TargetSkillName, string> = {
  brainstorming: "Copyright (c) 2025 Jesse Vincent",
  "grill-with-docs": "Copyright (c) 2026 Matt Pocock",
  "to-prd": "Copyright (c) 2026 Matt Pocock",
};

const EXPECTED_COMMIT_SHAS: Record<TargetSkillName, string[]> = {
  brainstorming: ["522986dabe61efd8bee711a6ffe30df679cf6195"],
  "grill-with-docs": [
    "6634aff3416b6cd9cc6ac825ab68349096ff35eb",
    "d80fa0f4ebe0c5714af0adf8670336065233ecc6",
  ],
  "to-prd": [
    "6634aff3416b6cd9cc6ac825ab68349096ff35eb",
    "c5a4a8c2e966e28628f56d1bfef07f401d399df0",
  ],
};

function findGitkeepFiles(dir: string): string[] {
  const hits: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      hits.push(...findGitkeepFiles(full));
    } else if (entry.name === ".gitkeep") {
      hits.push(full);
    }
  }
  return hits;
}

function findEmptyDirectories(dir: string): string[] {
  const hits: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  if (entries.length === 0) {
    hits.push(dir);
    return hits;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      hits.push(...findEmptyDirectories(path.join(dir, entry.name)));
    }
  }
  return hits;
}

function findInternalSymlinks(dir: string): string[] {
  const hits: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      hits.push(full);
    } else if (entry.isDirectory()) {
      hits.push(...findInternalSymlinks(full));
    }
  }
  return hits;
}

describe("Feature 019 upstream requirement skills (brainstorming, grill-with-docs, to-prd) contracts & isolated lifecycle", () => {
  let tmpRoot = "";
  let homeDir = "";
  let projectDir = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "req-skills-compat-"));
    homeDir = path.join(tmpRoot, "home");
    projectDir = path.join(tmpRoot, "consumer-project");
    fs.mkdirSync(homeDir, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("enforces scope boundary (excludes grill-me), guidance kind, 0.1.0 version-sync, concise SKILL.md, and strict validation", () => {
    expect(fs.existsSync(path.join(REPO_ROOT, "skills", "grill-me"))).toBe(false);

    const listed = listSkills({ repoRoot: REPO_ROOT, homeDir, allTargets: true });
    expect(listed.find((item) => item.name === "grill-me")).toBeUndefined();

    for (const skillName of TARGET_SKILLS) {
      const skillDir = path.join(REPO_ROOT, "skills", skillName);
      expect(findGitkeepFiles(skillDir)).toEqual([]);
      expect(findEmptyDirectories(skillDir)).toEqual([]);
      expect(findInternalSymlinks(skillDir)).toEqual([]);
      expect(fs.existsSync(path.join(skillDir, "scripts"))).toBe(false);
      expect(fs.existsSync(path.join(skillDir, "CHANGELOG.md"))).toBe(true);

      const item = listed.find((entry) => entry.name === skillName);
      expect(item).toBeDefined();
      expect(item?.version).toBe("0.1.0");
      expect(item?.kind).toBe("guidance");
      expect(item?.invocation).toBe(EXPECTED_INVOCATION[skillName]);

      const skillMdRaw = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8");
      const { data, body } = parseFrontmatter(skillMdRaw);
      const bodyLines = body.split(/\r?\n/).length;
      expect(bodyLines).toBeLessThanOrEqual(250);

      const openAiYaml = parseYamlObject(
        fs.readFileSync(path.join(skillDir, "agents", "openai.yaml"), "utf8"),
        `${skillName}/agents/openai.yaml`,
      ) as { policy?: { allow_implicit_invocation?: boolean } };

      if (EXPECTED_INVOCATION[skillName] === "model-invoked") {
        expect(data["disable-model-invocation"]).toBeUndefined();
        expect(openAiYaml.policy?.allow_implicit_invocation).toBeUndefined();
      } else {
        expect(data["disable-model-invocation"]).toBe(true);
        expect(openAiYaml.policy?.allow_implicit_invocation).toBe(false);
        expect(body).toContain("user-invoked");
      }

      const pkg = JSON.parse(fs.readFileSync(path.join(skillDir, "package.json"), "utf8")) as {
        version: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
      };
      expect(pkg.version).toBe("0.1.0");
      expect(pkg.dependencies).toBeUndefined();
      expect(pkg.devDependencies).toBeUndefined();
      expect(pkg.peerDependencies).toBeUndefined();
    }

    const strictValidation = validateSkills({
      repoRoot: REPO_ROOT,
      names: [...TARGET_SKILLS],
      strict: true,
    });
    expect(strictValidation.ok).toBe(true);
    expect(strictValidation.issues).toEqual([]);

    const versionCheck = syncSkillVersions({
      repoRoot: REPO_ROOT,
      names: [...TARGET_SKILLS],
      check: true,
    });
    expect(versionCheck.inSync).toBe(true);
  });

  it("verifies verbatim MIT LICENSE, pinned 40-char upstream commit SHAs, and package-internal attribution links", () => {
    for (const skillName of TARGET_SKILLS) {
      const skillDir = path.join(REPO_ROOT, "skills", skillName);
      const licensePath = path.join(skillDir, "LICENSE");
      const attributionPath = path.join(skillDir, "references", "upstream-attribution.md");
      const skillMdPath = path.join(skillDir, "SKILL.md");

      expect(fs.existsSync(licensePath)).toBe(true);
      expect(fs.existsSync(attributionPath)).toBe(true);

      const licenseText = fs.readFileSync(licensePath, "utf8");
      expect(licenseText).toContain("MIT License");
      expect(licenseText).toContain(EXPECTED_COPYRIGHT[skillName]);
      expect(licenseText).toContain("Permission is hereby granted, free of charge");
      expect(licenseText).toContain('THE SOFTWARE IS PROVIDED "AS IS"');

      const attributionText = fs.readFileSync(attributionPath, "utf8");
      expect(attributionText).toContain(EXPECTED_COPYRIGHT[skillName]);
      for (const sha of EXPECTED_COMMIT_SHAS[skillName]) {
        expect(attributionText).toContain(sha);
      }

      const skillMdText = fs.readFileSync(skillMdPath, "utf8");
      expect(skillMdText).toContain("(LICENSE)");
      expect(skillMdText).toContain("(references/upstream-attribution.md)");
    }
  });

  it("proves each skill remains 100% self-contained and valid when copied alone to an isolated external directory", () => {
    for (const skillName of TARGET_SKILLS) {
      const isolatedRepo = path.join(tmpRoot, `standalone-${skillName}`);
      const isolatedSkillDir = path.join(isolatedRepo, "skills", skillName);
      const isolatedEvalDir = path.join(isolatedRepo, "evals", skillName);

      fs.mkdirSync(path.dirname(isolatedSkillDir), { recursive: true });
      fs.mkdirSync(isolatedEvalDir, { recursive: true });
      fs.cpSync(path.join(REPO_ROOT, "skills", skillName), isolatedSkillDir, { recursive: true });
      fs.copyFileSync(
        path.join(REPO_ROOT, "evals", skillName, "evals.json"),
        path.join(isolatedEvalDir, "evals.json"),
      );

      const result = validateSkills({
        repoRoot: isolatedRepo,
        strict: true,
      });
      expect(result.checkedSkills).toEqual([skillName]);
      expect(result.ok).toBe(true);
      expect(result.issues).toEqual([]);
    }
  });

  it("validates Tier 3 evals.json baseline coverage (positive, negative, and >= 5 boundary cases per skill)", () => {
    for (const skillName of TARGET_SKILLS) {
      const evalsPath = path.join(REPO_ROOT, "evals", skillName, "evals.json");
      const parsed = JSON.parse(fs.readFileSync(evalsPath, "utf8")) as {
        skill: string;
        version: string;
        cases: Array<{
          id: string;
          type: "positive" | "negative" | "boundary";
          expectedTrigger: boolean;
          assertions?: string[];
        }>;
      };

      expect(parsed.skill).toBe(skillName);
      expect(parsed.version).toBe("0.1.0");
      expect(parsed.cases.length).toBeGreaterThanOrEqual(11);

      const positives = parsed.cases.filter((c) => c.type === "positive" && c.expectedTrigger);
      const negatives = parsed.cases.filter((c) => c.type === "negative" && !c.expectedTrigger);
      const boundaries = parsed.cases.filter((c) => c.type === "boundary" && c.expectedTrigger);

      expect(positives.length).toBeGreaterThanOrEqual(3);
      expect(negatives.length).toBeGreaterThanOrEqual(3);
      expect(boundaries.length).toBeGreaterThanOrEqual(5);

      for (const c of [...positives, ...boundaries]) {
        expect(c.assertions && c.assertions.length > 0).toBe(true);
      }
    }
  });

  it("executes global & project-scope install, doctor, conflict refusal without partial writes, and clean uninstall in isolated HOME", () => {
    // 1. Conflict refusal & zero partial writes across hosts when one host has an unmanaged directory
    const conflictingPath = path.join(homeDir, ".gemini", "config", "skills", "grill-with-docs");
    fs.mkdirSync(conflictingPath, { recursive: true });
    fs.writeFileSync(path.join(conflictingPath, "SKILL.md"), "# user custom skill\n", "utf8");

    const blockedInstall = installSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: ["grill-with-docs"],
      allTargets: true,
    });
    expect(blockedInstall.hasConflicts).toBe(true);
    expect(fs.existsSync(path.join(homeDir, ".codex", "skills", "grill-with-docs"))).toBe(false);
    expect(fs.existsSync(path.join(homeDir, ".claude", "skills", "grill-with-docs"))).toBe(false);
    expect(fs.readFileSync(path.join(conflictingPath, "SKILL.md"), "utf8")).toBe(
      "# user custom skill\n",
    );

    // Clean up simulated user conflict before testing full 3-skill lifecycle
    fs.rmSync(conflictingPath, { recursive: true, force: true });

    // 2. Full global install across Codex, Claude Code, and Antigravity
    const globalInstall = installSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: [...TARGET_SKILLS],
      allTargets: true,
    });
    expect(globalInstall.hasConflicts).toBe(false);
    expect(globalInstall.actions).toHaveLength(9);
    expect(globalInstall.actions.every((a) => a.status === "linked")).toBe(true);

    const doctorAfterInstall = doctorSkills({ repoRoot: REPO_ROOT, homeDir });
    expect(doctorAfterInstall.hasIssues).toBe(false);
    expect(doctorAfterInstall.summary.linkedManaged).toBe(9);

    const globalUninstall = uninstallSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: [...TARGET_SKILLS],
      allTargets: true,
    });
    expect(globalUninstall.hasConflicts).toBe(false);
    expect(globalUninstall.actions).toHaveLength(9);
    expect(globalUninstall.actions.every((a) => a.status === "removed")).toBe(true);

    // 3. Project-scope install with shared-path deduplication (.agents/skills + .claude/skills)
    const projectInstall = installSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: [...TARGET_SKILLS],
      allTargets: true,
      scope: "project",
      projectDir,
    });
    expect(projectInstall.hasConflicts).toBe(false);
    expect(projectInstall.actions).toHaveLength(6);
    expect(
      projectInstall.actions.filter((a) => a.sharedTargets.includes("antigravity")),
    ).toHaveLength(3);

    const projectUninstall = uninstallSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: [...TARGET_SKILLS],
      allTargets: true,
      scope: "project",
      projectDir,
    });
    expect(projectUninstall.hasConflicts).toBe(false);
    expect(projectUninstall.actions).toHaveLength(6);
    expect(projectUninstall.actions.every((a) => a.status === "removed")).toBe(true);
  });

  it("supports pnpm '--' argument separator in CLI validate and version-sync commands", () => {
    const cliMain = path.join(REPO_ROOT, "dist", "cli", "main.js");
    if (!fs.existsSync(cliMain)) {
      return;
    }

    const validateOut = execFileSync(
      process.execPath,
      [cliMain, "validate", "--", "--strict", ...TARGET_SKILLS],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    expect(validateOut).toContain("校验完成 (strict)：共 3 个 Skill，0 个错误，0 个警告。");

    const versionSyncOut = execFileSync(
      process.execPath,
      [cliMain, "version-sync", "--", "--check", ...TARGET_SKILLS],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    expect(versionSyncOut).toContain("[up-to-date] brainstorming -> v0.1.0");
    expect(versionSyncOut).toContain("[up-to-date] grill-with-docs -> v0.1.0");
    expect(versionSyncOut).toContain("[up-to-date] to-prd -> v0.1.0");
  });
});
