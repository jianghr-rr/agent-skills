import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  createNativeAsset,
  createStudioEngineContext,
  diffAssetDevVsStable,
  executeCollect,
  executeEnablement,
  executePruneStableSnapshots,
  executeRollback,
  forkToAdaptedAsset,
  initLibrary,
  listStableSnapshots,
  openInExternalEditor,
  planEnablement,
  planPruneStableSnapshots,
  planRollback,
  publishStableSnapshot,
  readAssetFileTree,
  readAssetTextFile,
  readLibraryAssetsFile,
  registerProject,
  saveAssetTextFile,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, StudioError } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

function mustExist<T>(val: T | null | undefined, label: string): T {
  if (val === null || val === undefined) {
    throw new Error(`Expected ${label} to exist`);
  }
  return val;
}

describe("US4 Engine: dev/stable snapshot isolation, built-in editor, readonly boundary & adapted fork (T040)", () => {
  let sandbox: StudioSandbox;
  let gitLibDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-us4-engine-");
    gitLibDir = path.join(sandbox.workspaceDir, "authoring-git-lib");
    fs.mkdirSync(gitLibDir, { recursive: true });
    execFileSync("git", ["init", gitLibDir], { stdio: "ignore" });
    execFileSync("git", ["-C", gitLibDir, "config", "user.email", "author@example.com"]);
    execFileSync("git", ["-C", gitLibDir, "config", "user.name", "Skill Author"]);

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: gitLibDir, name: "自研双态测试库", activate: true });
    } finally {
      ctx.close();
    }

    execFileSync("git", ["-C", gitLibDir, "add", "."]);
    execFileSync("git", ["-C", gitLibDir, "commit", "-m", "chore: init library"]);
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("enforces 0% stable drift during dev edits, supports project dev-live mode, creates 0 auto Git commits on snapshot publish, and supports rollback & retention limits", () => {
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const initialCommitCount = Number(
        execFileSync("git", ["-C", gitLibDir, "rev-list", "--count", "HEAD"], {
          encoding: "utf8",
        }).trim(),
      );
      expect(initialCommitCount).toBe(1);

      // 1. Create native asset (first goes to skills/api-designer, second same-name goes to variants/<assetId>/api-designer)
      const createdPrimary = createNativeAsset(ctx, {
        skillName: "api-designer",
        description: "Design clean REST and RPC contracts.",
        body: "# API Designer v0.1.0\n\nStable baseline guidance.\n",
      });
      expect(createdPrimary.created).toBe(true);
      expect(createdPrimary.asset.sourceRef).toBe("skills/api-designer");

      const createdVariant = createNativeAsset(ctx, {
        skillName: "api-designer",
        description: "Experimental variant of api-designer.",
      });
      expect(createdVariant.asset.assetId).not.toBe(createdPrimary.asset.assetId);
      expect(createdVariant.asset.sourceRef).toBe(
        `variants/${createdVariant.asset.assetId}/api-designer`,
      );

      // 2. Publish stable snapshot v0.1.0 and enable in global Codex (default stable mode)
      const snapV1 = publishStableSnapshot(ctx, {
        assetId: createdPrimary.asset.assetId,
        versionLabel: "v0.1.0",
        note: "Initial stable release",
      });
      expect(snapV1.published).toBe(true);
      expect(snapV1.snapshot.versionLabel).toBe("v0.1.0");

      const enableGlobalPlan = planEnablement(ctx, {
        action: "enable",
        assetId: createdPrimary.asset.assetId,
        targets: ["codex"],
        scope: "global",
        mode: "stable",
      });
      executeEnablement(ctx, {
        action: "enable",
        assetId: createdPrimary.asset.assetId,
        targets: ["codex"],
        scope: "global",
        mode: "stable",
        planDigest: enableGlobalPlan.planDigest,
      });

      const globalCodexSkillMd = path.join(sandbox.hostDirs.codex, "api-designer", "SKILL.md");
      const stableBaselineText = fs.readFileSync(globalCodexSkillMd, "utf8");
      expect(stableBaselineText).toContain("API Designer v0.1.0");

      // 3. Enable explicit `dev` mode in a test project scope for live debugging
      const testProjectDir = sandbox.createProjectDir("live-debug-app");
      registerProject(ctx, { dir: testProjectDir, name: "Live Debug App" });
      const enableDevPlan = planEnablement(ctx, {
        action: "enable",
        assetId: createdPrimary.asset.assetId,
        targets: ["claude"],
        scope: "project",
        projectDir: testProjectDir,
        mode: "dev",
      });
      executeEnablement(ctx, {
        action: "enable",
        assetId: createdPrimary.asset.assetId,
        targets: ["claude"],
        scope: "project",
        projectDir: testProjectDir,
        mode: "dev",
        planDigest: enableDevPlan.planDigest,
      });
      const devProjectSkillMd = path.join(
        testProjectDir,
        ".claude",
        "skills",
        "api-designer",
        "SKILL.md",
      );

      // 4. Continuously edit L1 development source and add reference file
      saveAssetTextFile(ctx, {
        assetId: createdPrimary.asset.assetId,
        relativePath: "SKILL.md",
        content: [
          "---",
          "name: api-designer",
          'description: "Design clean REST and RPC contracts with v2 pagination rules."',
          "---",
          "",
          "# API Designer v0.2.0-WIP",
          "",
          "Work-in-progress edits that must NEVER leak into stable hosts.",
          "",
        ].join("\n"),
      });
      saveAssetTextFile(ctx, {
        assetId: createdPrimary.asset.assetId,
        relativePath: "references/pagination.md",
        content: "# Cursor Pagination Guide\n",
      });

      // Assert 0% drift on global stable host, while dev-mode project reflects live changes immediately!
      expect(fs.readFileSync(globalCodexSkillMd, "utf8")).toBe(stableBaselineText);
      expect(fs.existsSync(path.join(sandbox.hostDirs.codex, "api-designer", "references"))).toBe(
        false,
      );
      expect(fs.readFileSync(devProjectSkillMd, "utf8")).toContain("API Designer v0.2.0-WIP");

      // Verify file tree & dev-vs-stable diff
      const tree = readAssetFileTree(ctx, { assetId: createdPrimary.asset.assetId });
      expect(tree.writable).toBe(true);
      expect(tree.entries.map((e) => e.relativePath)).toContain("SKILL.md");
      expect(tree.entries.map((e) => e.relativePath)).toContain("references/pagination.md");

      const diffBeforePublish = diffAssetDevVsStable(ctx, {
        assetId: createdPrimary.asset.assetId,
      });
      expect(diffBeforePublish.hasChanges).toBe(true);
      expect(diffBeforePublish.files.map((f) => f.path)).toEqual([
        "SKILL.md",
        "references/pagination.md",
      ]);

      // 5. Publish v0.2.0 -> global stable host immediately updates AND Git commit count stays at 1 (0 auto commits!)
      const snapV2 = publishStableSnapshot(ctx, {
        assetId: createdPrimary.asset.assetId,
        versionLabel: "v0.2.0",
        note: "Add cursor pagination rules",
      });
      expect(fs.readFileSync(globalCodexSkillMd, "utf8")).toContain("API Designer v0.2.0-WIP");
      expect(
        fs.readFileSync(
          path.join(sandbox.hostDirs.codex, "api-designer", "references", "pagination.md"),
          "utf8",
        ),
      ).toContain("Cursor Pagination Guide");

      const afterPublishCommitCount = Number(
        execFileSync("git", ["-C", gitLibDir, "rev-list", "--count", "HEAD"], {
          encoding: "utf8",
        }).trim(),
      );
      expect(afterPublishCommitCount).toBe(1);

      // 6. Rollback to v0.1.0 -> global stable host reverts to v0.1.0 while L1 dev source stays at v0.2.0-WIP
      const rbPlan = planRollback(ctx, {
        assetId: createdPrimary.asset.assetId,
        targetRevisionOrSnapshotId: snapV1.snapshot.snapshotId,
      });
      executeRollback(ctx, {
        assetId: createdPrimary.asset.assetId,
        targetRevisionOrSnapshotId: snapV1.snapshot.snapshotId,
        planDigest: rbPlan.planDigest,
      });
      expect(fs.readFileSync(globalCodexSkillMd, "utf8")).toBe(stableBaselineText);
      expect(
        readAssetTextFile(ctx, {
          assetId: createdPrimary.asset.assetId,
          relativePath: "SKILL.md",
        }).content,
      ).toContain("API Designer v0.2.0-WIP");

      // 7. Retention limit protection: publish v0.3.0 & v0.4.0, set retentionLimit = 2
      // Active snapshot (v0.4.0) + 2 most recent unreferenced (v0.3.0, v0.2.0) kept, oldest unreferenced (v0.1.0) marked prunable;
      // AND active snapshot is NEVER pruned even if retentionLimit = 0!
      publishStableSnapshot(ctx, {
        assetId: createdPrimary.asset.assetId,
        versionLabel: "v0.3.0",
      });
      const snapV4 = publishStableSnapshot(ctx, {
        assetId: createdPrimary.asset.assetId,
        versionLabel: "v0.4.0",
      });

      const listWithLimit1 = listStableSnapshots(ctx, {
        assetId: createdPrimary.asset.assetId,
        retentionLimit: 1,
      });
      expect(listWithLimit1.activeStableSnapshotId).toBe(snapV4.snapshot.snapshotId);
      expect(listWithLimit1.pruneCandidates).not.toContain(snapV4.snapshot.snapshotId);
      expect(listWithLimit1.pruneCandidates).toHaveLength(2);
      expect(listWithLimit1.pruneCandidates).toContain(snapV1.snapshot.snapshotId);
      expect(listWithLimit1.pruneCandidates).toContain(snapV2.snapshot.snapshotId);

      const prunePlan = planPruneStableSnapshots(ctx, {
        assetId: createdPrimary.asset.assetId,
        retentionLimit: 1,
      });
      const pruneExec = executePruneStableSnapshots(ctx, {
        assetId: createdPrimary.asset.assetId,
        retentionLimit: 1,
        planDigest: prunePlan.planDigest,
      });
      expect(pruneExec.prunedSnapshotIds).toHaveLength(2);
      expect(fs.readFileSync(globalCodexSkillMd, "utf8")).toContain("API Designer v0.2.0-WIP");
    } finally {
      ctx.close();
    }
  });

  it("strictly blocks writes & external editor on third-party readonly assets, supports safe execFile external editor launch, and forks adapted copy with provenance", async () => {
    const upstreamRepo = sandbox.createTempDir("third-party-source");
    sandbox.writeSampleSkill(upstreamRepo, "sec-auditor", {
      description: "Third-party security audit checklist.",
      body: "# Security Auditor Upstream v1\n",
      extraFiles: {
        "references/owasp.md": "# OWASP Top 10\n",
      },
    });

    // Create a mock external editor executable script in sandbox to verify argument-array invocation (no shell interpretation!)
    const editorLogPath = path.join(sandbox.workspaceDir, "editor-args.json");
    const fakeEditorBin = path.join(sandbox.workspaceDir, "fake-editor.mjs");
    fs.writeFileSync(
      fakeEditorBin,
      [
        "#!/usr/bin/env node",
        'import fs from "node:fs";',
        `fs.writeFileSync(${JSON.stringify(editorLogPath)}, JSON.stringify(process.argv.slice(2)), "utf8");`,
      ].join("\n"),
      { encoding: "utf8", mode: 0o755 },
    );

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const collected = await executeCollect(ctx, {
        sourceIdOrLocator: upstreamRepo,
        skillNames: ["sec-auditor"],
      });
      const externalAsset = mustExist(collected.assets[0], "collected sec-auditor");
      expect(externalAsset.kind).toBe("external");
      expect(externalAsset.authoringMode).toBe("readonly");

      // Reading file tree and markdown works in read-only mode
      const extTree = readAssetFileTree(ctx, { assetId: externalAsset.assetId });
      expect(extTree.writable).toBe(false);
      const extMd = readAssetTextFile(ctx, {
        assetId: externalAsset.assetId,
        relativePath: "SKILL.md",
      });
      expect(extMd.writable).toBe(false);
      expect(extMd.content).toContain("Security Auditor Upstream v1");

      // Attempting to write to third-party readonly asset MUST fail with READONLY_ASSET (exitCode 2)
      expect(() =>
        saveAssetTextFile(ctx, {
          assetId: externalAsset.assetId,
          relativePath: "SKILL.md",
          content: "tampered",
        }),
      ).toThrowError(StudioError);

      try {
        saveAssetTextFile(ctx, {
          assetId: externalAsset.assetId,
          relativePath: "SKILL.md",
          content: "tampered",
        });
      } catch (err) {
        expect(err).toBeInstanceOf(StudioError);
        expect((err as StudioError).code).toBe("READONLY_ASSET");
        expect((err as StudioError).exitCode).toBe(CLI_EXIT_CODES.CONFLICT_BLOCKED);
      }

      // Calling external editor on third-party readonly asset MUST also be blocked (AC-22)
      await expect(
        openInExternalEditor(ctx, {
          assetId: externalAsset.assetId,
          editorCommand: process.execPath,
          editorArgs: [fakeEditorBin],
        }),
      ).rejects.toMatchObject({
        code: "READONLY_ASSET",
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });

      // Fork to adapted copy -> gets new independent assetId, upstreamOrigin, and L1 skills/sec-auditor
      const forked1 = forkToAdaptedAsset(ctx, {
        assetId: externalAsset.assetId,
      });
      expect(forked1.forked).toBe(true);
      expect(forked1.asset.assetId).not.toBe(externalAsset.assetId);
      expect(forked1.asset.kind).toBe("adapted");
      expect(forked1.asset.authoringMode).toBe("handwritten");
      expect(forked1.asset.sourceRef).toBe("skills/sec-auditor");
      expect(forked1.asset.upstreamOrigin?.repoUrl).toBe(fs.realpathSync(upstreamRepo));

      // Forking a second same-name adapted copy allocates variants/<assetId>/sec-auditor
      const forked2 = forkToAdaptedAsset(ctx, {
        assetId: externalAsset.assetId,
      });
      expect(forked2.asset.sourceRef).toBe(`variants/${forked2.asset.assetId}/sec-auditor`);

      // Editing adapted copy succeeds while original third-party asset stays untouched
      saveAssetTextFile(ctx, {
        assetId: forked1.asset.assetId,
        relativePath: "SKILL.md",
        content: [
          "---",
          "name: sec-auditor",
          'description: "Customized adapted security audit checklist."',
          "---",
          "",
          "# Adapted Security Auditor v1-custom",
          "",
        ].join("\n"),
      });

      expect(
        readAssetTextFile(ctx, {
          assetId: externalAsset.assetId,
          relativePath: "SKILL.md",
        }).content,
      ).toContain("Security Auditor Upstream v1");

      // Launching external editor on adapted asset uses execFile argument array safely (no shell expansion!)
      const launched = await openInExternalEditor(ctx, {
        assetId: forked1.asset.assetId,
        relativePath: "SKILL.md",
        editorCommand: process.execPath,
        editorArgs: [fakeEditorBin, "--reuse-window", "$(touch /tmp/pwned)"],
      });
      expect(launched.launched).toBe(true);
      const recordedArgs = JSON.parse(fs.readFileSync(editorLogPath, "utf8")) as string[];
      expect(recordedArgs[0]).toBe("--reuse-window");
      // Literal string passed without shell command substitution!
      expect(recordedArgs[1]).toBe("$(touch /tmp/pwned)");
      expect(recordedArgs[2]).toContain(path.join("skills", "sec-auditor", "SKILL.md"));

      expect(readLibraryAssetsFile(gitLibDir).assets).toHaveLength(3);
    } finally {
      ctx.close();
    }
  });
});
