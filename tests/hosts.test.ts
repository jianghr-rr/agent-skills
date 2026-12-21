import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseScope, resolveCommandTargets } from "../src/cli/commands.js";
import { listSkillDirNames } from "../src/core/discovery.js";
import {
  getHostAdapter,
  listHostAdapters,
  resolveTargetSkillsDir,
  resolveUniqueTargetDirs,
} from "../src/hosts/registry.js";

describe("multi-host registry and discovery", () => {
  let tmpRoot = "";
  let homeDir = "";
  let projectDir = "";
  let repoRoot = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skills-hosts-"));
    homeDir = path.join(tmpRoot, "home");
    projectDir = path.join(tmpRoot, "project");
    repoRoot = path.join(tmpRoot, "repo");
    fs.mkdirSync(homeDir, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    fs.mkdirSync(path.join(repoRoot, "skills"), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("registers all four hosts with expected global and project paths and capabilities", () => {
    const adapters = listHostAdapters();
    expect(adapters.map((a) => a.id)).toEqual(["codex", "claude", "antigravity", "agents"]);

    expect(resolveTargetSkillsDir("codex", { homeDir, scope: "global" })).toBe(
      path.join(homeDir, ".codex", "skills"),
    );
    expect(resolveTargetSkillsDir("claude", { homeDir, scope: "global" })).toBe(
      path.join(homeDir, ".claude", "skills"),
    );
    expect(resolveTargetSkillsDir("antigravity", { homeDir, scope: "global" })).toBe(
      path.join(homeDir, ".gemini", "config", "skills"),
    );
    expect(resolveTargetSkillsDir("agents", { homeDir, scope: "global" })).toBe(
      path.join(homeDir, ".agents", "skills"),
    );

    expect(resolveTargetSkillsDir("codex", { homeDir, scope: "project", projectDir })).toBe(
      path.join(projectDir, ".agents", "skills"),
    );
    expect(resolveTargetSkillsDir("claude", { homeDir, scope: "project", projectDir })).toBe(
      path.join(projectDir, ".claude", "skills"),
    );
    expect(resolveTargetSkillsDir("antigravity", { homeDir, scope: "project", projectDir })).toBe(
      path.join(projectDir, ".agents", "skills"),
    );

    const agy = getHostAdapter("antigravity");
    expect(agy.isPrimaryHost).toBe(true);
    expect(agy.isDefaultTarget).toBe(false);
    expect(agy.capabilities.supportsSymlink).toBe(true);
    expect(agy.capabilities.supportsSkillsJsonManifest).toBe(true);
    expect(agy.capabilities.supportsDisableModelInvocation).toBe("unverified");
  });

  it("deduplicates project-scope targets sharing .agents/skills and preserves sharedTargets metadata", () => {
    const deduped = resolveUniqueTargetDirs(["codex", "claude", "antigravity", "agents"], {
      homeDir,
      scope: "project",
      projectDir,
    });

    expect(deduped).toHaveLength(2);
    expect(deduped[0]).toMatchObject({
      target: "codex",
      sharedTargets: ["codex", "antigravity", "agents"],
      dir: path.join(projectDir, ".agents", "skills"),
    });
    expect(deduped[1]).toMatchObject({
      target: "claude",
      sharedTargets: ["claude"],
      dir: path.join(projectDir, ".claude", "skills"),
    });
  });

  it("resolves --all-targets to primary hosts only and rejects conflicting CLI flags", () => {
    expect(resolveCommandTargets()).toEqual(["codex", "claude"]);
    expect(resolveCommandTargets({ allTargets: true })).toEqual(["codex", "claude", "antigravity"]);
    expect(resolveCommandTargets({ rawTargets: ["antigravity,claude"] })).toEqual([
      "antigravity",
      "claude",
    ]);
    expect(() => resolveCommandTargets({ rawTargets: ["codex"], allTargets: true })).toThrow(
      /不能同时指定 --target 与 --all-targets/,
    );

    expect(parseScope()).toBe("global");
    expect(parseScope("project")).toBe("project");
    expect(() => parseScope("workspace")).toThrow(/不支持的作用域/);
  });

  it("discovers only deliverable skills with SKILL.md under skills/ and ignores repo-dev .agents/skills/", () => {
    fs.mkdirSync(path.join(repoRoot, "skills", "beta"), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, "skills", "beta", "SKILL.md"), "---\nname: beta\n---\n");
    fs.mkdirSync(path.join(repoRoot, "skills", "alpha"), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, "skills", "alpha", "SKILL.md"), "---\nname: alpha\n---\n");
    fs.mkdirSync(path.join(repoRoot, "skills", ".hidden"), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, "skills", ".hidden", "SKILL.md"), "---\n---\n");
    fs.mkdirSync(path.join(repoRoot, ".agents", "skills", "speckit-plan"), { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, ".agents", "skills", "speckit-plan", "SKILL.md"),
      "---\nname: speckit-plan\n---\n",
    );

    expect(listSkillDirNames(repoRoot)).toEqual(["alpha", "beta"]);
  });
});
