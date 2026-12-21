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

  it("scans all non-binary text files (.conf/.ts/.vue), skips binaries, catches orphan dirs, internal symlinks, assets/scripts, runtime deps, host syntax, and enforces --strict", () => {
    // 1. Orphan directory lacking SKILL.md must be caught during full validation
    fs.mkdirSync(path.join(repoRoot, "skills", "orphan-dir"), { recursive: true });

    // 2. Skill with non-standard text extensions, internal symlink, assets/scripts bug, runtime deps, and host syntax
    createSkill({ repoRoot, name: "deep-scan" });
    const dir = path.join(repoRoot, "skills", "deep-scan");

    fs.mkdirSync(path.join(dir, "assets", "shared", "scripts"), { recursive: true });
    fs.mkdirSync(path.join(dir, "adapters", "web", "template"), { recursive: true });

    const sampleAbsPath = ["/", "Users", "/", "bob", "/", "nginx.conf"].join("");
    const fakeKey = ["AKIA", "0123456789ABCDEF"].join("");
    fs.writeFileSync(path.join(dir, "assets", "baota.conf"), `root ${sampleAbsPath};\n`, "utf8");
    fs.writeFileSync(
      path.join(dir, "adapters", "web", "template", "App.vue"),
      `<template>{{ "${fakeKey}" }}</template>\n`,
      "utf8",
    );
    // Binary file containing NUL bytes must be skipped safely
    fs.writeFileSync(path.join(dir, "assets", "logo.bin"), Buffer.from([0x00, 0x01, 0x02, 0x03]));
    // Unsafe script nested under assets/shared/scripts/
    fs.writeFileSync(
      path.join(dir, "assets", "shared", "scripts", "nested.mjs"),
      'import { execFile } from "node:child_process";\nexecFile("ls", [], { shell: true });\n',
      "utf8",
    );
    // Internal symlink must be rejected
    const externalFile = path.join(tmpRoot, "outside.txt");
    fs.writeFileSync(externalFile, "external", "utf8");
    fs.symlinkSync(externalFile, path.join(dir, "assets", "bad-link.txt"), "file");

    // Non-empty runtime dependencies must be rejected
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(
        {
          name: "@local-skill/deep-scan",
          version: "0.1.0",
          private: true,
          dependencies: { lodash: "^4.17.21" },
        },
        null,
        2,
      ),
      "utf8",
    );

    // Claude variable + Codex invocation in SKILL.md body
    fs.appendFileSync(
      path.join(dir, "SKILL.md"),
      `\nRun \`\${CLAUDE_SKILL_DIR}/scripts/run.mjs\` or invoke $deep-scan.\n`,
      "utf8",
    );

    const fullRes = validateSkillRepository({ repoRoot });
    expect(fullRes.ok).toBe(false);
    expect(
      fullRes.issues.some((i) => i.skill === "orphan-dir" && i.rule === "skill-md-exists"),
    ).toBe(true);

    const deepIssues = fullRes.issues.filter((i) => i.skill === "deep-scan");
    expect(
      deepIssues.some(
        (i) => i.rule === "portability-no-abs-path" && i.file?.endsWith("baota.conf"),
      ),
    ).toBe(true);
    expect(deepIssues.some((i) => i.rule === "secret-scan" && i.file?.endsWith("App.vue"))).toBe(
      true,
    );
    expect(
      deepIssues.some((i) => i.rule === "unsafe-shell" && i.file?.endsWith("nested.mjs")),
    ).toBe(true);
    expect(deepIssues.some((i) => i.rule === "portability-no-internal-symlink")).toBe(true);
    expect(deepIssues.some((i) => i.rule === "decoupled-runtime-deps")).toBe(true);
    expect(
      deepIssues.some((i) => i.rule === "portability-no-host-syntax" && i.severity === "error"),
    ).toBe(true);
    expect(
      deepIssues.some((i) => i.rule === "portability-no-host-syntax" && i.severity === "warning"),
    ).toBe(true);

    // 3. Antigravity disable-slash-command allowed + --strict fails on warning-only skill
    createSkill({ repoRoot, name: "strict-warn" });
    const strictDir = path.join(repoRoot, "skills", "strict-warn");
    fs.writeFileSync(
      path.join(strictDir, "SKILL.md"),
      [
        "---",
        "name: strict-warn",
        'description: "Too short"',
        "disable-slash-command: true",
        "metadata:",
        '  version: "0.1.0"',
        "---",
        "",
        "# strict-warn",
        "",
        "Read [guide](references/guide.md).",
        "",
      ].join("\n"),
      "utf8",
    );

    const normalRes = validateSkillRepository({ repoRoot, names: ["strict-warn"] });
    expect(normalRes.ok).toBe(true);
    expect(normalRes.issues.some((i) => i.severity === "warning")).toBe(true);

    const strictRes = validateSkillRepository({
      repoRoot,
      names: ["strict-warn"],
      strict: true,
    });
    expect(strictRes.strict).toBe(true);
    expect(strictRes.ok).toBe(false);
  });
});
