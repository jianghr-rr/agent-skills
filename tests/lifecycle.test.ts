import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createSkill,
  doctorSkills,
  installSkills,
  listSkills,
  parseTargets,
  uninstallSkills,
  validateSkills,
} from "../src/cli/commands.js";

describe("skill lifecycle CLI (isolated sandbox)", () => {
  let tmpRoot = "";
  let repoRoot = "";
  let homeDir = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skills-test-"));
    repoRoot = path.join(tmpRoot, "repo");
    homeDir = path.join(tmpRoot, "home");
    fs.mkdirSync(path.join(repoRoot, "skills"), { recursive: true });
    fs.mkdirSync(homeDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("parses targets and rejects unsupported values", () => {
    expect(parseTargets()).toEqual(["codex", "claude"]);
    expect(parseTargets(["codex,agents", "codex"])).toEqual(["codex", "agents"]);
    expect(() => parseTargets(["unknown-agent"])).toThrow(/不支持的安装目标/);
  });

  it("creates model-invoked and user-invoked skills with separated evals and dry-run safety", () => {
    const dry = createSkill({
      repoRoot,
      homeDir,
      name: "demo-dry",
      dryRun: true,
    });
    expect(dry.dryRun).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, "skills", "demo-dry"))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, "evals", "demo-dry"))).toBe(false);

    const created = createSkill({
      repoRoot,
      homeDir,
      name: "demo-manual",
      userInvoked: true,
      description: "Run manual workflow safely.",
    });
    expect(created.userInvoked).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, "skills", "demo-manual", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, "skills", "demo-manual", "package.json"))).toBe(true);
    expect(
      fs.existsSync(path.join(repoRoot, "skills", "demo-manual", "agents", "openai.yaml")),
    ).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, "evals", "demo-manual", "evals.json"))).toBe(true);

    const validation = validateSkills({ repoRoot, homeDir });
    expect(validation.ok).toBe(true);
    expect(validation.issues).toHaveLength(0);

    expect(() => createSkill({ repoRoot, homeDir, name: "demo-manual" })).toThrow(/拒绝覆盖/);
    expect(() => createSkill({ repoRoot, homeDir, name: "../escape" })).toThrow();
    expect(() => createSkill({ repoRoot, homeDir, name: "bad--name" })).toThrow();
  });

  it("installs idempotently, respects dry-run, defaults to codex+claude, and supports agents", () => {
    createSkill({ repoRoot, homeDir, name: "alpha" });

    const dryRun = installSkills({ repoRoot, homeDir, names: ["alpha"], dryRun: true });
    expect(dryRun.hasConflicts).toBe(false);
    expect(dryRun.actions.map((a) => `${a.target}:${a.status}`)).toEqual([
      "codex:would-link",
      "claude:would-link",
    ]);
    expect(fs.existsSync(path.join(homeDir, ".codex", "skills", "alpha"))).toBe(false);

    const first = installSkills({ repoRoot, homeDir, all: true });
    expect(first.hasConflicts).toBe(false);
    expect(first.actions.map((a) => `${a.target}:${a.status}`)).toEqual([
      "codex:linked",
      "claude:linked",
    ]);

    const second = installSkills({ repoRoot, homeDir, all: true });
    expect(second.hasConflicts).toBe(false);
    expect(second.actions.map((a) => `${a.target}:${a.status}`)).toEqual([
      "codex:already-linked",
      "claude:already-linked",
    ]);

    const third = installSkills({ repoRoot, homeDir, names: ["alpha"], targets: ["agents"] });
    expect(third.hasConflicts).toBe(false);
    expect(third.actions[0]?.status).toBe("linked");

    const listed = listSkills({ repoRoot, homeDir, targets: ["codex", "claude", "agents"] });
    expect(listed).toEqual([
      {
        name: "alpha",
        version: "0.1.0",
        invocation: "model-invoked",
        targets: {
          codex: "linked-managed",
          claude: "linked-managed",
          agents: "linked-managed",
        },
      },
    ]);
  });

  it("never exposes repo-dev .agents/skills/ entries during install", () => {
    const devSkillDir = path.join(repoRoot, ".agents", "skills", "speckit-specify");
    fs.mkdirSync(devSkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(devSkillDir, "SKILL.md"),
      "---\nname: speckit-specify\ndescription: internal\n---\n",
      "utf8",
    );

    expect(() => installSkills({ repoRoot, homeDir, names: ["speckit-specify"] })).toThrow(
      /未在 skills\/ 中找到 Skill/,
    );

    const res = installSkills({ repoRoot, homeDir, all: true });
    expect(res.actions).toHaveLength(0);
  });

  it("refuses to overwrite real directories or external symlinks and protects them on uninstall", () => {
    createSkill({ repoRoot, homeDir, name: "protected-dir" });
    createSkill({ repoRoot, homeDir, name: "protected-link" });

    const codexDir = path.join(homeDir, ".codex", "skills");
    const claudeDir = path.join(homeDir, ".claude", "skills");
    fs.mkdirSync(codexDir, { recursive: true });
    fs.mkdirSync(claudeDir, { recursive: true });

    const realSkillDir = path.join(codexDir, "protected-dir");
    fs.mkdirSync(realSkillDir, { recursive: true });
    fs.writeFileSync(path.join(realSkillDir, "USER_NOTE.md"), "keep me", "utf8");

    const externalRepoDir = path.join(tmpRoot, "external-repo", "protected-link");
    fs.mkdirSync(externalRepoDir, { recursive: true });
    fs.symlinkSync(externalRepoDir, path.join(claudeDir, "protected-link"), "dir");

    const installRes = installSkills({
      repoRoot,
      homeDir,
      names: ["protected-dir", "protected-link"],
    });
    expect(installRes.hasConflicts).toBe(true);
    expect(fs.readFileSync(path.join(realSkillDir, "USER_NOTE.md"), "utf8")).toBe("keep me");
    expect(fs.readlinkSync(path.join(claudeDir, "protected-link"))).toBe(externalRepoDir);

    const uninstallRes = uninstallSkills({
      repoRoot,
      homeDir,
      names: ["protected-dir", "protected-link"],
      targets: ["codex", "claude"],
    });
    expect(uninstallRes.hasConflicts).toBe(true);
    expect(
      uninstallRes.actions.find((a) => a.skill === "protected-dir" && a.target === "claude")
        ?.status,
    ).toBe("removed");
    expect(
      uninstallRes.actions.find((a) => a.skill === "protected-dir" && a.target === "codex")?.status,
    ).toBe("skipped-protected");
    expect(
      uninstallRes.actions.find((a) => a.skill === "protected-link" && a.target === "claude")
        ?.status,
    ).toBe("skipped-protected");
    expect(fs.existsSync(path.join(realSkillDir, "USER_NOTE.md"))).toBe(true);
    expect(fs.readlinkSync(path.join(claudeDir, "protected-link"))).toBe(externalRepoDir);
    expect(fs.existsSync(path.join(claudeDir, "protected-dir"))).toBe(false);
  });

  it("classifies stale-managed vs broken-external links and detects cross-target issues in doctor", () => {
    createSkill({ repoRoot, homeDir, name: "active-skill" });
    installSkills({ repoRoot, homeDir, names: ["active-skill"], targets: ["codex"] });

    const codexDir = path.join(homeDir, ".codex", "skills");
    const claudeDir = path.join(homeDir, ".claude", "skills");
    const agentsDir = path.join(homeDir, ".agents", "skills");
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.mkdirSync(agentsDir, { recursive: true });

    const deletedManagedTarget = path.join(repoRoot, "skills", "retired-skill");
    fs.symlinkSync(deletedManagedTarget, path.join(codexDir, "retired-skill"), "dir");

    const brokenExtTarget = path.join(tmpRoot, "missing-external", "gone-skill");
    fs.symlinkSync(brokenExtTarget, path.join(claudeDir, "gone-skill"), "dir");

    fs.mkdirSync(path.join(agentsDir, "dup-skill"), { recursive: true });
    fs.mkdirSync(path.join(claudeDir, "dup-skill"), { recursive: true });

    fs.mkdirSync(path.join(codexDir, "mixed-skill"), { recursive: true });
    const otherReal = path.join(tmpRoot, "other", "mixed-skill");
    fs.mkdirSync(otherReal, { recursive: true });
    fs.symlinkSync(otherReal, path.join(claudeDir, "mixed-skill"), "dir");

    const report = doctorSkills({ repoRoot, homeDir });
    expect(report.summary).toEqual({
      linkedManaged: 1,
      staleManaged: 1,
      brokenExternal: 1,
      externalSymlinks: 1,
      realDirs: 3,
    });
    expect(report.crossTargetIssues).toEqual([
      expect.objectContaining({ name: "dup-skill", kind: "duplicate-copy" }),
      expect.objectContaining({ name: "mixed-skill", kind: "shape-mismatch" }),
    ]);

    const dryClean = uninstallSkills({
      repoRoot,
      homeDir,
      all: true,
      targets: ["codex", "claude"],
      dryRun: true,
    });
    expect(
      dryClean.actions.find((a) => a.skill === "retired-skill" && a.target === "codex")?.status,
    ).toBe("would-remove-stale");

    const clean = uninstallSkills({
      repoRoot,
      homeDir,
      all: true,
      targets: ["codex", "claude"],
    });
    expect(
      clean.actions.find((a) => a.skill === "retired-skill" && a.target === "codex")?.status,
    ).toBe("removed-stale");
    expect(fs.lstatSync(path.join(claudeDir, "gone-skill")).isSymbolicLink()).toBe(true);
  });

  it("validates invocation sync, version sync, devDependencies ban, and relative links", () => {
    createSkill({ repoRoot, homeDir, name: "bad-skill", userInvoked: true });
    const dir = path.join(repoRoot, "skills", "bad-skill");

    fs.writeFileSync(
      path.join(dir, "agents", "openai.yaml"),
      'interface:\n  display_name: "bad-skill"\npolicy:\n  allow_implicit_invocation: true\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(
        {
          name: "@local-skill/bad-skill",
          version: "0.2.0",
          private: true,
          devDependencies: { typescript: "^7.0.0" },
        },
        null,
        2,
      ),
      "utf8",
    );
    fs.appendFileSync(
      path.join(dir, "SKILL.md"),
      "\nSee [missing](references/missing.md) and [outside](../../README.md).\n",
      "utf8",
    );

    const res = validateSkills({ repoRoot, homeDir, names: ["bad-skill"] });
    expect(res.ok).toBe(false);
    const rules = new Set(res.issues.map((item) => item.rule));
    expect(rules.has("invocation-sync")).toBe(true);
    expect(rules.has("version-sync")).toBe(true);
    expect(rules.has("decoupled-dev-deps")).toBe(true);
    expect(rules.has("link-exists")).toBe(true);
    expect(rules.has("portability-escape")).toBe(true);
  });

  it("installs, lists, doctors, protects, and uninstalls Antigravity global skills and supports --all-targets", () => {
    createSkill({ repoRoot, homeDir, name: "tri-skill" });

    const allRes = installSkills({ repoRoot, homeDir, names: ["tri-skill"], allTargets: true });
    expect(allRes.scope).toBe("global");
    expect(allRes.hasConflicts).toBe(false);
    expect(allRes.actions.map((a) => `${a.target}:${a.status}`)).toEqual([
      "codex:linked",
      "claude:linked",
      "antigravity:linked",
    ]);

    const agyLink = path.join(homeDir, ".gemini", "config", "skills", "tri-skill");
    expect(fs.lstatSync(agyLink).isSymbolicLink()).toBe(true);
    // --all-targets targets primary hosts only and must not pollute ~/.agents/skills
    expect(fs.existsSync(path.join(homeDir, ".agents", "skills", "tri-skill"))).toBe(false);

    const listed = listSkills({ repoRoot, homeDir, allTargets: true });
    expect(listed[0]?.targets).toEqual({
      codex: "linked-managed",
      claude: "linked-managed",
      antigravity: "linked-managed",
    });

    const report = doctorSkills({ repoRoot, homeDir });
    expect(report.targets).toEqual(["codex", "claude", "antigravity", "agents"]);
    expect(report.summary.linkedManaged).toBe(3);

    // Real user directory in ~/.gemini/config/skills/ must be protected on install and uninstall
    createSkill({ repoRoot, homeDir, name: "user-agy-dir" });
    const realAgyDir = path.join(homeDir, ".gemini", "config", "skills", "user-agy-dir");
    fs.mkdirSync(realAgyDir, { recursive: true });
    fs.writeFileSync(path.join(realAgyDir, "KEEP.md"), "safe", "utf8");

    const conflictInstall = installSkills({
      repoRoot,
      homeDir,
      names: ["user-agy-dir"],
      targets: ["antigravity"],
    });
    expect(conflictInstall.hasConflicts).toBe(true);
    expect(conflictInstall.actions[0]?.status).toBe("conflict");

    const uninstallRes = uninstallSkills({
      repoRoot,
      homeDir,
      names: ["tri-skill", "user-agy-dir"],
      targets: ["antigravity"],
    });
    expect(uninstallRes.hasConflicts).toBe(true);
    expect(uninstallRes.actions.find((a) => a.skill === "tri-skill")?.status).toBe("removed");
    expect(uninstallRes.actions.find((a) => a.skill === "user-agy-dir")?.status).toBe(
      "skipped-protected",
    );
    expect(fs.existsSync(path.join(realAgyDir, "KEEP.md"))).toBe(true);
    expect(fs.existsSync(agyLink)).toBe(false);
  });

  it("supports project-scope install/list/doctor/uninstall with shared-path deduplication and repo self-guard", () => {
    createSkill({ repoRoot, homeDir, name: "proj-skill" });
    const projectDir = path.join(tmpRoot, "sample-app");
    fs.mkdirSync(projectDir, { recursive: true });

    const installRes = installSkills({
      repoRoot,
      homeDir,
      names: ["proj-skill"],
      allTargets: true,
      scope: "project",
      projectDir,
    });
    expect(installRes.scope).toBe("project");
    expect(installRes.hasConflicts).toBe(false);
    // codex + antigravity share <project>/.agents/skills -> deduplicated to 2 physical actions
    expect(installRes.actions).toHaveLength(2);
    expect(installRes.actions[0]).toMatchObject({
      target: "codex",
      sharedTargets: ["codex", "antigravity"],
      status: "linked",
      entryPath: path.join(projectDir, ".agents", "skills", "proj-skill"),
    });
    expect(installRes.actions[1]).toMatchObject({
      target: "claude",
      sharedTargets: ["claude"],
      status: "linked",
      entryPath: path.join(projectDir, ".claude", "skills", "proj-skill"),
    });

    const listed = listSkills({
      repoRoot,
      homeDir,
      allTargets: true,
      scope: "project",
      projectDir,
    });
    expect(listed[0]?.targets).toEqual({
      codex: "linked-managed",
      claude: "linked-managed",
      antigravity: "linked-managed",
    });

    const doctorRes = doctorSkills({ repoRoot, homeDir, scope: "project", projectDir });
    expect(doctorRes.scope).toBe("project");
    expect(doctorRes.summary.linkedManaged).toBe(2);
    expect(doctorRes.crossTargetIssues).toHaveLength(0);

    const uninstallRes = uninstallSkills({
      repoRoot,
      homeDir,
      names: ["proj-skill"],
      allTargets: true,
      scope: "project",
      projectDir,
    });
    expect(uninstallRes.hasConflicts).toBe(false);
    expect(uninstallRes.actions.map((a) => a.status)).toEqual(["removed", "removed"]);

    // Guardrails: reject --project with global scope, non-existent projectDir, and management repoRoot
    expect(() =>
      installSkills({
        repoRoot,
        homeDir,
        names: ["proj-skill"],
        scope: "global",
        projectDir,
      }),
    ).toThrow(/--project 仅适用于 --scope project/);

    expect(() =>
      installSkills({
        repoRoot,
        homeDir,
        names: ["proj-skill"],
        scope: "project",
        projectDir: path.join(tmpRoot, "does-not-exist"),
      }),
    ).toThrow(/项目目录不存在/);

    expect(() =>
      installSkills({
        repoRoot,
        homeDir,
        names: ["proj-skill"],
        scope: "project",
        projectDir: repoRoot,
      }),
    ).toThrow(/禁止对管理仓库自身执行项目级安装\/卸载/);
  });
});
