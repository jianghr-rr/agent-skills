import {
  checkAssetUpdates,
  executeRollback,
  executeUpdate,
  getAssetUpdateDiff,
  listAssetRollbackHistory,
  listCachedAssetUpdateItems,
  planUpdate,
  setUpdatePolicy,
  skipUpdateCandidate,
  snoozeUpdateAlert,
} from "@skill-studio/engine";
import {
  IpcRollbackExecuteRequestSchema,
  IpcRollbackListHistoryRequestSchema,
  IpcUpdateCheckRequestSchema,
  IpcUpdateExecuteRequestSchema,
  IpcUpdateGetDiffRequestSchema,
  IpcUpdatePlanBatchRequestSchema,
  IpcUpdateSetPolicyRequestSchema,
  IpcUpdateSkipCandidateRequestSchema,
  IpcUpdateSnoozeRequestSchema,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

/**
 * Register all User Story 3 IPC handlers (Subpath Update Check, File-Level Diff,
 * Four-Level Update Policy, Candidate Skip & Snooze, Batch Update Plan & Execute,
 * and Single-Asset Historical Rollback).
 */
export function registerUs3UpdateHandlers(router: StudioIpcRouter): void {
  router.register("update:check", IpcUpdateCheckRequestSchema, async (ctx, payload) => {
    if (payload?.cachedOnly) {
      return listCachedAssetUpdateItems(ctx);
    }
    const live = await checkAssetUpdates(ctx, {
      ...(payload?.assetIds ? { assetIds: payload.assetIds } : {}),
    });
    // Merge with cached snapshot so paused or unselected assets remain visible in UpdatesView
    const fullSnapshot = listCachedAssetUpdateItems(ctx);
    const liveById = new Map(live.results.map((r) => [r.assetId, r]));
    return {
      libraryId: live.libraryId,
      defaultUpdatePolicy: live.defaultUpdatePolicy,
      skippedPausedAssetIds: live.skippedPausedAssetIds,
      results: fullSnapshot.results.map((item) => liveById.get(item.assetId) ?? item),
    };
  });

  router.register("update:getDiff", IpcUpdateGetDiffRequestSchema, async (ctx, payload) => {
    return await getAssetUpdateDiff(ctx, { assetId: payload.assetId });
  });

  router.register("update:planBatch", IpcUpdatePlanBatchRequestSchema, async (ctx, payload) => {
    return await planUpdate(ctx, {
      ...(payload.assetIds ? { assetIds: payload.assetIds } : {}),
      batch: payload.batch,
    });
  });

  router.register("rollback:listHistory", IpcRollbackListHistoryRequestSchema, (ctx, payload) => {
    return listAssetRollbackHistory(ctx, { assetId: payload.assetId });
  });

  router.register("update:setPolicy", IpcUpdateSetPolicyRequestSchema, (ctx, payload) => {
    return setUpdatePolicy(ctx, {
      target: payload.target,
      policy: payload.policy,
    });
  });

  router.register("update:skipCandidate", IpcUpdateSkipCandidateRequestSchema, (ctx, payload) => {
    return skipUpdateCandidate(ctx, {
      assetId: payload.assetId,
      candidateTreeSha256: payload.candidateTreeSha256,
    });
  });

  router.register("update:snooze", IpcUpdateSnoozeRequestSchema, (ctx, payload) => {
    return snoozeUpdateAlert(ctx, {
      assetId: payload.assetId,
      snoozeHours: payload.snoozeHours,
    });
  });

  router.register("update:execute", IpcUpdateExecuteRequestSchema, async (ctx, payload) => {
    return await executeUpdate(ctx, {
      ...(payload.assetIds ? { assetIds: payload.assetIds } : {}),
      batch: payload.batch,
      planDigest: payload.planDigest,
    });
  });

  router.register("rollback:execute", IpcRollbackExecuteRequestSchema, (ctx, payload) => {
    return executeRollback(ctx, {
      assetId: payload.assetId,
      targetRevisionOrSnapshotId: payload.targetRevisionOrSnapshotId,
      planDigest: payload.planDigest,
    });
  });
}
