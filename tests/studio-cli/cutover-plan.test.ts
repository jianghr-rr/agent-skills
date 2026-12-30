import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "@skill-studio/cli";
import { computeDirectoryTreeSha256 } from "@skill-studio/engine";
import { CLI_EXIT_CODES } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

interface CutoverPlanEnvelopeData {
  readonly readOnly: true;
  readonly fromRepoDir: string;
  readonly toLibraryDir: string;
  readonly skillsToMigrate: Array<{
    readonly skillName: string;
    readonly recommendedKind: "native" | "adapted";
    readonly version: string | null;
    readonly sourceSkillDir: string;
    readonly targetRelativePath: string;
    readonly targetSkillDir: string;
    readonly treeSha256: string;
    readonly hasEvalsBaseline: boolean;
  }>;
  readonly excludedToolSkills: string[];
  readonly symlinkSwitchMappings: Array<{
    readonly hostId: string;
    readonly scope: string;
    readonly installPath: string;
    readonly currentLinkTarget: string;
    readonly proposedManagedTargetHint: string;
    readonly rollbackLinkTarget: string;
  }>;
  readonly rollbackSteps: string[];
  readonly planDigest: string;
}

async function invokeCliJson<T = Record<string, unknown>>(
  sandbox: StudioSandbox,
  args: readonly string[],
): Promise<{
  exitCode: number;
  envelope: {
    ok: boolean;
    command: string;
    dryRun: boolean;
    data: T;
    errors: Array<{ code: string; message: string }>;
  };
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

describe("Phase 11 Polish (T070): skill-studio cutover-plan read-only migration & rollback manifest generator", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-cutover-plan-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("generates a strictly read-only cutover & rollback plan for the 5 legacy skills, excludes speckit-* dev tools, maps legacy managed symlinks, and leaves skills/* 100% untouched", async () => {
    // 1. Seed a legacy symlink in sandbox Codex pointing to the real repo's `skills/frontend-init` (read-only target)
    // and verify `skills/` treeSha256 before and after running `cutover-plan` is 100% identical!
    const realSkillsDir = path.join(REPO_ROOT, "skills");
    const beforeSkillsSha = computeDirectoryTreeSha256(realSkillsDir);

    const legacyLinkPath = path.join(sandbox.hostDirs.codex, "frontend-init");
    fs.symlinkSync(path.join(realSkillsDir, "frontend-init"), legacyLinkPath);

    const targetPersonalLibraryDir = path.join(
      sandbox.workspaceDir,
      "migrated-personal-skills-library",
    );

    const res = await invokeCliJson<CutoverPlanEnvelopeData>(sandbox, [
      "cutover-plan",
      "--from-repo",
      REPO_ROOT,
      "--to-library",
      targetPersonalLibraryDir,
      "--dry-run",
    ]);

    expect(res.exitCode).toBe(CLI_EXIT_CODES.SUCCESS);
    expect(res.envelope.ok).toBe(true);
    expect(res.envelope.data.readOnly).toBe(true);

    // Must catalog all 5 canonical legacy skills
    const names = res.envelope.data.skillsToMigrate.map((s) => s.skillName).sort();
    expect(names).toEqual([
      "brainstorming",
      "frontend-init",
      "grill-with-docs",
      "logging",
      "to-prd",
    ]);

    // Upstream-derived skills with `references/upstream-attribution.md` should recommend `adapted`, pure in-house skills `native`
    const byName = new Map(res.envelope.data.skillsToMigrate.map((s) => [s.skillName, s]));
    expect(byName.get("frontend-init")?.recommendedKind).toBe("native");
    expect(byName.get("logging")?.recommendedKind).toBe("native");
    expect(byName.get("brainstorming")?.recommendedKind).toBe("adapted");
    expect(byName.get("grill-with-docs")?.recommendedKind).toBe("adapted");
    expect(byName.get("to-prd")?.recommendedKind).toBe("adapted");

    // Must explicitly exclude speckit-* repository dev tool skills
    expect(res.envelope.data.excludedToolSkills.some((s) => s.startsWith("speckit-"))).toBe(true);

    // Must capture existing symlink pointing to legacy `skills/frontend-init` with exact rollback link target
    expect(res.envelope.data.symlinkSwitchMappings).toHaveLength(1);
    expect(res.envelope.data.symlinkSwitchMappings[0]?.installPath).toBe(legacyLinkPath);
    expect(res.envelope.data.symlinkSwitchMappings[0]?.rollbackLinkTarget).toContain(
      path.join("skills", "frontend-init"),
    );
    expect(res.envelope.data.rollbackSteps.length).toBeGreaterThanOrEqual(3);

    // Target library directory MUST NOT be created during read-only cutover-plan, and `skills/*` MUST have 0 changes!
    expect(fs.existsSync(targetPersonalLibraryDir)).toBe(false);
    expect(computeDirectoryTreeSha256(realSkillsDir)).toBe(beforeSkillsSha);
    expect(fs.readlinkSync(legacyLinkPath)).toBe(path.join(realSkillsDir, "frontend-init"));
  });
});
