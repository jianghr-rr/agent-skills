import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  type ConcreteUpdatePolicy,
  type ExternalCollectionLock,
  type LibraryId,
  type RegisteredLibrary,
  ReviewRecordSchema,
  StudioError,
  UpdateCandidateSchema,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import { resolveSafeChildPath } from "../lib/fs-atomic.js";
import { computePlanDigest } from "../lib/tree-hash.js";
import {
  classifyUpstreamFailure,
  type ParsedSourceLocator,
  type UpstreamErrorCategory,
  withMaterializedSource,
} from "../sources/source-service.js";
import {
  readCollectionsLockFile,
  readLibraryAssetsFile,
  readSourcesFile,
  writeCollectionsLockFile,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";
import { computeTransitiveWorkflowReferrers } from "../workflows/workflow-impact-service.js";
import {
  checkAssetUpdates,
  inspectLocalExternalIntegrity,
  materializationGroupKey,
  resolveSourceLocatorForLock,
} from "./update-checker.js";
import { evaluateUpdatePolicyMatrix } from "./update-policy-service.js";

export interface AffectedWorkflowReportItem {
  readonly workflowAssetId: AssetId;
  readonly workflowSkillName: string;
  readonly relationDepth: "direct" | "indirect";
  readonly triggeredByAssetId: AssetId;
  readonly triggeredBySkillName: string;
}

export interface UpdatePlanEligibleItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly effectivePolicy: ConcreteUpdatePolicy;
  readonly currentTreeSha256: string;
  readonly candidateTreeSha256: string;
  readonly candidateRevisionSha: string | null;
  readonly affectedEnablementPaths: string[];
}

export interface UpdatePlanSkippedItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly effectivePolicy: ConcreteUpdatePolicy;
  readonly reason: string;
}

export interface UpdatePlanManualReviewItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly reason: "local-modified";
  readonly message: string;
}

export interface UpdatePlan {
  readonly libraryId: LibraryId;
  readonly batch: boolean;
  readonly eligibleItems: UpdatePlanEligibleItem[];
  readonly skippedItems: UpdatePlanSkippedItem[];
  readonly needsManualReviewItems: UpdatePlanManualReviewItem[];
  readonly affectedWorkflows: AffectedWorkflowReportItem[];
  readonly planDigest: string;
}

export interface UpdateAppliedItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly previousTreeSha256: string;
  readonly newTreeSha256: string;
  readonly newCommitSha: string | null;
  readonly preservedEnablementPaths: string[];
}

export interface UpdateFailedItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly errorCategory: UpstreamErrorCategory;
  readonly message: string;
  readonly preservedTreeSha256: string;
}

export interface ExecuteUpdateResult {
  readonly executed: boolean;
  readonly plan: UpdatePlan;
  readonly succeeded: UpdateAppliedItem[];
  readonly skipped: UpdatePlanSkippedItem[];
  readonly needsManualReview: UpdatePlanManualReviewItem[];
  readonly failed: UpdateFailedItem[];
  readonly affectedWorkflows: AffectedWorkflowReportItem[];
}

function collectTransitiveAffectedWorkflows(
  ctx: StudioEngineContext,
  library: RegisteredLibrary,
  allAssets: readonly AssetManifestEntry[],
  upgradingItems: ReadonlyArray<{ assetId: AssetId; skillName: string }>,
): AffectedWorkflowReportItem[] {
  const results = new Map<string, AffectedWorkflowReportItem>();

  for (const item of upgradingItems) {
    const referrers = computeTransitiveWorkflowReferrers(ctx, library, allAssets, item.assetId);
    for (const ref of referrers) {
      const key = `${ref.workflowAssetId}:${item.assetId}`;
      const existing = results.get(key);
      if (!existing || (existing.relationDepth === "indirect" && ref.relationDepth === "direct")) {
        results.set(key, {
          workflowAssetId: ref.workflowAssetId,
          workflowSkillName: ref.workflowSkillName,
          relationDepth: ref.relationDepth,
          triggeredByAssetId: item.assetId,
          triggeredBySkillName: item.skillName,
        });
      }
    }
  }

  return [...results.values()];
}

/**
 * Pure read-only update planner evaluating 4-level policies, local tampering protection,
 * active host enablements, and affected composite workflows (`AC-14`, `AC-15`, `FR-012`).
 */
export async function planUpdate(
  ctx: StudioEngineContext,
  input: { assetIds?: readonly AssetId[]; batch?: boolean } = {},
): Promise<UpdatePlan> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const batch = input.batch ?? (!input.assetIds || input.assetIds.length === 0);
  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const locksFile = readCollectionsLockFile(library.rootPath);
  const store = ctx.getExistingSqliteStoreOrNull();

  const lockByAssetId = new Map<AssetId, ExternalCollectionLock>(
    locksFile.entries.map((l) => [l.assetId, l]),
  );
  const personalMetaMap = new Map(
    (store?.listPersonalMetadataByLibrary(library.libraryId) ?? []).map((m) => [m.assetId, m]),
  );

  let targetEntries: AssetManifestEntry[];
  if (input.assetIds && input.assetIds.length > 0) {
    targetEntries = input.assetIds.map((id) => {
      const found = assetsFile.assets.find((a) => a.assetId === id);
      if (!found) {
        throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${id}`);
      }
      return found;
    });
  } else {
    targetEntries = assetsFile.assets.filter((a) => {
      if (a.kind !== "external") return false;
      return !(personalMetaMap.get(a.assetId)?.isArchived ?? false);
    });
  }

  const scan = scanInstallations(ctx, { allTargets: true });
  const enablementPathsByAssetId = new Map<AssetId, string[]>();
  for (const ev of scan.evaluations) {
    if (
      ev.ownership === "managed-active-library" &&
      ev.managedAssetId &&
      ev.enableState === "enabled"
    ) {
      const existing = enablementPathsByAssetId.get(ev.managedAssetId) ?? [];
      existing.push(ev.installPath);
      enablementPathsByAssetId.set(ev.managedAssetId, existing);
    }
  }

  const eligibleItems: UpdatePlanEligibleItem[] = [];
  const skippedItems: UpdatePlanSkippedItem[] = [];
  const needsManualReviewItems: UpdatePlanManualReviewItem[] = [];

  for (const entry of targetEntries) {
    const lock = lockByAssetId.get(entry.assetId);
    const policyMatrix = evaluateUpdatePolicyMatrix(
      entry.updatePolicy,
      assetsFile.defaultUpdatePolicy,
    );

    if (!lock || entry.kind !== "external") {
      if (!batch) {
        throw new StudioError(
          "INVALID_ARGUMENT",
          `资产 "${entry.skillName}" 不是具有上游锁的第三方受管原版资产`,
        );
      }
      continue;
    }

    // 1. Policy enforcement BEFORE touching anything
    if (batch && !policyMatrix.allowBatchUpdate) {
      skippedItems.push({
        assetId: entry.assetId,
        skillName: entry.skillName,
        effectivePolicy: policyMatrix.effectivePolicy,
        reason: `更新策略为 "${policyMatrix.effectivePolicy}"，已按策略排除出批量更新`,
      });
      continue;
    }

    if (!batch && !policyMatrix.allowSingleUpdateWithoutUnlock) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `资产 "${entry.skillName}" (${entry.assetId}) 当前处于锁定更新策略 (locked)，请先修改策略解锁后再执行单独更新`,
      );
    }

    let candidate = store?.getUpdateCandidate(entry.assetId) ?? null;

    if (!batch && policyMatrix.requiresManualCheckBeforeSingleUpdate && !candidate) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `资产 "${entry.skillName}" (${entry.assetId}) 当前处于暂停策略 (paused)，请先对该资产执行手动更新检查后再单独更新`,
      );
    }

    // 2. Real-time local tampering inspection on L2 managed directory
    const localIntegrity = inspectLocalExternalIntegrity(ctx, entry, lock);
    if (localIntegrity.localModified) {
      needsManualReviewItems.push({
        assetId: entry.assetId,
        skillName: entry.skillName,
        reason: "local-modified",
        message: `检测到本地受管目录存在未授权手改 ("${entry.skillName}")，已自动暂停升级以保护本地改动`,
      });
      continue;
    }

    // If no cached candidate yet for standard/cautious, run a pure read-only dryRun check
    if (!candidate) {
      const roCheck = await checkAssetUpdates(ctx.withDryRun(true), {
        assetIds: [entry.assetId],
      });
      const item = roCheck.results[0];
      if (item && item.status === "update-available" && item.candidateTreeSha256) {
        candidate = UpdateCandidateSchema.parse({
          assetId: entry.assetId,
          currentRevisionSha: item.currentRevisionSha,
          currentTreeSha256: item.currentTreeSha256,
          candidateRevisionSha: item.candidateRevisionSha,
          candidateTreeSha256: item.candidateTreeSha256,
          skippedTreeSha256: null,
          snoozedUntil: null,
          lastCheckStatus: item.status,
          lastCheckError: null,
          lastCheckedAt: item.lastCheckedAt,
        });
      }
    }

    if (!candidate?.candidateTreeSha256) {
      skippedItems.push({
        assetId: entry.assetId,
        skillName: entry.skillName,
        effectivePolicy: policyMatrix.effectivePolicy,
        reason:
          candidate?.lastCheckStatus === "check-failed"
            ? `上次检查失败 (${candidate.lastCheckError ?? "上游不可达"})`
            : "当前已是最新版本",
      });
      continue;
    }

    if (
      batch &&
      candidate.skippedTreeSha256 &&
      candidate.skippedTreeSha256 === candidate.candidateTreeSha256
    ) {
      skippedItems.push({
        assetId: entry.assetId,
        skillName: entry.skillName,
        effectivePolicy: policyMatrix.effectivePolicy,
        reason: `用户已设置跳过该候选版本 (${candidate.skippedTreeSha256.slice(0, 12)})`,
      });
      continue;
    }

    if (candidate.candidateTreeSha256 === lock.lockedTreeSha256) {
      skippedItems.push({
        assetId: entry.assetId,
        skillName: entry.skillName,
        effectivePolicy: policyMatrix.effectivePolicy,
        reason: "当前已是最新版本",
      });
      continue;
    }

    eligibleItems.push({
      assetId: entry.assetId,
      skillName: entry.skillName,
      effectivePolicy: policyMatrix.effectivePolicy,
      currentTreeSha256: lock.lockedTreeSha256,
      candidateTreeSha256: candidate.candidateTreeSha256,
      candidateRevisionSha: candidate.candidateRevisionSha,
      affectedEnablementPaths: enablementPathsByAssetId.get(entry.assetId) ?? [],
    });
  }

  const affectedWorkflows = collectTransitiveAffectedWorkflows(
    ctx,
    library,
    assetsFile.assets,
    eligibleItems,
  );

  const planDigest = computePlanDigest({
    libraryId: library.libraryId,
    batch,
    eligibleItems: eligibleItems.map((i) => ({
      assetId: i.assetId,
      currentTreeSha256: i.currentTreeSha256,
      candidateTreeSha256: i.candidateTreeSha256,
    })),
    skippedItems: skippedItems.map((i) => ({ assetId: i.assetId, reason: i.reason })),
    needsManualReviewItems: needsManualReviewItems.map((i) => ({
      assetId: i.assetId,
      reason: i.reason,
    })),
  });

  return {
    libraryId: library.libraryId,
    batch,
    eligibleItems,
    skippedItems,
    needsManualReviewItems,
    affectedWorkflows,
    planDigest,
  };
}

function applySingleUpstreamRevision(
  ctx: StudioEngineContext,
  input: {
    library: RegisteredLibrary;
    item: UpdatePlanEligibleItem;
    lock: ExternalCollectionLock;
    repoRootDir: string;
    commitSha: string | null;
    nowIso: string;
  },
): UpdateAppliedItem {
  const { library, item, lock, commitSha, nowIso } = input;
  const upstreamSkillDir =
    lock.skillSubPath === "."
      ? path.resolve(input.repoRootDir)
      : resolveSafeChildPath(input.repoRootDir, lock.skillSubPath);

  if (!fs.existsSync(upstreamSkillDir) || !fs.existsSync(path.join(upstreamSkillDir, "SKILL.md"))) {
    throw new StudioError(
      "UPSTREAM_UNREACHABLE",
      `上游缺少子路径 "${lock.skillSubPath}/SKILL.md"`,
      {
        details: { errorCategory: "UPSTREAM_MISSING" },
      },
    );
  }

  return ctx.withWriteLockSync(() => {
    const staged = ctx.managedStore.stageAndCommitExternalRevision(
      item.assetId,
      item.skillName,
      upstreamSkillDir,
      { commitSha },
    );

    const freshAssets = readLibraryAssetsFile(library.rootPath);
    writeLibraryAssetsFile(library.rootPath, {
      ...freshAssets,
      assets: freshAssets.assets.map((a) =>
        a.assetId === item.assetId ? { ...a, updatedAt: nowIso } : a,
      ),
    });

    const freshLocks = readCollectionsLockFile(library.rootPath);
    writeCollectionsLockFile(library.rootPath, {
      ...freshLocks,
      entries: freshLocks.entries.map((l) =>
        l.assetId === item.assetId
          ? {
              ...l,
              lockedCommitSha: commitSha,
              lockedTreeSha256: staged.treeSha256,
              lockedAt: nowIso,
            }
          : l,
      ),
    });

    const existingReview = ctx.sqliteStore.getReviewRecord(item.assetId);
    ctx.sqliteStore.upsertReviewRecord(
      ReviewRecordSchema.parse({
        assetId: item.assetId,
        collectedAt: existingReview?.collectedAt ?? nowIso,
        lastViewedAt: existingReview?.lastViewedAt ?? null,
        lastUpdatedAt: nowIso,
        lastReviewedAt: existingReview?.lastReviewedAt ?? null,
        verifiedInvocationState: existingReview?.verifiedInvocationState ?? "unknown",
        lastVerifiedInvokedAt: existingReview?.lastVerifiedInvokedAt ?? null,
      }),
    );

    ctx.sqliteStore.upsertUpdateCandidate(
      UpdateCandidateSchema.parse({
        assetId: item.assetId,
        currentRevisionSha: commitSha,
        currentTreeSha256: staged.treeSha256,
        candidateRevisionSha: null,
        candidateTreeSha256: null,
        skippedTreeSha256: null,
        snoozedUntil: null,
        lastCheckStatus: "up-to-date",
        lastCheckError: null,
        lastCheckedAt: nowIso,
      }),
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "update:apply",
      targetId: item.assetId,
      status: "ok",
      summary: `升级资产 "${item.skillName}" (${item.assetId}): ${lock.lockedTreeSha256.slice(0, 12)} -> ${staged.treeSha256.slice(0, 12)}`,
      nowIso,
    });

    return {
      assetId: item.assetId,
      skillName: item.skillName,
      previousTreeSha256: lock.lockedTreeSha256,
      newTreeSha256: staged.treeSha256,
      newCommitSha: commitSha,
      preservedEnablementPaths: item.affectedEnablementPaths,
    };
  });
}

/**
 * Execute single or batch atomic updates with per-item fault isolation, local-modification pause,
 * preservation of historical L2 revisions, original host enablement scope, and 100% Chinese personal metadata (`AC-03`, `AC-15`, `FR-012`).
 */
export async function executeUpdate(
  ctx: StudioEngineContext,
  input: {
    assetIds?: readonly AssetId[];
    batch?: boolean;
    planDigest?: string;
    nowIso?: string;
  } = {},
): Promise<ExecuteUpdateResult> {
  const currentPlan = await planUpdate(ctx, {
    ...(input.assetIds ? { assetIds: input.assetIds } : {}),
    ...(input.batch !== undefined ? { batch: input.batch } : {}),
  });

  if (input.planDigest !== undefined && input.planDigest !== currentPlan.planDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "更新预览计划已过期（本地状态或候选版本已发生变化），请重新预览并确认",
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
      executed: false,
      plan: currentPlan,
      succeeded: [],
      skipped: currentPlan.skippedItems,
      needsManualReview: currentPlan.needsManualReviewItems,
      failed: [],
      affectedWorkflows: currentPlan.affectedWorkflows,
    };
  }

  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const locksFile = readCollectionsLockFile(library.rootPath);
  const sourcesFile = readSourcesFile(library.rootPath);
  const lockByAssetId = new Map<AssetId, ExternalCollectionLock>(
    locksFile.entries.map((l) => [l.assetId, l]),
  );

  const succeeded: UpdateAppliedItem[] = [];
  const needsManualReview: UpdatePlanManualReviewItem[] = [...currentPlan.needsManualReviewItems];
  const failed: UpdateFailedItem[] = [];

  const assetById = new Map(
    readLibraryAssetsFile(library.rootPath).assets.map((a) => [a.assetId, a] as const),
  );

  const toFailedItem = (
    item: UpdatePlanEligibleItem,
    lockedTree: string,
    error: unknown,
  ): UpdateFailedItem => {
    const errMessage = error instanceof Error ? error.message : String(error);
    const errorCategory: UpstreamErrorCategory =
      error instanceof StudioError && typeof error.details?.errorCategory === "string"
        ? (error.details.errorCategory as UpstreamErrorCategory)
        : classifyUpstreamFailure(errMessage);
    return {
      assetId: item.assetId,
      skillName: item.skillName,
      errorCategory,
      message: errMessage,
      preservedTreeSha256: lockedTree,
    };
  };

  // Group eligible items by upstream (repo + branch) so each upstream is materialized only once,
  // while every asset inside a group still fails or succeeds independently.
  const groups = new Map<
    string,
    {
      parsed: ParsedSourceLocator;
      items: Array<{ item: UpdatePlanEligibleItem; lock: ExternalCollectionLock }>;
    }
  >();

  for (const item of currentPlan.eligibleItems) {
    const lock = lockByAssetId.get(item.assetId);
    if (!lock) {
      continue;
    }

    // Re-check local L2 tampering right before staging this item
    const localIntegrity = inspectLocalExternalIntegrity(
      ctx,
      { assetId: item.assetId, skillName: item.skillName },
      lock,
    );
    if (localIntegrity.localModified) {
      needsManualReview.push({
        assetId: item.assetId,
        skillName: item.skillName,
        reason: "local-modified",
        message: `执行前检测到本地受管目录被手改 ("${item.skillName}")，已自动暂停该项升级`,
      });
      continue;
    }

    const parsed = resolveSourceLocatorForLock(
      assetById.get(item.assetId) ?? {},
      lock,
      sourcesFile.sources,
    );
    const key = materializationGroupKey(parsed);
    const group = groups.get(key);
    if (group) {
      group.items.push({ item, lock });
    } else {
      groups.set(key, { parsed, items: [{ item, lock }] });
    }
  }

  for (const group of groups.values()) {
    const settled = new Set<AssetId>();
    try {
      await withMaterializedSource(ctx, group.parsed, (snapshot) => {
        for (const { item, lock } of group.items) {
          try {
            const applied = applySingleUpstreamRevision(ctx, {
              library,
              item,
              lock,
              repoRootDir: snapshot.repoRootDir,
              commitSha: snapshot.commitSha,
              nowIso,
            });
            succeeded.push(applied);
          } catch (error) {
            // Fault isolation: preserve this asset's existing working L2 revision and continue.
            failed.push(toFailedItem(item, lock.lockedTreeSha256, error));
          }
          settled.add(item.assetId);
        }
      });
    } catch (error) {
      // Upstream materialization failed: every not-yet-settled item keeps its working revision.
      for (const { item, lock } of group.items) {
        if (!settled.has(item.assetId)) {
          failed.push(toFailedItem(item, lock.lockedTreeSha256, error));
        }
      }
    }
  }

  return {
    executed: true,
    plan: currentPlan,
    succeeded,
    skipped: currentPlan.skippedItems,
    needsManualReview,
    failed,
    affectedWorkflows: currentPlan.affectedWorkflows,
  };
}
