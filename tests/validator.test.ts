import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSkill } from "../src/cli/commands.js";
import { validateSkillRepository } from "../src/validators/skill-validator.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(from, to);
    } else {
      fs.copyFileSync(from, to);
    }
  }
}

describe("tier-1 skill validator", () => {
  let tmpRoot = "";
  let repoRoot = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skills-validate-"));
    repoRoot = path.join(tmpRoot, "repo");
    fs.mkdirSync(path.join(repoRoot, "skills"), { recursive: true });
    fs.mkdirSync(path.join(repoRoot, "evals"), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("passes valid-skill fixture with zero errors and zero warnings", () => {
    copyDir(
      path.join(REPO_ROOT, "fixtures", "valid-skill"),
      path.join(repoRoot, "skills", "valid-skill"),
    );
    copyDir(
      path.join(REPO_ROOT, "fixtures", "valid-skill-evals"),
      path.join(repoRoot, "evals", "valid-skill"),
    );

    const res = validateSkillRepository({ repoRoot });
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(0);
  });

  it("blocks evals inside runtime skill dir, raw ts scripts, unsafe shell, bare imports, abs paths, and secrets", () => {
    createSkill({ repoRoot, name: "unsafe-skill" });
    const dir = path.join(repoRoot, "skills", "unsafe-skill");

    fs.mkdirSync(path.join(dir, "evals"), { recursive: true });
    fs.writeFileSync(path.join(dir, "evals", "evals.json"), "{}", "utf8");

    fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(dir, "scripts", "helper.ts"), "export const x = 1;\n", "utf8");
    fs.writeFileSync(
      path.join(dir, "scripts", "runner.mjs"),
      [
        'import { spawn } from "node:child_process";',
        'import lodash from "lodash";',
        'import escapeMod from "../../../src/index.js";',
        'export function run() { return spawn("ls", [], { shell: true, lodash, escapeMod }); }',
      ].join("\n"),
      "utf8",
    );

    // Construct fake token dynamically so this test file itself never trips secret scanners
    const fakeToken = ["ghp", "_", "A".repeat(40)].join("");
    const sampleAbsPath = ["/", "Users", "/", "alice", "/", "secret.txt"].join("");
    fs.writeFileSync(
      path.join(dir, "references", "notes.md"),
      `Absolute path: ${sampleAbsPath}\nToken: ${fakeToken}\nBroken: [nope](missing.md)\n`,
      "utf8",
    );

    const res = validateSkillRepository({ repoRoot, names: ["unsafe-skill"] });
    expect(res.ok).toBe(false);
    const rules = new Set(res.issues.map((item) => item.rule));
    expect(rules.has("no-evals-in-runtime")).toBe(true);
    expect(rules.has("script-no-raw-ts")).toBe(true);
    expect(rules.has("unsafe-shell")).toBe(true);
    expect(rules.has("script-portability")).toBe(true);
    expect(rules.has("portability-no-abs-path")).toBe(true);
    expect(rules.has("secret-scan")).toBe(true);
    expect(rules.has("link-exists")).toBe(true);
  });

  it("warns on bloated SKILL.md, XML tags, short description, and validates evals positive/negative coverage", () => {
    createSkill({ repoRoot, name: "warn-skill" });
    const dir = path.join(repoRoot, "skills", "warn-skill");
    const longBody = Array.from({ length: 520 }, (_, i) => `Line ${i + 1}`).join("\n");

    fs.writeFileSync(
      path.join(dir, "SKILL.md"),
      `---\nname: warn-skill\ndescription: "<tag>short</tag>"\nmetadata:\n  version: "0.1.0"\n---\n\n${longBody}\n`,
      "utf8",
    );
    fs.writeFileSync(
      path.join(repoRoot, "evals", "warn-skill", "evals.json"),
      JSON.stringify({
        skill: "warn-skill",
        version: "0.1.0",
        cases: [
          { id: "p1", type: "positive", prompt: "do it", expectedTrigger: true },
          { id: "p2", type: "positive", prompt: "do it again", expectedTrigger: true },
        ],
      }),
      "utf8",
    );

    const res = validateSkillRepository({ repoRoot, names: ["warn-skill"] });
    expect(res.ok).toBe(false);
    const rules = new Set(res.issues.map((item) => item.rule));
    expect(rules.has("frontmatter-no-xml")).toBe(true);
    expect(rules.has("description-quality")).toBe(true);
    expect(rules.has("skill-md-size")).toBe(true);
    expect(rules.has("evals-schema")).toBe(true);
  });
});
