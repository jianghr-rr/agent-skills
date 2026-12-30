import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetKind,
  type LibraryId,
  ReviewRecordSchema,
  type SnapshotId,
  StableSnapshotSchema,
  StudioError,
  UpdateCandidateSchema,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { computeDirectoryTreeSha256, computePlanDigest } from "../lib/tree-hash.js";
import {
  readCollectionsLockFile,
  readLibraryAssetsFile,
  writeCollectionsLockFile,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";

export interface RollbackHistoryEntry {
  readonly revisionId: string;
  readonly label: string;
  readonly treeSha256: string;
  readonly recordedAt: string | null;
  readonly isCurrent: boolean;
  readonly materialAvailable: boolean;
  readonly integrityValid: boolean;
  readonly rollbackPlanDigest: string | null;
}

export interface ListRollbackHistoryResult {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly currentRevisionId: string | null;
  readonly entries: RollbackHistoryEntry[];
}

export interface RollbackPlan {
  readonly libraryId: LibraryId;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly fromRevisionId: string | null;
  readonly targetRevisionId: string;
  readonly targetTreeSha256: string;
  readonly planDigest: string;
}

export interface ExecuteRollbackResult {
  readonly rolledBack: boolean;
  readonly plan: RollbackPlan;
}

/**
 * List locally available historical revisions (L2 external revisions or stable snapshots)
 * with live SHA-256 integrity checks (`AC-16`, `FR-013`).
 */
export function listAssetRollbackHistory(
  ctx: StudioEngineContext,
  input: { assetId: AssetId },
): ListRollbackHistoryResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  if (entry.kind === "external") {
    const locksFile = readCollectionsLockFile(library.rootPath);
    const lock = locksFile.entries.find((l) => l.assetId === entry.assetId);
    const currentTreeSha = lock?.lockedTreeSha256 ?? null;

    const revisionsParent = path.join(
      ctx.managedStore.getExternalAssetRoot(entry.assetId),
      "revisions",
    );
    const entries: RollbackHistoryEntry[] = [];

    if (fs.existsSync(revisionsParent)) {
      const revDirs = fs
        .readdirSync(revisionsParent, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

      for (const revSha of revDirs) {
        const revSkillDir = ctx.managedStore.getExternalRevisionSkillDir(
          entry.assetId,
          revSha,
          entry.skillName,
        );
        const exists =
          fs.existsSync(revSkillDir) && fs.existsSync(path.join(revSkillDir, "SKILL.md"));
        let integrityValid = false;
        let mtimeIso: string | null = null;
        if (exists) {
          try {
            const actualSha = computeDirectoryTreeSha256(revSkillDir);
            integrityValid = actualSha === revSha;
            mtimeIso = new Date(fs.statSync(revSkillDir).mtimeMs).toISOString();
          } catch {
            integrityValid = false;
          }
        }
        const rollbackPlanDigest =
          exists && integrityValid
            ? computePlanDigest({
                libraryId: library.libraryId,
                assetId: entry.assetId,
                skillName: entry.skillName,
                kind: entry.kind,
                fromRevisionId: currentTreeSha,
                targetRevisionId: revSha,
                targetTreeSha256: revSha,
              })
            : null;
        entries.push({
          revisionId: revSha,
          label: `${revSha.slice(0, 12)}${revSha === currentTreeSha ? " (当前生效)" : ""}`,
          treeSha256: revSha,
          recordedAt: revSha === currentTreeSha ? (lock?.lockedAt ?? mtimeIso) : mtimeIso,
          isCurrent: revSha === currentTreeSha,
          materialAvailable: exists,
          integrityValid,
          rollbackPlanDigest,
        });
      }
    }

    return {
      assetId: entry.assetId,
      skillName: entry.skillName,
      kind: entry.kind,
      currentRevisionId: currentTreeSha,
      entries: entries.sort((a, b) => (a.isCurrent === b.isCurrent ? 0 : a.isCurrent ? -1 : 1)),
    };
  }

  // native / adapted / composite stable snapshots
  const versionsParent = path.join(
    ctx.managedStore.getSnapshotAssetRoot(entry.assetId),
    "versions",
  );
  const entries: RollbackHistoryEntry[] = [];
  if (fs.existsSync(versionsParent)) {
    const snapDirs = fs
      .readdirSync(versionsParent, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));

    for (const snapId of snapDirs) {
      const metaPath = ctx.managedStore.getSnapshotMetaPath(entry.assetId, snapId as SnapshotId);
      const skillDir = ctx.managedStore.getSnapshotVersionSkillDir(
        entry.assetId,
        snapId as SnapshotId,
        entry.skillName,
      );
      if (!fs.existsSync(metaPath)) {
        continue;
      }
      try {
        const meta = StableSnapshotSchema.parse(JSON.parse(fs.readFileSync(metaPath, "utf8")));
        const exists = fs.existsSync(skillDir) && fs.existsSync(path.join(skillDir, "SKILL.md"));
        let integrityValid = false;
        if (exists) {
          integrityValid = computeDirectoryTreeSha256(skillDir) === meta.treeSha256;
        }
        const rollbackPlanDigest =
          exists && integrityValid
            ? computePlanDigest({
                libraryId: library.libraryId,
                assetId: entry.assetId,
                skillName: entry.skillName,
                kind: entry.kind,
                fromRevisionId: entry.activeStableSnapshotId,
                targetRevisionId: meta.snapshotId,
                targetTreeSha256: meta.treeSha256,
              })
            : null;
        entries.push({
          revisionId: meta.snapshotId,
          label: `${meta.versionLabel} (${meta.snapshotId})`,
          treeSha256: meta.treeSha256,
          recordedAt: meta.publishedAt,
          isCurrent: meta.snapshotId === entry.activeStableSnapshotId,
          materialAvailable: exists,
          integrityValid,
          rollbackPlanDigest,
        });
      } catch {
        // Ignore unreadable corrupted meta file in list, blocked on rollback attempt
      }
    }
  }

  return {
    assetId: entry.assetId,
    skillName: entry.skillName,
    kind: entry.kind,
    currentRevisionId: entry.activeStableSnapshotId,
    entries,
  };
}

/**
 * Pure read-only rollback planner verifying local recovery material availability and SHA-256 integrity.
 * Refuses missing or corrupted targets with `RECOVERY_MATERIAL_INVALID` (exitCode 3), never substituting latest (`AC-16`).
 */
export function planRollback(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; targetRevisionOrSnapshotId: string },
): RollbackPlan {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const trimmedTarget = input.targetRevisionOrSnapshotId.trim();
  if (!trimmedTarget) {
    throw new StudioError("INVALID_ARGUMENT", "版本回退必须指定目标历史版本 SHA 或快照 ID");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const history = listAssetRollbackHistory(ctx, { assetId: entry.assetId });

  const candidates = history.entries.filter(
    (item) =>
      item.revisionId === trimmedTarget ||
      (trimmedTarget.length >= 8 && item.revisionId.startsWith(trimmedTarget)),
  );

  if (candidates.length === 0) {
    throw new StudioError(
      "RECOVERY_MATERIAL_INVALID",
      `拒绝回退资产 "${entry.skillName}"：本地受管存储中未找到目标历史版本恢复材料 "${trimmedTarget}"（严禁静默替换为其他版本）`,
    );
  }
  if (candidates.length > 1) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `目标历史版本前缀 "${trimmedTarget}" 存在多个候选版本匹配，请传入完整版本标识`,
    );
  }

  const matched = candidates[0];
  if (!matched?.materialAvailable || !matched.integrityValid) {
    throw new StudioError(
      "RECOVERY_MATERIAL_INVALID",
      `拒绝回退资产 "${entry.skillName}"：目标历史版本 "${matched?.revisionId ?? trimmedTarget}" 恢复材料缺失或 SHA-256 摘要校验失败`,
    );
  }

  const planDigest = computePlanDigest({
    libraryId: library.libraryId,
    assetId: entry.assetId,
    skillName: entry.skillName,
    kind: entry.kind,
    fromRevisionId: history.currentRevisionId,
    targetRevisionId: matched.revisionId,
    targetTreeSha256: matched.treeSha256,
  });

  return {
    libraryId: library.libraryId,
    assetId: entry.assetId,
    skillName: entry.skillName,
    kind: entry.kind,
    fromRevisionId: history.currentRevisionId,
    targetRevisionId: matched.revisionId,
    targetTreeSha256: matched.treeSha256,
    planDigest,
  };
}

/**
 * Execute single-asset historical revision or stable snapshot rollback atomically (`AC-16`, `FR-013`).
 */
export function executeRollback(
  ctx: StudioEngineContext,
  input: {
    assetId: AssetId;
    targetRevisionOrSnapshotId: string;
    planDigest?: string;
    nowIso?: string;
  },
): ExecuteRollbackResult {
  const currentPlan = planRollback(ctx, {
    assetId: input.assetId,
    targetRevisionOrSnapshotId: input.targetRevisionOrSnapshotId,
  });

  if (input.planDigest !== undefined && input.planDigest !== currentPlan.planDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "版本回退预览计划已过期（现场状态已变更），请重新预览并确认",
      {
        details: {
          expectedPlanDigest: currentPlan.planDigest,
          receivedPlanDigest: input.planDigest,
        },
      },
    );
  }

  if (ctx.dryRun) {
    return {
      rolledBack: false,
      plan: currentPlan,
    };
  }

  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  return ctx.withWriteLockSync(() => {
    const assetsFile = readLibraryAssetsFile(library.rootPath);
    const entry = assetsFile.assets.find((a) => a.assetId === currentPlan.assetId);
    if (!entry) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${currentPlan.assetId}`);
    }

    if (entry.kind === "external") {
      ctx.managedStore.switchExternalCurrentRevision(
        entry.assetId,
        entry.skillName,
        currentPlan.targetTreeSha256,
      );

      // Restore the commit that produced this exact tree; never keep the newer commit SHA,
      // otherwise `lockedCommitSha` and `lockedTreeSha256` would describe different versions.
      const restoredCommitSha = ctx.managedStore.readExternalRevisionCommitSha(
        entry.assetId,
        currentPlan.targetTreeSha256,
      );

      const locksFile = readCollectionsLockFile(library.rootPath);
      writeCollectionsLockFile(library.rootPath, {
        ...locksFile,
        entries: locksFile.entries.map((l) =>
          l.assetId === entry.assetId
            ? {
                ...l,
                lockedCommitSha: restoredCommitSha,
                lockedTreeSha256: currentPlan.targetTreeSha256,
                lockedAt: nowIso,
              }
            : l,
        ),
      });

      writeLibraryAssetsFile(library.rootPath, {
        ...assetsFile,
        assets: assetsFile.assets.map((a) =>
          a.assetId === entry.assetId ? { ...a, updatedAt: nowIso } : a,
        ),
      });

      const prevCandidate = ctx.sqliteStore.getUpdateCandidate(entry.assetId);
      ctx.sqliteStore.upsertUpdateCandidate(
        UpdateCandidateSchema.parse({
          assetId: entry.assetId,
          currentRevisionSha: restoredCommitSha,
          currentTreeSha256: currentPlan.targetTreeSha256,
          candidateRevisionSha: prevCandidate?.candidateRevisionSha ?? null,
          candidateTreeSha256: prevCandidate?.candidateTreeSha256 ?? null,
          skippedTreeSha256: prevCandidate?.skippedTreeSha256 ?? null,
          snoozedUntil: prevCandidate?.snoozedUntil ?? null,
          lastCheckStatus:
            prevCandidate?.candidateTreeSha256 &&
            prevCandidate.candidateTreeSha256 !== currentPlan.targetTreeSha256
              ? "update-available"
              : "up-to-date",
          lastCheckError: null,
          lastCheckedAt: nowIso,
        }),
      );
    } else {
      const snapId = currentPlan.targetRevisionId as SnapshotId;
      ctx.managedStore.switchSnapshotCurrentVersion(entry.assetId, entry.skillName, snapId);
      writeLibraryAssetsFile(library.rootPath, {
        ...assetsFile,
        assets: assetsFile.assets.map((a) =>
          a.assetId === entry.assetId
            ? { ...a, activeStableSnapshotId: snapId, updatedAt: nowIso }
            : a,
        ),
      });
    }

    const existingReview = ctx.sqliteStore.getReviewRecord(entry.assetId);
    ctx.sqliteStore.upsertReviewRecord(
      ReviewRecordSchema.parse({
        assetId: entry.assetId,
        collectedAt: existingReview?.collectedAt ?? nowIso,
        lastViewedAt: existingReview?.lastViewedAt ?? null,
        lastUpdatedAt: nowIso,
        lastReviewedAt: existingReview?.lastReviewedAt ?? null,
        verifiedInvocationState: existingReview?.verifiedInvocationState ?? "unknown",
        lastVerifiedInvokedAt: existingReview?.lastVerifiedInvokedAt ?? null,
      }),
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "rollback:execute",
      targetId: entry.assetId,
      status: "ok",
      summary: `回退资产 "${entry.skillName}" (${entry.assetId}) 至历史版本 ${currentPlan.targetRevisionId}`,
      nowIso,
    });

    return {
      rolledBack: true,
      plan: currentPlan,
    };
  });
}
