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
import { parseFrontmatter } from "../src/lib/frontmatter.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOGGING_SKILL_DIR = path.join(REPO_ROOT, "skills", "logging");
const LOGGING_EVALS_PATH = path.join(REPO_ROOT, "evals", "logging", "evals.json");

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

interface AdapterEntry {
  id: string;
  displayName: string;
  priority: string;
  status: "verified-contract" | "planned";
  doc?: string;
  plannedFeature?: string;
}

interface AdapterRegistry {
  schemaVersion: string;
  fallbackPolicy: string;
  dimensions: Record<"languages" | "collectors" | "storage" | "platforms", AdapterEntry[]>;
}

describe("logging skill v0.2.0 three-host compatibility, contracts & hygiene regression", () => {
  let tmpRoot = "";
  let homeDir = "";
  let projectDir = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "logging-compat-"));
    homeDir = path.join(tmpRoot, "home");
    projectDir = path.join(tmpRoot, "demo-service");
    fs.mkdirSync(homeDir, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("satisfies strict validation, version-sync, guidance kind, concise SKILL.md, scripts hygiene, and zero empty/gitkeep", () => {
    expect(findGitkeepFiles(LOGGING_SKILL_DIR)).toEqual([]);
    expect(findEmptyDirectories(LOGGING_SKILL_DIR)).toEqual([]);

    const skillMdRaw = fs.readFileSync(path.join(LOGGING_SKILL_DIR, "SKILL.md"), "utf8");
    const { body } = parseFrontmatter(skillMdRaw);
    const bodyLines = body.split(/\r?\n/).length;
    expect(bodyLines).toBeLessThanOrEqual(260);

    for (const scriptName of [
      "audit-project.mjs",
      "validate-log-sample.mjs",
      "validate-stack-config.mjs",
    ]) {
      const scriptPath = path.join(LOGGING_SKILL_DIR, "scripts", scriptName);
      expect(fs.existsSync(scriptPath)).toBe(true);
      const source = fs.readFileSync(scriptPath, "utf8");
      expect(source).not.toMatch(/\bshell\s*:\s*true\b/);
    }

    const listed = listSkills({ repoRoot: REPO_ROOT, homeDir, allTargets: true });
    const logging = listed.find((item) => item.name === "logging");
    expect(logging).toBeDefined();
    expect(logging?.version).toBe("0.2.0");
    expect(logging?.kind).toBe("guidance");
    expect(logging?.invocation).toBe("model-invoked");

    const strictValidation = validateSkills({
      repoRoot: REPO_ROOT,
      names: ["logging"],
      strict: true,
    });
    expect(strictValidation.ok).toBe(true);
    expect(strictValidation.issues).toEqual([]);

    const versionCheck = syncSkillVersions({
      repoRoot: REPO_ROOT,
      names: ["logging"],
      check: true,
    });
    expect(versionCheck.inSync).toBe(true);
  });

  it("validates four-dimension adapters/registry.json contract (5 P0 verified) and evals/logging/evals.json distribution", () => {
    const registryPath = path.join(LOGGING_SKILL_DIR, "adapters", "registry.json");
    const registry = JSON.parse(fs.readFileSync(registryPath, "utf8")) as AdapterRegistry;

    expect(registry.schemaVersion).toBe("1.0.0");
    expect(registry.fallbackPolicy.length).toBeGreaterThan(20);
    expect(Object.keys(registry.dimensions).sort()).toEqual([
      "collectors",
      "languages",
      "platforms",
      "storage",
    ]);

    const verifiedIds: string[] = [];
    for (const entries of Object.values(registry.dimensions)) {
      const seenIds = new Set<string>();
      for (const entry of entries) {
        expect(seenIds.has(entry.id)).toBe(false);
        seenIds.add(entry.id);
        if (entry.status === "verified-contract") {
          verifiedIds.push(entry.id);
          expect(entry.doc).toBeTruthy();
          const resolvedDoc = path.resolve(LOGGING_SKILL_DIR, entry.doc ?? "");
          expect(fs.existsSync(resolvedDoc)).toBe(true);
        } else {
          expect(entry.status).toBe("planned");
          expect(entry.plannedFeature).toBeTruthy();
          expect(entry.doc).toBeUndefined();
        }
      }
    }
    expect(verifiedIds.sort()).toEqual([
      "docker-compose",
      "grafana-alloy",
      "grafana-loki",
      "local-docker-jq",
      "nodejs-typescript",
    ]);

    const evals = JSON.parse(fs.readFileSync(LOGGING_EVALS_PATH, "utf8")) as {
      skill: string;
      version: string;
      cases: Array<{
        id: string;
        type: "positive" | "negative" | "boundary";
        expectedTrigger: boolean;
      }>;
    };
    expect(evals.skill).toBe("logging");
    expect(evals.version).toBe("0.2.0");
    expect(evals.cases.length).toBeGreaterThanOrEqual(20);
    expect(
      evals.cases.filter((c) => c.type === "positive" && c.expectedTrigger).length,
    ).toBeGreaterThanOrEqual(11);
    expect(
      evals.cases.filter((c) => c.type === "negative" && !c.expectedTrigger).length,
    ).toBeGreaterThanOrEqual(4);
    expect(evals.cases.filter((c) => c.type === "boundary").length).toBeGreaterThanOrEqual(4);
  });

  it("installs, doctors, and uninstalls cleanly across Codex, Claude Code, and Antigravity (global and project scope)", () => {
    const globalInstall = installSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: ["logging"],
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
      names: ["logging"],
      allTargets: true,
    });
    expect(globalUninstall.hasConflicts).toBe(false);
    expect(globalUninstall.actions.map((a) => a.status)).toEqual(["removed", "removed", "removed"]);

    const projectInstall = installSkills({
      repoRoot: REPO_ROOT,
      homeDir,
      names: ["logging"],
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
      names: ["logging"],
      allTargets: true,
      scope: "project",
      projectDir,
    });
    expect(projectUninstall.hasConflicts).toBe(false);
    expect(projectUninstall.actions.map((a) => a.status)).toEqual(["removed", "removed"]);
  });
});
