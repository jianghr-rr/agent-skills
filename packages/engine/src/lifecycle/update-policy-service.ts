import {
  type AssetId,
  AssetIdSchema,
  type ConcreteUpdatePolicy,
  ConcreteUpdatePolicySchema,
  Sha256HexSchema,
  StudioError,
  type UpdateCandidate,
  UpdateCandidateSchema,
  type UpdatePolicy,
  UpdatePolicySchema,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import {
  readCollectionsLockFile,
  readLibraryAssetsFile,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";

export interface EffectiveUpdatePolicyMatrix {
  readonly configuredPolicy: UpdatePolicy;
  readonly globalDefaultPolicy: ConcreteUpdatePolicy;
  readonly effectivePolicy: ConcreteUpdatePolicy;
  readonly allowPeriodicCheck: boolean;
  readonly allowAlertNotification: boolean;
  readonly allowBatchUpdate: boolean;
  readonly allowSingleUpdateWithoutUnlock: boolean;
  readonly requiresManualCheckBeforeSingleUpdate: boolean;
}

/**
 * Evaluate the four-level update policy matrix (`standard` / `cautious` / `locked` / `paused`)
 * with per-asset override priority over global default (`AC-14`, `FR-011`).
 */
export function evaluateUpdatePolicyMatrix(
  configuredPolicy: UpdatePolicy,
  globalDefaultPolicy: ConcreteUpdatePolicy,
): EffectiveUpdatePolicyMatrix {
  const effectivePolicy: ConcreteUpdatePolicy =
    configuredPolicy === "inherit" ? globalDefaultPolicy : configuredPolicy;

  switch (effectivePolicy) {
    case "standard":
      return {
        configuredPolicy,
        globalDefaultPolicy,
        effectivePolicy,
        allowPeriodicCheck: true,
        allowAlertNotification: true,
        allowBatchUpdate: true,
        allowSingleUpdateWithoutUnlock: true,
        requiresManualCheckBeforeSingleUpdate: false,
      };
    case "cautious":
      return {
        configuredPolicy,
        globalDefaultPolicy,
        effectivePolicy,
        allowPeriodicCheck: true,
        allowAlertNotification: true,
        allowBatchUpdate: false,
        allowSingleUpdateWithoutUnlock: true,
        requiresManualCheckBeforeSingleUpdate: false,
      };
    case "locked":
      return {
        configuredPolicy,
        globalDefaultPolicy,
        effectivePolicy,
        allowPeriodicCheck: true,
        allowAlertNotification: false,
        allowBatchUpdate: false,
        allowSingleUpdateWithoutUnlock: false,
        requiresManualCheckBeforeSingleUpdate: false,
      };
    case "paused":
      return {
        configuredPolicy,
        globalDefaultPolicy,
        effectivePolicy,
        allowPeriodicCheck: false,
        allowAlertNotification: false,
        allowBatchUpdate: false,
        allowSingleUpdateWithoutUnlock: true,
        requiresManualCheckBeforeSingleUpdate: true,
      };
  }
}

export function shouldSurfaceUpdateAlert(
  policyMatrix: EffectiveUpdatePolicyMatrix,
  candidate: Pick<
    UpdateCandidate,
    "lastCheckStatus" | "candidateTreeSha256" | "skippedTreeSha256" | "snoozedUntil"
  >,
  nowMs = Date.now(),
): boolean {
  if (!policyMatrix.allowAlertNotification) {
    return false;
  }
  if (
    candidate.lastCheckStatus !== "update-available" &&
    candidate.lastCheckStatus !== "local-modified"
  ) {
    return false;
  }
  if (
    candidate.candidateTreeSha256 &&
    candidate.skippedTreeSha256 &&
    candidate.candidateTreeSha256 === candidate.skippedTreeSha256
  ) {
    return false;
  }
  if (candidate.snoozedUntil) {
    const untilMs = Date.parse(candidate.snoozedUntil);
    if (!Number.isNaN(untilMs) && untilMs > nowMs) {
      return false;
    }
  }
  return true;
}

/**
 * Configure global default update policy or single-asset override policy in L1 `library-assets.json`.
 */
export function setUpdatePolicy(
  ctx: StudioEngineContext,
  input: { target: AssetId | "global"; policy: UpdatePolicy; nowIso?: string },
): {
  target: AssetId | "global";
  policy: UpdatePolicy;
  defaultUpdatePolicy: ConcreteUpdatePolicy;
} {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const validPolicy = UpdatePolicySchema.parse(input.policy);
  const nowIso = input.nowIso ?? new Date().toISOString();
  const assetsFile = readLibraryAssetsFile(library.rootPath);

  if (input.target === "global") {
    if (validPolicy === "inherit") {
      throw new StudioError(
        "INVALID_ARGUMENT",
        '全局默认更新策略必须为具体策略 ("standard" | "cautious" | "locked" | "paused")，不得设为 "inherit"',
      );
    }
    const concrete = ConcreteUpdatePolicySchema.parse(validPolicy);
    if (ctx.dryRun) {
      return { target: "global", policy: concrete, defaultUpdatePolicy: concrete };
    }
    return ctx.withWriteLockSync(() => {
      const fresh = readLibraryAssetsFile(library.rootPath);
      writeLibraryAssetsFile(library.rootPath, {
        ...fresh,
        defaultUpdatePolicy: concrete,
      });
      ctx.sqliteStore.appendOperationLog({
        libraryId: library.libraryId,
        operation: "update:setGlobalPolicy",
        targetId: "global",
        status: "ok",
        summary: `设置全局默认更新策略为 "${concrete}"`,
        nowIso,
      });
      return { target: "global", policy: concrete, defaultUpdatePolicy: concrete };
    });
  }

  const validAssetId = AssetIdSchema.parse(input.target);
  const targetEntry = assetsFile.assets.find((a) => a.assetId === validAssetId);
  if (!targetEntry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${validAssetId}`);
  }

  if (ctx.dryRun) {
    return {
      target: validAssetId,
      policy: validPolicy,
      defaultUpdatePolicy: assetsFile.defaultUpdatePolicy,
    };
  }

  return ctx.withWriteLockSync(() => {
    const fresh = readLibraryAssetsFile(library.rootPath);
    writeLibraryAssetsFile(library.rootPath, {
      ...fresh,
      assets: fresh.assets.map((a) =>
        a.assetId === validAssetId ? { ...a, updatePolicy: validPolicy, updatedAt: nowIso } : a,
      ),
    });
    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "update:setAssetPolicy",
      targetId: validAssetId,
      status: "ok",
      summary: `设置资产 "${targetEntry.skillName}" (${validAssetId}) 更新策略为 "${validPolicy}"`,
      nowIso,
    });
    return {
      target: validAssetId,
      policy: validPolicy,
      defaultUpdatePolicy: fresh.defaultUpdatePolicy,
    };
  });
}

function getOrSeedCandidateRecord(
  ctx: StudioEngineContext,
  assetId: AssetId,
  nowIso: string,
): UpdateCandidate {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const existing = ctx.getExistingSqliteStoreOrNull()?.getUpdateCandidate(assetId) ?? null;
  if (existing) {
    return existing;
  }

  const locksFile = readCollectionsLockFile(library.rootPath);
  const lock = locksFile.entries.find((e) => e.assetId === assetId);
  if (!lock) {
    throw new StudioError(
      "NOT_FOUND",
      `未找到资产 ${assetId} 的第三方版本锁记录，无法配置候选版本跳过或延后`,
    );
  }

  return UpdateCandidateSchema.parse({
    assetId,
    currentRevisionSha: lock.lockedCommitSha,
    currentTreeSha256: lock.lockedTreeSha256,
    candidateRevisionSha: null,
    candidateTreeSha256: null,
    skippedTreeSha256: null,
    snoozedUntil: null,
    lastCheckStatus: "up-to-date",
    lastCheckError: null,
    lastCheckedAt: nowIso,
  });
}

/**
 * Mark or clear a skipped upstream candidate `treeSha256` for an asset (AC-14).
 */
export function skipUpdateCandidate(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; candidateTreeSha256: string | null; nowIso?: string },
): UpdateCandidate {
  const validAssetId = AssetIdSchema.parse(input.assetId);
  const validSha =
    input.candidateTreeSha256 === null ? null : Sha256HexSchema.parse(input.candidateTreeSha256);
  const nowIso = input.nowIso ?? new Date().toISOString();

  const base = getOrSeedCandidateRecord(ctx, validAssetId, nowIso);
  const updated = UpdateCandidateSchema.parse({
    ...base,
    skippedTreeSha256: validSha,
  });

  if (ctx.dryRun) {
    return updated;
  }

  return ctx.withWriteLockSync(() => ctx.sqliteStore.upsertUpdateCandidate(updated));
}

/**
 * Snooze update alert notifications for an asset for `snoozeHours` (`0` clears snooze) (AC-14).
 */
export function snoozeUpdateAlert(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; snoozeHours: number; nowMs?: number },
): UpdateCandidate {
  const validAssetId = AssetIdSchema.parse(input.assetId);
  if (!Number.isFinite(input.snoozeHours) || input.snoozeHours < 0) {
    throw new StudioError("INVALID_ARGUMENT", "`snoozeHours` 必须为非负数值");
  }

  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const snoozedUntil =
    input.snoozeHours === 0 ? null : new Date(nowMs + input.snoozeHours * 3_600_000).toISOString();

  const base = getOrSeedCandidateRecord(ctx, validAssetId, nowIso);
  const updated = UpdateCandidateSchema.parse({
    ...base,
    snoozedUntil,
  });

  if (ctx.dryRun) {
    return updated;
  }

  return ctx.withWriteLockSync(() => ctx.sqliteStore.upsertUpdateCandidate(updated));
}
