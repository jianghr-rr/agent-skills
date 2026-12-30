import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  AssetIdSchema,
  SkillNameSchema,
  type SnapshotId,
  type StableSnapshot,
  StableSnapshotSchema,
  StudioError,
} from "@skill-studio/shared";
import {
  copyDirectorySafeSync,
  isPathInside,
  normalizeRealPath,
  switchSymlinkAtomicSync,
  writeJsonAtomicSync,
} from "../lib/fs-atomic.js";
import { computeDirectoryTreeSha256 } from "../lib/tree-hash.js";

export interface StagingWorkspace {
  readonly opId: string;
  readonly dir: string;
  cleanup(): void;
}

export interface ManagedStoreOwnershipMatch {
  readonly category: "external" | "snapshots";
  readonly assetId: AssetId;
}

export class ManagedStore {
  readonly rootDir: string;

  constructor(appDataDir: string) {
    this.rootDir = path.join(path.resolve(appDataDir), "managed-store");
  }

  ensureInitialized(): void {
    fs.mkdirSync(path.join(this.rootDir, "external"), { recursive: true });
    fs.mkdirSync(path.join(this.rootDir, "snapshots"), { recursive: true });
    fs.mkdirSync(path.join(this.rootDir, "staging"), { recursive: true });
  }

  createStagingWorkspace(label = "op"): StagingWorkspace {
    this.ensureInitialized();
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 32) || "op";
    const opId = `${safeLabel}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const dir = path.join(this.rootDir, "staging", opId);
    fs.mkdirSync(dir, { recursive: true });
    return {
      opId,
      dir,
      cleanup: () => {
        if (isPathInside(dir, this.rootDir)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      },
    };
  }

  // --- External Managed Revisions ---

  getExternalAssetRoot(assetId: AssetId): string {
    return path.join(this.rootDir, "external", assetId);
  }

  getExternalRevisionSkillDir(assetId: AssetId, treeSha256: string, skillName: string): string {
    const validName = SkillNameSchema.parse(skillName);
    return path.join(this.getExternalAssetRoot(assetId), "revisions", treeSha256, validName);
  }

  getExternalCurrentSkillLink(assetId: AssetId, skillName: string): string {
    const validName = SkillNameSchema.parse(skillName);
    return path.join(this.getExternalAssetRoot(assetId), "current", validName);
  }

  /**
   * Revision metadata lives beside (not inside) the `<skillName>` directory so it never affects `treeSha256`.
   */
  getExternalRevisionMetaPath(assetId: AssetId, treeSha256: string): string {
    return path.join(
      this.getExternalAssetRoot(assetId),
      "revisions",
      treeSha256,
      "revision.meta.json",
    );
  }

  /**
   * Read the upstream commit SHA recorded when a revision was first committed.
   * Returns `null` when unknown (legacy revisions or non-Git local sources).
   */
  readExternalRevisionCommitSha(assetId: AssetId, treeSha256: string): string | null {
    const metaPath = this.getExternalRevisionMetaPath(assetId, treeSha256);
    if (!fs.existsSync(metaPath)) {
      return null;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8")) as { commitSha?: unknown };
      return typeof parsed.commitSha === "string" && parsed.commitSha.length > 0
        ? parsed.commitSha
        : null;
    } catch {
      return null;
    }
  }

  stageAndCommitExternalRevision(
    assetId: AssetId,
    skillName: string,
    sourceSkillDir: string,
    options: { commitSha?: string | null } = {},
  ): { treeSha256: string; revisionSkillDir: string; currentLinkPath: string } {
    const validName = SkillNameSchema.parse(skillName);
    const staging = this.createStagingWorkspace("external-rev");
    try {
      const stagedSkillDir = path.join(staging.dir, validName);
      copyDirectorySafeSync(sourceSkillDir, stagedSkillDir);
      if (!fs.existsSync(path.join(stagedSkillDir, "SKILL.md"))) {
        throw new StudioError("VALIDATION_FAILED", `受管原版缺少入口文件 SKILL.md: "${validName}"`);
      }

      const treeSha256 = computeDirectoryTreeSha256(stagedSkillDir);
      const revisionSkillDir = this.getExternalRevisionSkillDir(assetId, treeSha256, validName);
      if (!fs.existsSync(revisionSkillDir)) {
        fs.mkdirSync(path.dirname(revisionSkillDir), { recursive: true });
        fs.renameSync(stagedSkillDir, revisionSkillDir);
      }

      // Keep the first known commit for this exact tree so lock-based restore stays consistent.
      const metaPath = this.getExternalRevisionMetaPath(assetId, treeSha256);
      if (options.commitSha && !fs.existsSync(metaPath)) {
        writeJsonAtomicSync(metaPath, { commitSha: options.commitSha, treeSha256 }, [
          "commitSha",
          "treeSha256",
        ]);
      }

      const currentLinkPath = this.switchExternalCurrentRevision(assetId, validName, treeSha256);
      return { treeSha256, revisionSkillDir, currentLinkPath };
    } finally {
      staging.cleanup();
    }
  }

  switchExternalCurrentRevision(assetId: AssetId, skillName: string, treeSha256: string): string {
    const validName = SkillNameSchema.parse(skillName);
    const revisionSkillDir = this.getExternalRevisionSkillDir(assetId, treeSha256, validName);
    if (!fs.existsSync(revisionSkillDir)) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `受管历史版本目录不存在: ${assetId}@${treeSha256}`,
      );
    }
    const actualSha = computeDirectoryTreeSha256(revisionSkillDir);
    if (actualSha !== treeSha256) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `受管历史版本摘要校验不匹配: 期望 ${treeSha256}，实际 ${actualSha}`,
      );
    }

    const currentLinkPath = this.getExternalCurrentSkillLink(assetId, validName);
    const relativeTarget = path.relative(path.dirname(currentLinkPath), revisionSkillDir);
    switchSymlinkAtomicSync(currentLinkPath, relativeTarget);
    return currentLinkPath;
  }

  // --- Stable Snapshots ---

  getSnapshotAssetRoot(assetId: AssetId): string {
    return path.join(this.rootDir, "snapshots", assetId);
  }

  getSnapshotVersionDir(assetId: AssetId, snapshotId: SnapshotId): string {
    return path.join(this.getSnapshotAssetRoot(assetId), "versions", snapshotId);
  }

  getSnapshotVersionSkillDir(assetId: AssetId, snapshotId: SnapshotId, skillName: string): string {
    const validName = SkillNameSchema.parse(skillName);
    return path.join(this.getSnapshotVersionDir(assetId, snapshotId), validName);
  }

  getSnapshotMetaPath(assetId: AssetId, snapshotId: SnapshotId): string {
    return path.join(this.getSnapshotVersionDir(assetId, snapshotId), "snapshot.meta.json");
  }

  getSnapshotCurrentSkillLink(assetId: AssetId, skillName: string): string {
    const validName = SkillNameSchema.parse(skillName);
    return path.join(this.getSnapshotAssetRoot(assetId), "current", validName);
  }

  publishStableSnapshotFromDir(input: {
    assetId: AssetId;
    snapshotId: SnapshotId;
    skillName: string;
    sourceSkillDir: string;
    versionLabel: string;
    note?: string;
    publishedAt?: string;
  }): { snapshot: StableSnapshot; snapshotSkillDir: string; currentLinkPath: string } {
    const validName = SkillNameSchema.parse(input.skillName);
    const staging = this.createStagingWorkspace("snapshot");
    try {
      const stagedSkillDir = path.join(staging.dir, validName);
      copyDirectorySafeSync(input.sourceSkillDir, stagedSkillDir);
      if (!fs.existsSync(path.join(stagedSkillDir, "SKILL.md"))) {
        throw new StudioError(
          "VALIDATION_FAILED",
          `发布稳定快照失败，缺少 SKILL.md: "${validName}"`,
        );
      }

      const treeSha256 = computeDirectoryTreeSha256(stagedSkillDir);
      const snapshot = StableSnapshotSchema.parse({
        snapshotId: input.snapshotId,
        assetId: input.assetId,
        versionLabel: input.versionLabel,
        treeSha256,
        ...(input.note !== undefined ? { note: input.note } : {}),
        publishedAt: input.publishedAt ?? new Date().toISOString(),
      });

      const snapshotSkillDir = this.getSnapshotVersionSkillDir(
        input.assetId,
        input.snapshotId,
        validName,
      );
      fs.mkdirSync(path.dirname(snapshotSkillDir), { recursive: true });
      fs.renameSync(stagedSkillDir, snapshotSkillDir);
      writeJsonAtomicSync(this.getSnapshotMetaPath(input.assetId, input.snapshotId), snapshot, [
        "snapshotId",
        "assetId",
        "versionLabel",
        "treeSha256",
        "note",
        "publishedAt",
      ]);

      const currentLinkPath = this.switchSnapshotCurrentVersion(
        input.assetId,
        validName,
        input.snapshotId,
      );
      return { snapshot, snapshotSkillDir, currentLinkPath };
    } finally {
      staging.cleanup();
    }
  }

  switchSnapshotCurrentVersion(
    assetId: AssetId,
    skillName: string,
    snapshotId: SnapshotId,
  ): string {
    const validName = SkillNameSchema.parse(skillName);
    const snapshotSkillDir = this.getSnapshotVersionSkillDir(assetId, snapshotId, validName);
    if (!fs.existsSync(snapshotSkillDir)) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `稳定快照版本目录不存在: ${assetId}@${snapshotId}`,
      );
    }

    const metaPath = this.getSnapshotMetaPath(assetId, snapshotId);
    if (fs.existsSync(metaPath)) {
      const meta = StableSnapshotSchema.parse(JSON.parse(fs.readFileSync(metaPath, "utf8")));
      const actualSha = computeDirectoryTreeSha256(snapshotSkillDir);
      if (actualSha !== meta.treeSha256) {
        throw new StudioError(
          "RECOVERY_MATERIAL_INVALID",
          `稳定快照摘要不匹配: 期望 ${meta.treeSha256}，实际 ${actualSha}`,
        );
      }
    }

    const currentLinkPath = this.getSnapshotCurrentSkillLink(assetId, validName);
    const relativeTarget = path.relative(path.dirname(currentLinkPath), snapshotSkillDir);
    switchSymlinkAtomicSync(currentLinkPath, relativeTarget);
    return currentLinkPath;
  }

  // --- Cleanup & Ownership Parsing ---

  removeAssetStorage(assetId: AssetId): void {
    const extDir = this.getExternalAssetRoot(assetId);
    const snapDir = this.getSnapshotAssetRoot(assetId);
    if (isPathInside(extDir, this.rootDir)) {
      fs.rmSync(extDir, { recursive: true, force: true });
    }
    if (isPathInside(snapDir, this.rootDir)) {
      fs.rmSync(snapDir, { recursive: true, force: true });
    }
  }

  parseManagedPath(candidatePath: string): ManagedStoreOwnershipMatch | null {
    const normalizedRoot = normalizeRealPath(this.rootDir);
    const normalizedCandidate = normalizeRealPath(candidatePath);
    const rel = path.relative(normalizedRoot, normalizedCandidate);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
      return null;
    }
    const segments = rel.split(path.sep);
    const category = segments[0];
    const maybeAssetId = segments[1];
    if ((category !== "external" && category !== "snapshots") || !maybeAssetId) {
      return null;
    }
    const parsedId = AssetIdSchema.safeParse(maybeAssetId);
    if (!parsedId.success) {
      return null;
    }
    return { category, assetId: parsedId.data };
  }
}
