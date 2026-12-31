import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { runCli } from "@skill-studio/cli";
import { CLI_EXIT_CODES } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

async function invokeCliJson<T = Record<string, unknown>>(
  sandbox: StudioSandbox,
  args: readonly string[],
): Promise<{
  exitCode: number;
  envelope: { ok: boolean; data: T; errors: Array<{ code: string }> };
}> {
  let stdout = "";
  const exitCode = await runCli([...args, "--json"], {
    env: sandbox.env,
    cwd: sandbox.workspaceDir,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: () => {},
  });
  return { exitCode, envelope: JSON.parse(stdout) };
}

describe("US5 CLI: external inspect | import | adopt (T046 / T049)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(async () => {
    sandbox = createStudioSandbox("studio-us5-cli-");
    libDir = path.join(sandbox.workspaceDir, "cli-us5-lib");
    const res = await invokeCliJson(sandbox, ["library", "init", libDir, "--activate"]);
    expect(res.exitCode).toBe(0);
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("inspects provenance, imports copies, previews/executes adopt, and blocks speckit-* with exit code 2", async () => {
    const upstream = sandbox.createTempDir("cli-upstream");
    execFileSync("git", ["init", "-b", "main", upstream], { stdio: "ignore" });
    execFileSync("git", ["-C", upstream, "config", "user.email", "u@example.com"]);
    execFileSync("git", ["-C", upstream, "config", "user.name", "U"]);
    sandbox.writeSampleSkill(upstream, "lint-helper");
    execFileSync("git", ["-C", upstream, "add", "."]);
    execFileSync("git", ["-C", upstream, "commit", "-m", "init"], { stdio: "ignore" });
    const clone = path.join(sandbox.workspaceDir, "cli-clone");
    execFileSync("git", ["clone", "-q", upstream, clone], { stdio: "ignore" });
    const link = path.join(sandbox.hostDirs.codex, "lint-helper");
    fs.symlinkSync(path.join(clone, "lint-helper"), link);

    const nameOnly = sandbox.writeSampleSkill(sandbox.hostDirs.claude, "name-only-skill");
    const speckit = sandbox.writeSampleSkill(sandbox.hostDirs.agents, "speckit-tasks");

    const insp = await invokeCliJson<{ provenanceConfidence: string }>(sandbox, [
      "external",
      "inspect",
      link,
    ]);
    expect(insp.exitCode).toBe(0);
    expect(insp.envelope.data.provenanceConfidence).toBe("verified");

    const inspUp = await invokeCliJson<{ upstreamCheck: { status: string } }>(sandbox, [
      "external",
      "inspect",
      link,
      "--check-upstream",
    ]);
    expect(inspUp.envelope.data.upstreamCheck.status).toBe("up-to-date");

    const inspName = await invokeCliJson<{ provenanceConfidence: string }>(sandbox, [
      "external",
      "inspect",
      nameOnly,
    ]);
    expect(inspName.envelope.data.provenanceConfidence).toBe("unverified");

    const dryImport = await invokeCliJson(sandbox, ["external", "import", nameOnly, "--dry-run"]);
    expect(dryImport.exitCode).toBe(0);
    expect(fs.existsSync(path.join(libDir, "skills", "name-only-skill"))).toBe(false);

    const realImport = await invokeCliJson<{ asset: { kind: string } }>(sandbox, [
      "external",
      "import",
      nameOnly,
    ]);
    expect(realImport.exitCode).toBe(0);
    expect(realImport.envelope.data.asset.kind).toBe("adapted");
    expect(fs.lstatSync(nameOnly).isDirectory()).toBe(true);

    // Adopt without --confirm-plan only previews
    const preview = await invokeCliJson<{ executed: boolean; plan: { canExecute: boolean } }>(
      sandbox,
      ["external", "adopt", link],
    );
    expect(preview.exitCode).toBe(0);
    expect(preview.envelope.data.executed).toBe(false);
    expect(fs.readlinkSync(link)).toBe(path.join(clone, "lint-helper"));

    const confirmed = await invokeCliJson<{ executed: boolean }>(sandbox, [
      "external",
      "adopt",
      link,
      "--confirm-plan",
    ]);
    expect(confirmed.exitCode).toBe(0);
    expect(confirmed.envelope.data.executed).toBe(true);
    expect(fs.readlinkSync(link)).not.toBe(path.join(clone, "lint-helper"));

    const blocked = await invokeCliJson(sandbox, ["external", "adopt", speckit, "--confirm-plan"]);
    expect(blocked.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
    expect(blocked.envelope.errors[0]?.code).toBe("PROTECTED_TARGET");
    expect(fs.lstatSync(speckit).isDirectory()).toBe(true);
  }, 15_000);

  it("supports fork-copying protected speckit-* via external import --name while blocking original/speckit-* names (024)", async () => {
    const speckit = sandbox.writeSampleSkill(sandbox.hostDirs.agents, "speckit-plan");

    // Without --name -> blocked with PROTECTED_TARGET
    const noName = await invokeCliJson(sandbox, ["external", "import", speckit]);
    expect(noName.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
    expect(noName.envelope.errors[0]?.code).toBe("PROTECTED_TARGET");

    // With speckit-* --name -> blocked with PROTECTED_TARGET
    const badName = await invokeCliJson(sandbox, [
      "external",
      "import",
      speckit,
      "--name",
      "speckit-my-plan",
    ]);
    expect(badName.exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
    expect(badName.envelope.errors[0]?.code).toBe("PROTECTED_TARGET");

    // With valid non-speckit-* --name -> succeeds as adapted copy and leaves original untouched
    const ok = await invokeCliJson<{
      asset: { kind: string; skillName: string; sourceRef: string };
    }>(sandbox, ["external", "import", speckit, "--name", "my-spec-plan"]);
    expect(ok.exitCode).toBe(0);
    expect(ok.envelope.data.asset.kind).toBe("adapted");
    expect(ok.envelope.data.asset.skillName).toBe("my-spec-plan");

    const copiedMd = fs.readFileSync(
      path.join(libDir, ok.envelope.data.asset.sourceRef, "SKILL.md"),
      "utf8",
    );
    expect(copiedMd).toMatch(/^name:\s*my-spec-plan$/m);
    expect(fs.lstatSync(speckit).isDirectory()).toBe(true);
    expect(fs.readFileSync(path.join(speckit, "SKILL.md"), "utf8")).toMatch(
      /^name:\s*speckit-plan$/m,
    );
  });
});
