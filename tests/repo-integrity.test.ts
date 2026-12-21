import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { checkRepoIntegrity } from "../scripts/check-repo-integrity.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("repository integrity & CI workflow guards", () => {
  let tmpRoot = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skills-integrity-"));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("passes on the real repository (docs links, Spec Kit SHA-256 manifests, and non-skills secrets)", () => {
    const report = checkRepoIntegrity(REPO_ROOT);
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.checkedMarkdownFiles).toBeGreaterThan(0);
    expect(report.checkedManifestFiles).toBeGreaterThanOrEqual(20);
  });

  it("detects broken doc links, tampered Spec Kit managed files, and leaked secrets in isolated repo", () => {
    const repo = path.join(tmpRoot, "repo");
    fs.mkdirSync(path.join(repo, "docs"), { recursive: true });
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });
    fs.mkdirSync(path.join(repo, ".specify", "integrations"), { recursive: true });
    fs.mkdirSync(path.join(repo, ".agents", "skills", "speckit-demo"), { recursive: true });

    const managedContent = "# demo skill\n";
    const managedRel = ".agents/skills/speckit-demo/SKILL.md";
    fs.writeFileSync(path.join(repo, managedRel), managedContent, "utf8");
    const validSha = crypto.createHash("sha256").update(managedContent).digest("hex");

    fs.writeFileSync(
      path.join(repo, ".specify", "integrations", "codex.manifest.json"),
      JSON.stringify({ integration: "codex", files: { [managedRel]: validSha } }),
      "utf8",
    );
    fs.writeFileSync(path.join(repo, "README.md"), "See [doc](docs/ok.md).\n", "utf8");
    fs.writeFileSync(path.join(repo, "docs", "ok.md"), "# OK\n", "utf8");

    expect(checkRepoIntegrity(repo).ok).toBe(true);

    // Inject broken link, tampered Spec Kit managed file, and leaked secret
    fs.writeFileSync(path.join(repo, "docs", "ok.md"), "Broken [link](missing.md)\n", "utf8");
    fs.writeFileSync(path.join(repo, managedRel), "# tampered!\n", "utf8");
    const fakeSecret = ["ghp", "_", "Z".repeat(40)].join("");
    fs.writeFileSync(path.join(repo, "src", "leak.ts"), `export const k = "${fakeSecret}";\n`);

    const failed = checkRepoIntegrity(repo);
    expect(failed.ok).toBe(false);
    expect(failed.errors.some((e) => e.includes("[doc-link]"))).toBe(true);
    expect(failed.errors.some((e) => e.includes("[speckit-manifest]"))).toBe(true);
    expect(failed.errors.some((e) => e.includes("[repo-secret]"))).toBe(true);
  });

  it("keeps CI workflows valid YAML with least-privilege permissions and PR path trigger for Tier 2", () => {
    const ciYaml = parse(
      fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8"),
    ) as { permissions?: { contents?: string } };
    expect(ciYaml.permissions?.contents).toBe("read");

    const tier2Yaml = parse(
      fs.readFileSync(
        path.join(REPO_ROOT, ".github", "workflows", "skill-artifact-verify.yml"),
        "utf8",
      ),
    ) as {
      permissions?: { contents?: string };
      on?: { pull_request?: { paths?: string[] }; workflow_dispatch?: unknown };
    };
    expect(tier2Yaml.permissions?.contents).toBe("read");
    expect(tier2Yaml.on?.pull_request?.paths).toContain("skills/frontend-init/**");
    expect(tier2Yaml.on?.workflow_dispatch).toBeDefined();
  });
});
