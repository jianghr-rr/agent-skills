import fs from "node:fs";
import path from "node:path";
import {
  createStudioEngineContext,
  executeProjectSpecKitSetup,
  initLibrary,
  inspectProjectSpecKit,
  planProjectSpecKitSetup,
} from "@skill-studio/engine";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

describe("Project Spec Kit Setup Service (027)", () => {
  let sandbox: StudioSandbox;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-project-speckit-");
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("inspects configured vs unconfigured projects purely read-only", () => {
    const configuredProj = sandbox.createTempDir("proj-configured");
    fs.mkdirSync(path.join(configuredProj, ".specify"), { recursive: true });
    sandbox.writeSampleSkill(path.join(configuredProj, ".agents", "skills"), "speckit-plan");
    sandbox.writeSampleSkill(path.join(configuredProj, ".agents", "skills"), "speckit-tasks");
    sandbox.writeSampleSkill(path.join(configuredProj, ".claude", "skills"), "speckit-plan");

    const emptyProj = sandbox.createTempDir("proj-empty");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const configuredStatus = inspectProjectSpecKit(ctx, { projectDir: configuredProj });
      expect(configuredStatus.configured).toBe(true);
      expect(configuredStatus.hasSpecifyDir).toBe(true);
      expect(configuredStatus.codexAntigravitySkillCount).toBe(2);
      expect(configuredStatus.claudeSkillCount).toBe(1);

      const emptyStatus = inspectProjectSpecKit(ctx, { projectDir: emptyProj });
      expect(emptyStatus.configured).toBe(false);
      expect(emptyStatus.hasSpecifyDir).toBe(false);
      expect(emptyStatus.codexAntigravitySkillCount).toBe(0);
      expect(emptyStatus.claudeSkillCount).toBe(0);
    } finally {
      ctx.close();
    }
  });

  it("blocks HOME directory, root directory, and personal skill library directory", () => {
    const libDir = sandbox.createTempDir("personal-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libDir, activate: true });

      expect(() => planProjectSpecKitSetup(ctx, { projectDir: sandbox.homeDir })).toThrow(
        /安全拦截/,
      );
      expect(() => planProjectSpecKitSetup(ctx, { projectDir: path.parse(libDir).root })).toThrow(
        /安全拦截/,
      );
      expect(() => planProjectSpecKitSetup(ctx, { projectDir: libDir })).toThrow(/安全拦截/);
    } finally {
      ctx.close();
    }
  });

  it("plans codex + optional claude commands (never agy --force), verifies planDigest, and executes via injected runner", async () => {
    const projectDir = sandbox.createTempDir("proj-new-app");
    const fakeBinDir = sandbox.createTempDir("fake-bin");
    const fakeSpecify = path.join(fakeBinDir, "specify");
    fs.writeFileSync(fakeSpecify, "#!/bin/sh\nexit 0\n", { mode: 0o755 });

    const ctx = createStudioEngineContext({
      env: { ...sandbox.env, PATH: `${fakeBinDir}${path.delimiter}${sandbox.env.PATH ?? ""}` },
    });
    try {
      const plan = planProjectSpecKitSetup(ctx, { projectDir, includeClaude: true });
      expect(plan.canExecute).toBe(true);
      expect(plan.alreadyConfigured).toBe(false);
      expect(plan.runner.kind).toBe("specify-cli");
      expect(plan.commands).toHaveLength(2);

      // Must never invoke agy --force
      const flattenedArgs = plan.commands.flatMap((c) => c.args).join(" ");
      expect(flattenedArgs).not.toContain("agy");
      expect(plan.commands[0]?.args).toContain("codex");
      expect(plan.commands[1]?.args).toContain("claude");

      // Mismatched planDigest must be blocked
      await expect(
        executeProjectSpecKitSetup(ctx, {
          projectDir,
          includeClaude: true,
          planDigest: "bad-digest",
        }),
      ).rejects.toThrow(/发生变化/);

      // Execute with injected stub runner that creates expected project files
      const invoked: Array<{ command: string; args: readonly string[]; cwd: string }> = [];
      const result = await executeProjectSpecKitSetup(ctx, {
        projectDir,
        includeClaude: true,
        planDigest: plan.planDigest,
        commandRunner: async (command, args, opts) => {
          invoked.push({ command, args, cwd: opts.cwd });
          if (args.includes("init")) {
            fs.mkdirSync(path.join(opts.cwd, ".specify"), { recursive: true });
            sandbox.writeSampleSkill(path.join(opts.cwd, ".agents", "skills"), "speckit-specify");
          } else if (args.includes("claude")) {
            sandbox.writeSampleSkill(path.join(opts.cwd, ".claude", "skills"), "speckit-specify");
          }
          return { exitCode: 0, stdout: "ok", stderr: "" };
        },
      });

      expect(result.executed).toBe(true);
      expect(invoked).toHaveLength(2);
      expect(result.status.configured).toBe(true);
      expect(result.status.codexAntigravitySkillCount).toBe(1);
      expect(result.status.claudeSkillCount).toBe(1);
    } finally {
      ctx.close();
    }
  });
});
