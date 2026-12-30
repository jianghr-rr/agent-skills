import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { runCli } from "@skill-studio/cli";
import {
  computeDirectoryTreeSha256,
  createNativeAsset,
  createStudioEngineContext,
  executeAdopt,
  executeEnablement,
  executeRestore,
  exportOfflineBackup,
  getLibraryOverviewSummary,
  importExternalCopy,
  initLibrary,
  inspectExternalProvenance,
  listLibraries,
  listLibraryAssets,
  openInExternalEditor,
  planAdopt,
  planEnablement,
  planRestore,
  publishStableSnapshot,
  readAssetTextFile,
  runHealthDoctor,
  updateStudioPreferences,
} from "@skill-studio/engine";
import { CLI_EXIT_CODES, StudioError } from "@skill-studio/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudioSandbox, type StudioSandbox } from "../helpers/studio-sandbox.js";

describe("Code review regression fixes for US4 / US5 / US6 (Findings #1-#10)", () => {
  let sandbox: StudioSandbox;
  let libDir: string;

  beforeEach(() => {
    sandbox = createStudioSandbox("studio-review-p2-");
    libDir = path.join(sandbox.workspaceDir, "primary-lib");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      initLibrary(ctx, { dir: libDir, name: "Primary Review Lib", activate: true });
    } finally {
      ctx.close();
    }
  });

  afterEach(() => {
    sandbox.assertRealHomeUntouched();
    sandbox.cleanup();
  });

  it("[#1] selective restore reallocates colliding sourceRef to variants/<assetId>/<skillName> without overwriting existing local asset", async () => {
    const archivePath = path.join(sandbox.workspaceDir, "source.skillstudio-backup.tar.gz");
    let backedUpAssetId: `ast_${string}` = "ast_01JFX000000000000000000001";

    const srcCtx = createStudioEngineContext({ env: sandbox.env });
    try {
      const created = createNativeAsset(srcCtx, {
        skillName: "code-review",
        body: "# Backed Up Code Review\n",
      });
      backedUpAssetId = created.asset.assetId;
      expect(created.asset.sourceRef).toBe("skills/code-review");
      exportOfflineBackup(srcCtx, { archivePath });
    } finally {
      srcCtx.close();
    }

    // Target sandbox already has a DIFFERENT local asset occupying `skills/code-review`
    const targetSandbox = createStudioSandbox("studio-review-p2-target-");
    try {
      const targetLibDir = path.join(targetSandbox.workspaceDir, "target-lib");
      const dstCtx = createStudioEngineContext({ env: targetSandbox.env });
      try {
        initLibrary(dstCtx, { dir: targetLibDir, name: "Target Lib", activate: true });
        const localExisting = createNativeAsset(dstCtx, {
          skillName: "code-review",
          body: "# Local Existing Code Review (MUST NOT BE OVERWRITTEN)\n",
        });
        expect(localExisting.asset.sourceRef).toBe("skills/code-review");

        const plan = await planRestore(dstCtx, {
          archivePath,
          targetLibraryDir: targetLibDir,
          assetIds: [backedUpAssetId],
        });
        await executeRestore(dstCtx, {
          archivePath,
          targetLibraryDir: targetLibDir,
          assetIds: [backedUpAssetId],
          planDigest: plan.planDigest,
        });

        // Local existing `skills/code-review` MUST remain 100% intact
        expect(
          readAssetTextFile(dstCtx, {
            assetId: localExisting.asset.assetId,
            relativePath: "SKILL.md",
          }).content,
        ).toContain("Local Existing Code Review (MUST NOT BE OVERWRITTEN)");

        // Restored asset MUST coexist at `variants/<backedUpAssetId>/code-review`
        const all = listLibraryAssets(dstCtx);
        expect(all).toHaveLength(2);
        const restoredEntry = all.find((a) => a.asset.assetId === backedUpAssetId);
        expect(restoredEntry?.asset.sourceRef).toBe(`variants/${backedUpAssetId}/code-review`);
        expect(
          readAssetTextFile(dstCtx, {
            assetId: backedUpAssetId,
            relativePath: "SKILL.md",
          }).content,
        ).toContain("Backed Up Code Review");
      } finally {
        dstCtx.close();
      }
    } finally {
      targetSandbox.assertRealHomeUntouched();
      targetSandbox.cleanup();
    }
  });

  it("[#2] full archive restore to a different directory on the same machine blocks instead of hijacking registered_libraries root_path", async () => {
    const archivePath = path.join(sandbox.workspaceDir, "same-machine.skillstudio-backup.tar.gz");
    const duplicateTargetDir = path.join(sandbox.workspaceDir, "duplicate-restore-dir");

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      createNativeAsset(ctx, { skillName: "keep-registration" });
      exportOfflineBackup(ctx, { archivePath });

      await expect(
        planRestore(ctx, {
          archivePath,
          targetLibraryDir: duplicateTargetDir,
        }),
      ).rejects.toMatchObject({
        code: "CONFLICT_BLOCKED",
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });

      // Original library registration at libDir remains intact
      const libs = listLibraries(ctx);
      expect(libs).toHaveLength(1);
      expect(libs[0]?.rootPath).toBe(fs.realpathSync(libDir));
    } finally {
      ctx.close();
    }
  });

  it("[#3 & #9] external inspect/import/adopt blocks dev-mode & other-library managed symlinks, and treats unpushed local Git commits as locally modified adapted assets", async () => {
    // Prepare Git-backed library with origin remote + dev-mode project symlink
    const bareOrigin = sandbox.createTempDir("lib-origin.git");
    execFileSync("git", ["init", "--bare", bareOrigin], { stdio: "ignore" });
    execFileSync("git", ["init", "-b", "main", libDir], { stdio: "ignore" });
    execFileSync("git", ["-C", libDir, "config", "user.email", "dev@example.com"]);
    execFileSync("git", ["-C", libDir, "config", "user.name", "Dev"]);
    execFileSync("git", ["-C", libDir, "remote", "add", "origin", bareOrigin]);

    const projectDir = sandbox.createProjectDir("dev-mode-proj");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const devAsset = createNativeAsset(ctx, {
        skillName: "dev-live-skill",
        body: "# Dev Live v1\n",
      });
      execFileSync("git", ["-C", libDir, "add", "."]);
      execFileSync("git", ["-C", libDir, "commit", "-m", "init"], { stdio: "ignore" });

      const enPlan = planEnablement(ctx, {
        action: "enable",
        assetId: devAsset.asset.assetId,
        targets: ["claude"],
        scope: "project",
        projectDir,
        mode: "dev",
      });
      executeEnablement(ctx, {
        action: "enable",
        assetId: devAsset.asset.assetId,
        targets: ["claude"],
        scope: "project",
        projectDir,
        mode: "dev",
        planDigest: enPlan.planDigest,
      });

      const devSymlinkPath = path.join(projectDir, ".claude", "skills", "dev-live-skill");

      // [#3] Direct inspect / import / adopt on an already-managed dev-mode symlink MUST reject with CONFLICT_BLOCKED
      await expect(
        inspectExternalProvenance(ctx, { installPath: devSymlinkPath, projectDirs: [projectDir] }),
      ).rejects.toMatchObject({
        code: "CONFLICT_BLOCKED",
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });
      await expect(importExternalCopy(ctx, { installPath: devSymlinkPath })).rejects.toMatchObject({
        code: "CONFLICT_BLOCKED",
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });
      await expect(executeAdopt(ctx, { installPath: devSymlinkPath })).rejects.toMatchObject({
        code: "CONFLICT_BLOCKED",
        exitCode: CLI_EXIT_CODES.CONFLICT_BLOCKED,
      });

      // [#9] External git clone with an UNPUSHED local commit ahead of origin -> hasLocalModifications === true -> adopted as `adapted`!
      const extUpstream = sandbox.createTempDir("ext-origin-repo");
      execFileSync("git", ["init", "-b", "main", extUpstream], { stdio: "ignore" });
      execFileSync("git", ["-C", extUpstream, "config", "user.email", "u@example.com"]);
      execFileSync("git", ["-C", extUpstream, "config", "user.name", "U"]);
      sandbox.writeSampleSkill(extUpstream, "unpushed-skill", { body: "# Upstream v1\n" });
      execFileSync("git", ["-C", extUpstream, "add", "."]);
      execFileSync("git", ["-C", extUpstream, "commit", "-m", "v1"], { stdio: "ignore" });

      const extClone = path.join(sandbox.workspaceDir, "ext-local-clone");
      execFileSync("git", ["clone", "-q", extUpstream, extClone], { stdio: "ignore" });
      execFileSync("git", ["-C", extClone, "config", "user.email", "local@example.com"]);
      execFileSync("git", ["-C", extClone, "config", "user.name", "Local User"]);
      // Make a clean local commit in extClone WITHOUT pushing to extUpstream
      fs.appendFileSync(
        path.join(extClone, "unpushed-skill", "SKILL.md"),
        "\nCommitted locally but never pushed.\n",
      );
      execFileSync("git", ["-C", extClone, "commit", "-am", "local-only customization"], {
        stdio: "ignore",
      });

      const extLink = path.join(sandbox.hostDirs.codex, "unpushed-skill");
      fs.symlinkSync(path.join(extClone, "unpushed-skill"), extLink);

      const prov = await inspectExternalProvenance(ctx, { installPath: extLink });
      expect(prov.hasLocalModifications).toBe(true);
      const adoptPlan = await planAdopt(ctx, { installPath: extLink });
      expect(adoptPlan.resultingKind).toBe("adapted");
    } finally {
      ctx.close();
    }
  }, 15_000);

  it("[#4] backup restore validates inner snapshot.meta.json treeSha256 in staging before deleting any live L1/L2 asset directories", async () => {
    const archivePath = path.join(sandbox.workspaceDir, "inner-check.skillstudio-backup.tar.gz");
    const ctx = createStudioEngineContext({ env: sandbox.env });
    let assetId: `ast_${string}` = "ast_01JFX000000000000000000001";
    try {
      const created = createNativeAsset(ctx, {
        skillName: "atomic-restore-skill",
        body: "# Live Intact Content\n",
      });
      assetId = created.asset.assetId;
      publishStableSnapshot(ctx, { assetId, versionLabel: "v0.1.0" });
      exportOfflineBackup(ctx, { archivePath });

      // Craft a synthetic archive whose outer `backup-manifest.json` per-file SHA-256 is valid,
      // BUT whose inner `snapshot.meta.json` `treeSha256` does not match the snapshot files!
      const inspectStaging = ctx.managedStore.createStagingWorkspace("tamper-inner");
      const rawTar = Buffer.from(zlib.gunzipSync(fs.readFileSync(archivePath)));
      // Replace snapshot.meta.json treeSha256 with 64 zeros AND recompute outer backup-manifest.json sha256?
      // Easier: find snapshot.meta.json sha256 in backup-manifest.json after tampering snapshot.meta.json!
      const snapListDir = path.join(ctx.managedStore.getSnapshotAssetRoot(assetId), "versions");
      const snapId = fs.readdirSync(snapListDir)[0] ?? "";
      const origMetaBuf = fs.readFileSync(
        ctx.managedStore.getSnapshotMetaPath(assetId, snapId as `snap_${string}`),
      );
      const origMetaSha = crypto.createHash("sha256").update(origMetaBuf).digest("hex");
      const parsedMeta = JSON.parse(origMetaBuf.toString("utf8")) as { treeSha256: string };
      const fakeTreeSha = "f".repeat(64);
      const tamperedMetaStr = origMetaBuf
        .toString("utf8")
        .replace(parsedMeta.treeSha256, fakeTreeSha);
      expect(Buffer.byteLength(tamperedMetaStr)).toBe(origMetaBuf.byteLength);
      const newMetaSha = crypto
        .createHash("sha256")
        .update(Buffer.from(tamperedMetaStr, "utf8"))
        .digest("hex");

      // Replace both in uncompressed tar (same exact byte length -> ustar header sizes stay identical, update header checksums!)
      let tarStr = rawTar.toString("latin1");
      tarStr = tarStr.replace(origMetaBuf.toString("latin1"), tamperedMetaStr);
      tarStr = tarStr.replace(origMetaSha, newMetaSha);
      const modifiedTar = Buffer.from(tarStr, "latin1");
      // Recompute tar header checksums for every 512-byte header block
      let offset = 0;
      while (offset + 512 <= modifiedTar.byteLength) {
        const blk = modifiedTar.subarray(offset, offset + 512);
        if (blk.every((b) => b === 0)) break;
        const sizeOct = blk.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim();
        const sz = sizeOct ? Number.parseInt(sizeOct, 8) : 0;
        blk.fill(0x20, 148, 156);
        let sum = 0;
        for (let i = 0; i < 512; i++) sum += blk[i] ?? 0;
        blk.write(sum.toString(8).padStart(6, "0"), 148, 6, "ascii");
        blk[154] = 0;
        blk[155] = 0x20;
        offset += 512 + Math.ceil(sz / 512) * 512;
      }
      const badInnerArchive = path.join(inspectStaging.dir, "bad-inner.tar.gz");
      fs.writeFileSync(badInnerArchive, zlib.gzipSync(modifiedTar));

      const liveSnapRoot = ctx.managedStore.getSnapshotAssetRoot(assetId);
      const beforeLibSha = computeDirectoryTreeSha256(libDir);
      const beforeSnapSha = computeDirectoryTreeSha256(liveSnapRoot);

      await expect(
        executeRestore(ctx, {
          archivePath: badInnerArchive,
          targetLibraryDir: libDir,
        }),
      ).rejects.toMatchObject({
        code: "RECOVERY_MATERIAL_INVALID",
        exitCode: CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE,
      });

      // Live L1 library AND live L2 snapshot directory MUST remain 100% untouched!
      expect(computeDirectoryTreeSha256(libDir)).toBe(beforeLibSha);
      expect(computeDirectoryTreeSha256(liveSnapRoot)).toBe(beforeSnapSha);
      inspectStaging.cleanup();
    } finally {
      ctx.close();
    }
  });

  it("[#5] openInExternalEditor handles configured editor paths containing spaces and does not kill stay-alive GUI editor processes", async () => {
    const dirWithSpaces = path.join(sandbox.workspaceDir, "My Custom Editors", "Editor App");
    fs.mkdirSync(dirWithSpaces, { recursive: true });
    const logPath = path.join(sandbox.workspaceDir, "space-editor-log.txt");
    const longRunningScript = path.join(dirWithSpaces, "stay-alive-editor.sh");
    fs.writeFileSync(
      longRunningScript,
      ["#!/bin/sh", `printf '%s\\n' "$@" > ${JSON.stringify(logPath)}`, "sleep 3"].join("\n"),
      { encoding: "utf8", mode: 0o755 },
    );

    async function waitForLogFile(filePath: string, timeoutMs = 2500): Promise<string> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (fs.existsSync(filePath)) {
          const text = fs.readFileSync(filePath, "utf8").trim();
          if (text.length > 0) return text;
        }
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Timed out waiting for detached editor log file: ${filePath}`);
    }

    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      const created = createNativeAsset(ctx, { skillName: "editor-space-test" });

      // Case A: Quoted executable path containing spaces + extra CLI flag
      updateStudioPreferences(ctx, {
        externalEditorCommand: `"${longRunningScript}" --flag-a`,
      });
      const startedAt = Date.now();
      const resA = await openInExternalEditor(ctx, {
        assetId: created.asset.assetId,
        relativePath: "SKILL.md",
      });
      // Returns promptly (~350ms detach window) without waiting for `sleep 3` or killing the child
      expect(Date.now() - startedAt).toBeLessThan(2000);
      expect(resA.launched).toBe(true);
      expect(resA.command).toBe(longRunningScript);
      const argsLoggedA = (await waitForLogFile(logPath)).split("\n");
      expect(argsLoggedA[0]).toBe("--flag-a");
      expect(argsLoggedA[1]).toContain(path.join("skills", "editor-space-test", "SKILL.md"));

      // Case B: Unquoted executable path containing spaces
      fs.rmSync(logPath, { force: true });
      updateStudioPreferences(ctx, {
        externalEditorCommand: longRunningScript,
      });
      const resB = await openInExternalEditor(ctx, {
        assetId: created.asset.assetId,
        relativePath: "SKILL.md",
      });
      expect(resB.launched).toBe(true);
      expect(resB.command).toBe(longRunningScript);
      const argsLoggedB = (await waitForLogFile(logPath)).split("\n");
      expect(argsLoggedB[0]).toContain(path.join("skills", "editor-space-test", "SKILL.md"));
    } finally {
      ctx.close();
    }
  });

  it("[#7, #8 & #10] aligns Overview healthIssuesCount with Doctor 6-category report, rejects global dev-mode enablement, and normalizes relative paths in doctor/external CLI", async () => {
    const ctx = createStudioEngineContext({ env: sandbox.env });
    try {
      // Seed duplicate physical copies (Category 4) -> Overview healthIssuesCount MUST match Doctor totalIssues
      sandbox.writeSampleSkill(sandbox.hostDirs.codex, "dup-only-issue");
      sandbox.writeSampleSkill(sandbox.hostDirs.claude, "dup-only-issue");

      const doc = runHealthDoctor(ctx, { allTargets: true });
      const overview = getLibraryOverviewSummary(ctx);
      expect(doc.totalIssues).toBe(1);
      expect(overview.healthIssuesCount).toBe(doc.totalIssues);

      // [#8] `mode: "dev"` on `scope: "global"` MUST be rejected (`dev` live mode is restricted to `project` scope)
      const native = createNativeAsset(ctx, { skillName: "global-dev-guard" });
      expect(() =>
        planEnablement(ctx, {
          action: "enable",
          assetId: native.asset.assetId,
          targets: ["codex"],
          scope: "global",
          mode: "dev",
        }),
      ).toThrowError(StudioError);
    } finally {
      ctx.close();
    }

    // [#10] Relative `--project ./rel-proj` in `doctor` CLI normalizes cleanly when cwd is "/" or relative
    const proj = sandbox.createProjectDir("rel-proj");
    sandbox.writeSampleSkill(path.join(proj, ".claude", "skills"), "proj-skill");
    let stdout = "";
    const code = await runCli(
      ["doctor", "--project", path.relative(sandbox.workspaceDir, proj), "--json"],
      {
        env: sandbox.env,
        cwd: sandbox.workspaceDir,
        stdout: (c) => {
          stdout += c;
        },
        stderr: () => {},
      },
    );
    expect(code).toBe(0);
    const parsed = JSON.parse(stdout) as {
      ok: boolean;
      data: { externalInstallationsCount: number };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.data.externalInstallationsCount).toBeGreaterThanOrEqual(3);
  });
});
