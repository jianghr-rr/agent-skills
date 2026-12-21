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

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FRONTEND_INIT_DIR = path.join(REPO_ROOT, "skills", "frontend-init");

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

describe("frontend-init v2 three-host compatibility & hygiene regression", () => {
  let tmpRoot = "";
  let homeDir = "";
  let projectDir = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fi-compat-"));
    homeDir = path.join(tmpRoot, "home");
    projectDir = path.join(tmpRoot, "demo-web-app");
    fs.mkdirSync(homeDir, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("satisfies v2 strict validation, version-sync, scaffold kind, and zero .gitkeep hygiene", () => {
    expect(findGitkeepFiles(FRONTEND_INIT_DIR)).toEqual([]);

    const skillMd = fs.readFileSync(path.join(FRONTEND_INIT_DIR, "SKILL.md"), "utf8");
    const baselineMd = fs.readFileSync(
      path.join(FRONTEND_INIT_DIR, "references", "baseline-v1.md"),
      "utf8",
    );
    expect(skillMd).not.toContain("@oryxjs");
    expect(baselineMd).not.toContain("@oryxjs");

    const listed = listSkills({ repoRoot: REPO_ROOT, homeDir, allTargets: true });
    const fi = listed.find((item) => item.name === "frontend-init");
    expect(fi).toBeDefined();
    expect(fi?.version).toBe("0.4.0");
    expect(fi?.kind).toBe("scaffold");
    expect(fi?.invocation).toBe("model-invoked");

    const strictValidation = validateSkills({
      repoRoot: REPO_ROOT,
      names: ["frontend-init"],
      strict: true,
    });
    expect(strictValidation.ok).toBe(true);
    expect(strictValidation.issues).toEqual([]);

    const versionCheck = syncSkillVersions({
      repoRoot: REPO_ROOT,
      names: ["frontend-init"],
      check: true,
    });
    expect(versionCheck.inSync).toBe(true);
  });

  it("installs, doctors, and uninstalls cleanly across Codex, Claude Code, and Antigravity (global and project scope)", () => {
    // 1. Global --all-targets
    const globalInstall = installSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: ["frontend-init"],
      allTargets: true,
    });
    expect(globalInstall.hasConflicts).toBe(false);
    expect(globalInstall.actions.map((a) => `${a.target}:${a.status}`)).toEqual([
      "codex:linked",
      "claude:linked",
      "antigravity:linked",
    ]);

    const globalDoctor = doctorSkills({ repoRoot: REPO_ROOT, homeDir });
    expect(globalDoctor.hasIssues).toBe(false);
    expect(globalDoctor.summary.linkedManaged).toBe(3);

    const globalUninstall = uninstallSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: ["frontend-init"],
      allTargets: true,
    });
    expect(globalUninstall.hasConflicts).toBe(false);
    expect(globalUninstall.actions.map((a) => a.status)).toEqual(["removed", "removed", "removed"]);

    // 2. Project-scope --all-targets with .agents/skills deduplication
    const projectInstall = installSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: ["frontend-init"],
      allTargets: true,
      scope: "project",
      projectDir,
    });
    expect(projectInstall.hasConflicts).toBe(false);
    expect(projectInstall.actions).toHaveLength(2);
    expect(projectInstall.actions[0]).toMatchObject({
      target: "codex",
      sharedTargets: ["codex", "antigravity"],
      status: "linked",
    });
    expect(projectInstall.actions[1]).toMatchObject({
      target: "claude",
      sharedTargets: ["claude"],
      status: "linked",
    });

    const projectUninstall = uninstallSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: ["frontend-init"],
      allTargets: true,
      scope: "project",
      projectDir,
    });
    expect(projectUninstall.hasConflicts).toBe(false);
    expect(projectUninstall.actions.map((a) => a.status)).toEqual(["removed", "removed"]);
  });
});
