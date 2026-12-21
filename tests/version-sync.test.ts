import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSkill, syncSkillVersions, validateSkills } from "../src/cli/commands.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("version-sync and Changesets hygiene", () => {
  let tmpRoot = "";
  let repoRoot = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skills-ver-"));
    repoRoot = path.join(tmpRoot, "repo");
    fs.mkdirSync(path.join(repoRoot, "skills"), { recursive: true });
    fs.mkdirSync(path.join(repoRoot, "evals"), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("detects drift in --check mode, previews in --dry-run, syncs SKILL.md and evals.json, and passes strict validate", () => {
    createSkill({ repoRoot, name: "demo-ver" });
    const pkgPath = path.join(repoRoot, "skills", "demo-ver", "package.json");
    const evalsPath = path.join(repoRoot, "evals", "demo-ver", "evals.json");

    // Simulate Changesets bumping package.json from 0.1.0 -> 0.2.0
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version: string };
    pkg.version = "0.2.0";
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

    // 1. Check mode detects drift without writing
    const checkRes = syncSkillVersions({ repoRoot, check: true });
    expect(checkRes.inSync).toBe(false);
    expect(checkRes.actions[0]).toMatchObject({
      skill: "demo-ver",
      version: "0.2.0",
      status: "out-of-sync",
      skillMdChanged: true,
      evalsChanged: true,
    });

    // 2. Dry-run previews without modifying files
    const dryRes = syncSkillVersions({ repoRoot, dryRun: true });
    expect(dryRes.actions[0]?.status).toBe("would-update");
    expect((JSON.parse(fs.readFileSync(evalsPath, "utf8")) as { version: string }).version).toBe(
      "0.1.0",
    );

    // 3. Real sync updates both SKILL.md metadata.version and evals.json version
    const syncRes = syncSkillVersions({ repoRoot });
    expect(syncRes.inSync).toBe(true);
    expect(syncRes.actions[0]).toMatchObject({
      skill: "demo-ver",
      version: "0.2.0",
      status: "updated",
      skillMdChanged: true,
      evalsChanged: true,
    });

    // 4. Strict validation passes immediately with zero errors and zero warnings
    const strictVal = validateSkills({ repoRoot, strict: true });
    expect(strictVal.ok).toBe(true);
    expect(strictVal.issues).toHaveLength(0);

    // 5. Idempotent second run reports up-to-date
    const secondRes = syncSkillVersions({ repoRoot });
    expect(secondRes.actions[0]?.status).toBe("up-to-date");
  });

  it("supports --no-sync-evals, backfills missing metadata object, and rejects invalid package.json", () => {
    createSkill({ repoRoot, name: "no-meta" });
    const skillDir = path.join(repoRoot, "skills", "no-meta");
    const evalsPath = path.join(repoRoot, "evals", "no-meta", "evals.json");

    fs.writeFileSync(
      path.join(skillDir, "SKILL.md"),
      [
        "---",
        "name: no-meta",
        'description: "Skill without initial metadata block for version sync backfill testing."',
        "---",
        "",
        "# no-meta",
        "",
        "Read [guide](references/guide.md).",
        "",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(skillDir, "package.json"),
      JSON.stringify({ name: "@local-skill/no-meta", version: "1.2.3", private: true }, null, 2),
      "utf8",
    );

    const res = syncSkillVersions({ repoRoot, names: ["no-meta"], syncEvals: false });
    expect(res.actions[0]).toMatchObject({
      skill: "no-meta",
      version: "1.2.3",
      status: "updated",
      skillMdChanged: true,
      evalsChanged: false,
    });
    expect((JSON.parse(fs.readFileSync(evalsPath, "utf8")) as { version: string }).version).toBe(
      "0.1.0",
    );
    expect(fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8")).toContain("1.2.3");

    // Invalid semver in package.json throws
    fs.writeFileSync(
      path.join(skillDir, "package.json"),
      JSON.stringify({ name: "@local-skill/no-meta", version: "not-a-semver" }),
      "utf8",
    );
    expect(() => syncSkillVersions({ repoRoot, names: ["no-meta"] })).toThrow(/package\.json 无效/);
  });

  it("keeps real repository versions synchronized and legacy frontend-init changesets cleaned", () => {
    const changesetEntries = fs
      .readdirSync(path.join(REPO_ROOT, ".changeset"))
      .filter((name) => name.endsWith(".md") && name !== "README.md");
    expect(changesetEntries).toEqual([]);

    const checkRes = syncSkillVersions({ repoRoot: REPO_ROOT, check: true });
    expect(checkRes.inSync).toBe(true);
  });
});
