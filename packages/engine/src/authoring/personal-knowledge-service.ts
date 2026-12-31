import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetKind,
  type AssetManifestEntry,
  type AssetStructuredOverview,
  type HostEnablementEvaluation,
  type LibraryId,
  type PersonalMetadata,
  PersonalMetadataSchema,
  type RegisteredLibrary,
  type ReviewRecord,
  ReviewRecordSchema,
  StudioError,
  type VerifiedInvocationState,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { runHealthDoctor } from "../diagnostics/doctor-service.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import { isPathInside, normalizeRealPath } from "../lib/fs-atomic.js";
import { computePlanDigest } from "../lib/tree-hash.js";
import {
  evaluateUpdatePolicyMatrix,
  shouldSurfaceUpdateAlert,
} from "../lifecycle/update-policy-service.js";
import {
  readCollectionsLockFile,
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
  writeCollectionsLockFile,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";
import { listLibraries } from "../storage/library-service.js";
import { computeTransitiveWorkflowReferrers } from "../workflows/workflow-impact-service.js";
import { buildAssetStructuredOverview } from "./editor-service.js";

export const DEFAULT_REVIEW_THRESHOLD_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface EnrichedLibraryAsset {
  readonly asset: AssetManifestEntry;
  readonly personalMeta: PersonalMetadata;
  readonly reviewRecord: ReviewRecord;
}

export interface AssetListQuery {
  readonly kind?: AssetKind;
  readonly search?: string;
  readonly category?: string;
  readonly includeArchived?: boolean;
  readonly onlyArchived?: boolean;
}

export interface ReverseWorkflowReference {
  readonly workflowAssetId: AssetId;
  readonly workflowSkillName: string;
  readonly slotKey: string;
}

export interface EnrichedAssetDetail extends EnrichedLibraryAsset {
  readonly activeEnablements: HostEnablementEvaluation[];
  readonly referencedByWorkflows: ReverseWorkflowReference[];
  readonly overview: AssetStructuredOverview;
}

export type ReviewReason = "stale-unreviewed" | "collected-never-enabled" | "upstream-updated";

export interface PeriodicReviewQueueItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly zhName?: string;
  readonly category?: string;
  readonly collectedAt: string;
  readonly lastViewedAt: string | null;
  readonly lastUpdatedAt: string | null;
  readonly lastReviewedAt: string | null;
  readonly verifiedInvocationState: VerifiedInvocationState;
  readonly lastVerifiedInvokedAt: string | null;
  readonly daysSinceLastActivity: number;
  readonly reviewReasons: ReviewReason[];
}

export interface RemoveAssetPlan {
  readonly libraryId: LibraryId;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly canRemove: boolean;
  readonly blockingEnablements: Array<{
    readonly hostId: string;
    readonly scope: string;
    readonly installPath: string;
  }>;
  readonly blockingWorkflows: ReverseWorkflowReference[];
  readonly filesToRemove: string[];
  readonly planDigest: string;
}

export interface LibraryOverviewSummary {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly registeredLibraries: RegisteredLibrary[];
  readonly assetCounts: {
    readonly totalActive: number;
    readonly archived: number;
    readonly byKind: Readonly<Record<AssetKind, number>>;
  };
  readonly pendingUpdatesCount: number;
  readonly healthIssuesCount: number;
  readonly externalInstallationsCount: number;
  readonly reviewDueCount: number;
  readonly reviewPreview: PeriodicReviewQueueItem[];
}

function buildDefaultPersonalMeta(
  libraryId: LibraryId,
  entry: AssetManifestEntry,
): PersonalMetadata {
  return PersonalMetadataSchema.parse({
    assetId: entry.assetId,
    libraryId,
    tags: [],
    isArchived: false,
    updatedAt: entry.updatedAt,
  });
}

function buildDefaultReviewRecord(entry: AssetManifestEntry): ReviewRecord {
  return ReviewRecordSchema.parse({
    assetId: entry.assetId,
    collectedAt: entry.createdAt,
    lastViewedAt: null,
    lastUpdatedAt: null,
    lastReviewedAt: null,
    verifiedInvocationState: "unknown",
    lastVerifiedInvokedAt: null,
  });
}

function matchesSearchQuery(item: EnrichedLibraryAsset, rawQuery: string): boolean {
  const terms = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (terms.length === 0) {
    return true;
  }

  const haystacks = [
    item.asset.skillName.toLowerCase(),
    item.personalMeta.zhName?.toLowerCase() ?? "",
    item.personalMeta.purposeSummary?.toLowerCase() ?? "",
    item.personalMeta.category?.toLowerCase() ?? "",
    item.personalMeta.notesMarkdown?.toLowerCase() ?? "",
    ...item.personalMeta.tags.map((tag) => tag.toLowerCase()),
  ];

  return terms.every((term) => haystacks.some((text) => text.includes(term)));
}

/**
 * List assets in the effective library with bilingual Chinese/English search & archive filtering.
 */
export function listLibraryAssets(
  ctx: StudioEngineContext,
  query: AssetListQuery = {},
): EnrichedLibraryAsset[] {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const store = ctx.getExistingSqliteStoreOrNull();
  const personalRows = store?.listPersonalMetadataByLibrary(library.libraryId) ?? [];
  const personalMap = new Map<AssetId, PersonalMetadata>(
    personalRows.map((row) => [row.assetId, row]),
  );
  const reviewMap =
    store?.listReviewRecordsByAssetIds(assetsFile.assets.map((a) => a.assetId)) ??
    new Map<AssetId, ReviewRecord>();

  const results: EnrichedLibraryAsset[] = [];

  for (const entry of assetsFile.assets) {
    const personalMeta =
      personalMap.get(entry.assetId) ?? buildDefaultPersonalMeta(library.libraryId, entry);

    if (query.onlyArchived) {
      if (!personalMeta.isArchived) continue;
    } else if (!query.includeArchived && personalMeta.isArchived) {
      continue;
    }

    if (query.kind && entry.kind !== query.kind) {
      continue;
    }

    if (query.category && (personalMeta.category ?? "") !== query.category) {
      continue;
    }

    const reviewRecord = reviewMap.get(entry.assetId) ?? buildDefaultReviewRecord(entry);
    const enriched: EnrichedLibraryAsset = {
      asset: entry,
      personalMeta,
      reviewRecord,
    };

    if (query.search && !matchesSearchQuery(enriched, query.search)) {
      continue;
    }

    results.push(enriched);
  }

  return results;
}

export function computeReverseWorkflowReferences(
  ctx: StudioEngineContext,
  library: RegisteredLibrary,
  assets: readonly AssetManifestEntry[],
  targetAssetId: AssetId,
): ReverseWorkflowReference[] {
  const transitive = computeTransitiveWorkflowReferrers(ctx, library, assets, targetAssetId);
  const byWorkflowAndSlot = new Map<string, ReverseWorkflowReference>();
  for (const item of transitive) {
    const key = `${item.workflowAssetId}:${item.slotKey}`;
    if (!byWorkflowAndSlot.has(key)) {
      byWorkflowAndSlot.set(key, {
        workflowAssetId: item.workflowAssetId,
        workflowSkillName: item.workflowSkillName,
        slotKey: item.slotKey,
      });
    }
  }
  return [...byWorkflowAndSlot.values()];
}

export function getLibraryAssetDetail(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; recordView?: boolean; nowIso?: string },
): EnrichedAssetDetail {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  const personalMeta =
    store?.getPersonalMetadata(entry.assetId) ?? buildDefaultPersonalMeta(library.libraryId, entry);
  let reviewRecord = store?.getReviewRecord(entry.assetId) ?? buildDefaultReviewRecord(entry);

  if (input.recordView !== false && !ctx.dryRun) {
    const nowIso = input.nowIso ?? new Date().toISOString();
    reviewRecord = ctx.withWriteLockSync(() =>
      ctx.sqliteStore.upsertReviewRecord({
        ...reviewRecord,
        lastViewedAt: nowIso,
      }),
    );
  }

  const scan = scanInstallations(ctx, { allTargets: true });
  const activeEnablements = scan.evaluations.filter(
    (ev) =>
      ev.ownership === "managed-active-library" &&
      ev.managedAssetId === entry.assetId &&
      ev.enableState === "enabled",
  );
  const referencedByWorkflows = computeReverseWorkflowReferences(
    ctx,
    library,
    assetsFile.assets,
    entry.assetId,
  );

  const overview = buildAssetStructuredOverview(ctx, {
    assetId: entry.assetId,
    ...(personalMeta.purposeSummary ? { personalSummary: personalMeta.purposeSummary } : {}),
  });

  return {
    asset: entry,
    personalMeta,
    reviewRecord,
    activeEnablements,
    referencedByWorkflows,
    overview,
  };
}

/**
 * Update personal Chinese metadata (zhName, purposeSummary, category, tags, notesMarkdown)
 * strictly isolated in L3 personal.sqlite so upstream upgrades never overwrite it (AC-03).
 */
export function updatePersonalMetadata(
  ctx: StudioEngineContext,
  input: {
    assetId: AssetId;
    zhName?: string;
    purposeSummary?: string;
    category?: string;
    tags?: readonly string[];
    notesMarkdown?: string;
    nowIso?: string;
  },
): PersonalMetadata {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const existing =
    ctx.getExistingSqliteStoreOrNull()?.getPersonalMetadata(input.assetId) ??
    buildDefaultPersonalMeta(library.libraryId, entry);

  const normalizeOptionalText = (next: string | undefined, prev: string | undefined) => {
    if (next === undefined) {
      return prev;
    }
    const trimmed = next.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  };

  const resolveNextNotes = (
    next: string | undefined,
    prev: string | undefined,
  ): string | undefined => {
    if (next === undefined) {
      return prev;
    }
    return next.trim().length > 0 ? next : undefined;
  };

  const nextZhName = normalizeOptionalText(input.zhName, existing.zhName);
  const nextPurpose = normalizeOptionalText(input.purposeSummary, existing.purposeSummary);
  const nextCategory = normalizeOptionalText(input.category, existing.category);
  const nextNotes = resolveNextNotes(input.notesMarkdown, existing.notesMarkdown);
  const nextTags =
    input.tags !== undefined
      ? [...new Set(input.tags.map((t) => t.trim()).filter((t) => t.length > 0))]
      : existing.tags;

  const updated = PersonalMetadataSchema.parse({
    assetId: entry.assetId,
    libraryId: library.libraryId,
    ...(nextZhName !== undefined ? { zhName: nextZhName } : {}),
    ...(nextPurpose !== undefined ? { purposeSummary: nextPurpose } : {}),
    ...(nextCategory !== undefined ? { category: nextCategory } : {}),
    tags: nextTags,
    ...(nextNotes !== undefined ? { notesMarkdown: nextNotes } : {}),
    isArchived: existing.isArchived,
    updatedAt: nowIso,
  });

  if (ctx.dryRun) {
    return updated;
  }

  return ctx.withWriteLockSync(() => ctx.sqliteStore.upsertPersonalMetadata(updated));
}

/**
 * Compute periodic review queue (default 30-day adjustable threshold).
 * Strictly reports `verifiedInvocationState: "unknown"` when lacking host runtime proof (AC-04).
 */
export function listPeriodicReviewQueue(
  ctx: StudioEngineContext,
  options: { thresholdDays?: number; nowMs?: number } = {},
): PeriodicReviewQueueItem[] {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  const configuredThreshold =
    options.thresholdDays ??
    store?.getSetting<number>("reviewThresholdDays", DEFAULT_REVIEW_THRESHOLD_DAYS) ??
    DEFAULT_REVIEW_THRESHOLD_DAYS;
  const nowMs = options.nowMs ?? Date.now();

  const activeAssets = listLibraryAssets(ctx, { includeArchived: false });
  const scan = scanInstallations(ctx, { allTargets: true });
  const enabledAssetIds = new Set<AssetId>(
    scan.evaluations
      .filter((ev) => ev.ownership === "managed-active-library" && ev.managedAssetId !== null)
      .map((ev) => ev.managedAssetId as AssetId),
  );

  const items: PeriodicReviewQueueItem[] = [];

  for (const { asset, personalMeta, reviewRecord } of activeAssets) {
    // Periodic review due state anchors on manual review / collection / version update / verified invocation;
    // merely opening the detail drawer (lastViewedAt) records view history without silently dismissing review.
    const candidateTimestamps = [
      reviewRecord.collectedAt,
      reviewRecord.lastUpdatedAt,
      reviewRecord.lastReviewedAt,
      reviewRecord.verifiedInvocationState === "verified"
        ? reviewRecord.lastVerifiedInvokedAt
        : null,
    ].filter((ts): ts is string => ts !== null);

    const latestActivityMs = Math.max(...candidateTimestamps.map((ts) => Date.parse(ts)));
    const daysSinceLastActivity = Math.max(0, Math.floor((nowMs - latestActivityMs) / MS_PER_DAY));

    const updateCandidate = store?.getUpdateCandidate(asset.assetId) ?? null;
    const reasons: ReviewReason[] = [];

    if (daysSinceLastActivity >= configuredThreshold) {
      reasons.push("stale-unreviewed");
      if (!enabledAssetIds.has(asset.assetId)) {
        reasons.push("collected-never-enabled");
      }
    }
    if (updateCandidate?.lastCheckStatus === "update-available") {
      reasons.push("upstream-updated");
    }

    if (reasons.length > 0) {
      items.push({
        assetId: asset.assetId,
        skillName: asset.skillName,
        kind: asset.kind,
        ...(personalMeta.zhName ? { zhName: personalMeta.zhName } : {}),
        ...(personalMeta.category ? { category: personalMeta.category } : {}),
        collectedAt: reviewRecord.collectedAt,
        lastViewedAt: reviewRecord.lastViewedAt,
        lastUpdatedAt: reviewRecord.lastUpdatedAt,
        lastReviewedAt: reviewRecord.lastReviewedAt,
        verifiedInvocationState: reviewRecord.verifiedInvocationState,
        lastVerifiedInvokedAt: reviewRecord.lastVerifiedInvokedAt,
        daysSinceLastActivity,
        reviewReasons: reasons,
      });
    }
  }

  return items.sort((a, b) => b.daysSinceLastActivity - a.daysSinceLastActivity);
}

export function markAssetReviewed(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; nowIso?: string },
): ReviewRecord {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const existing =
    ctx.getExistingSqliteStoreOrNull()?.getReviewRecord(entry.assetId) ??
    buildDefaultReviewRecord(entry);

  const nextRecord = ReviewRecordSchema.parse({
    ...existing,
    lastReviewedAt: nowIso,
  });

  if (ctx.dryRun) {
    return nextRecord;
  }

  return ctx.withWriteLockSync(() => {
    const saved = ctx.sqliteStore.upsertReviewRecord(nextRecord);
    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "asset:markReviewed",
      targetId: entry.assetId,
      status: "ok",
      summary: `标记资产 "${entry.skillName}" (${entry.assetId}) 已完成定期复核`,
      nowIso,
    });
    return saved;
  });
}

function isSymlinkStillOwnedByAsset(
  ctx: StudioEngineContext,
  libraryRoot: string,
  entry: AssetManifestEntry,
  installPath: string,
): boolean {
  const stat = fs.lstatSync(installPath, { throwIfNoEntry: false });
  if (!stat?.isSymbolicLink()) {
    return false;
  }
  const rawTarget = fs.readlinkSync(installPath);
  const resolvedCandidate = path.resolve(path.dirname(installPath), rawTarget);
  const managedFromCandidate = ctx.managedStore.parseManagedPath(resolvedCandidate);
  if (managedFromCandidate?.assetId === entry.assetId) {
    return true;
  }
  if (!fs.existsSync(installPath)) {
    return false;
  }
  const realTarget = fs.realpathSync(installPath);
  const managedFromReal = ctx.managedStore.parseManagedPath(realTarget);
  if (managedFromReal?.assetId === entry.assetId) {
    return true;
  }
  if (entry.kind !== "external") {
    const expectedSourceDir = normalizeRealPath(resolveLibrarySourceAssetDir(libraryRoot, entry));
    return realTarget === expectedSourceDir;
  }
  return false;
}

/**
 * Archive an asset out of the default view while preserving its content and history.
 * - Default (`disableEnablements = false`): preserves existing host symlinks untouched.
 * - With `disableEnablements = true`: checks reverse workflow references first (exit code 2 if referenced),
 *   then removes confirmed managed symlinks for this asset before archiving (AC-05).
 */
export function archiveAsset(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; disableEnablements?: boolean; nowIso?: string },
): { isArchived: true; disabledPaths: string[]; personalMeta: PersonalMetadata } {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const disableEnablements = input.disableEnablements ?? false;
  const nowIso = input.nowIso ?? new Date().toISOString();

  return ctx.withWriteLockSync(() => {
    const assetsFile = readLibraryAssetsFile(library.rootPath);
    const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
    if (!entry) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
    }

    const disabledPaths: string[] = [];
    if (disableEnablements) {
      const refs = computeReverseWorkflowReferences(ctx, library, assetsFile.assets, entry.assetId);
      if (refs.length > 0) {
        const refNames = refs.map((r) => `${r.workflowSkillName}(${r.workflowAssetId})`).join(", ");
        throw new StudioError(
          "DEPENDENCY_REFERENCED",
          `拒绝停用资产 "${entry.skillName}"：该资产仍被组合工作流引用 [${refNames}]`,
          { details: { referencedByWorkflows: refs } },
        );
      }

      const scan = scanInstallations(ctx, { allTargets: true });
      for (const ev of scan.evaluations) {
        if (ev.ownership === "managed-active-library" && ev.managedAssetId === entry.assetId) {
          disabledPaths.push(ev.installPath);
        }
      }
    }

    const existing =
      ctx.getExistingSqliteStoreOrNull()?.getPersonalMetadata(entry.assetId) ??
      buildDefaultPersonalMeta(library.libraryId, entry);

    const nextMeta = PersonalMetadataSchema.parse({
      ...existing,
      isArchived: true,
      updatedAt: nowIso,
    });

    if (ctx.dryRun) {
      return { isArchived: true, disabledPaths, personalMeta: nextMeta };
    }

    for (const installPath of disabledPaths) {
      if (isSymlinkStillOwnedByAsset(ctx, library.rootPath, entry, installPath)) {
        fs.unlinkSync(installPath);
        ctx.sqliteStore.deleteManagedLinkHint(installPath);
      }
    }

    const saved = ctx.sqliteStore.upsertPersonalMetadata(nextMeta);
    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "asset:archive",
      targetId: entry.assetId,
      status: "ok",
      summary: `归档资产 "${entry.skillName}" (停用链接数: ${disabledPaths.length})`,
      nowIso,
    });
    return { isArchived: true, disabledPaths, personalMeta: saved };
  });
}

export function unarchiveAsset(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; nowIso?: string },
): { isArchived: false; personalMeta: PersonalMetadata } {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const existing =
    ctx.getExistingSqliteStoreOrNull()?.getPersonalMetadata(entry.assetId) ??
    buildDefaultPersonalMeta(library.libraryId, entry);

  const nextMeta = PersonalMetadataSchema.parse({
    ...existing,
    isArchived: false,
    updatedAt: nowIso,
  });

  if (ctx.dryRun) {
    return { isArchived: false, personalMeta: nextMeta };
  }

  return ctx.withWriteLockSync(() => {
    const saved = ctx.sqliteStore.upsertPersonalMetadata(nextMeta);
    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "asset:unarchive",
      targetId: entry.assetId,
      status: "ok",
      summary: `取消归档资产 "${entry.skillName}"`,
      nowIso,
    });
    return { isArchived: false, personalMeta: saved };
  });
}

/**
 * Pure read-only removal plan checking active host enablements and reverse workflow references.
 */
export function planRemoveAsset(
  ctx: StudioEngineContext,
  input: { assetId: AssetId },
): RemoveAssetPlan {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const scan = scanInstallations(ctx, { allTargets: true });
  const blockingEnablements = scan.evaluations
    .filter(
      (ev) => ev.ownership === "managed-active-library" && ev.managedAssetId === entry.assetId,
    )
    .map((ev) => ({
      hostId: ev.hostId,
      scope: ev.scope,
      installPath: ev.installPath,
    }));

  const blockingWorkflows = computeReverseWorkflowReferences(
    ctx,
    library,
    assetsFile.assets,
    entry.assetId,
  );

  const filesToRemove: string[] = [];
  if (entry.kind === "external") {
    filesToRemove.push(ctx.managedStore.getExternalAssetRoot(entry.assetId));
  } else {
    filesToRemove.push(resolveLibrarySourceAssetDir(library.rootPath, entry));
    filesToRemove.push(ctx.managedStore.getSnapshotAssetRoot(entry.assetId));
  }

  const canRemove = blockingEnablements.length === 0 && blockingWorkflows.length === 0;
  const planDigest = computePlanDigest({
    libraryId: library.libraryId,
    assetId: entry.assetId,
    skillName: entry.skillName,
    kind: entry.kind,
    sourceRef: entry.sourceRef,
    canRemove,
    blockingEnablements,
    blockingWorkflows,
  });

  return {
    libraryId: library.libraryId,
    assetId: entry.assetId,
    skillName: entry.skillName,
    kind: entry.kind,
    canRemove,
    blockingEnablements,
    blockingWorkflows,
    filesToRemove,
    planDigest,
  };
}

/**
 * Execute controlled removal of a managed asset after verifying 0 active enablements,
 * 0 workflow references, and matching `planDigest` (returns exitCode 2 on conflict/drift).
 */
export function executeRemoveAsset(
  ctx: StudioEngineContext,
  input: {
    assetId: AssetId;
    planDigest?: string;
    disableEnablements?: boolean;
    nowIso?: string;
  },
): { removed: boolean; disabledPaths: string[]; plan: RemoveAssetPlan } {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  return ctx.withWriteLockSync(() => {
    const currentPlan = planRemoveAsset(ctx, { assetId: input.assetId });

    if (currentPlan.blockingWorkflows.length > 0) {
      const refSummary = currentPlan.blockingWorkflows
        .map((wf) => `${wf.workflowSkillName}(${wf.workflowAssetId})`)
        .join(", ");
      throw new StudioError(
        "DEPENDENCY_REFERENCED",
        `拒绝移除资产 "${currentPlan.skillName}"：仍被组合工作流依赖引用 [${refSummary}]`,
        {
          details: {
            blockingWorkflows: currentPlan.blockingWorkflows,
            blockingEnablements: currentPlan.blockingEnablements,
          },
        },
      );
    }

    if (currentPlan.blockingEnablements.length > 0 && !input.disableEnablements) {
      const enableSummary = currentPlan.blockingEnablements
        .map((e) => `${e.hostId}:${e.installPath}`)
        .join(", ");
      throw new StudioError(
        "ACTIVE_ENABLEMENT_BLOCKED",
        `拒绝移除资产 "${currentPlan.skillName}"：该资产在宿主目标仍处于启用状态 [${enableSummary}]，请先停用`,
        {
          details: {
            blockingEnablements: currentPlan.blockingEnablements,
            blockingWorkflows: currentPlan.blockingWorkflows,
          },
        },
      );
    }

    if (input.planDigest !== undefined && input.planDigest !== currentPlan.planDigest) {
      throw new StudioError(
        "PLAN_DIGEST_MISMATCH",
        "资产移除预览计划已过期（现场状态发生漂移），请重新预览并确认",
        {
          details: {
            expectedPlanDigest: currentPlan.planDigest,
            receivedPlanDigest: input.planDigest,
          },
        },
      );
    }

    const disabledPaths: string[] = [];
    if (ctx.dryRun) {
      return {
        removed: false,
        disabledPaths: input.disableEnablements
          ? currentPlan.blockingEnablements.map((e) => e.installPath)
          : [],
        plan: currentPlan,
      };
    }

    const assetsFile = readLibraryAssetsFile(library.rootPath);
    const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
    if (!entry) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
    }

    if (input.disableEnablements && currentPlan.blockingEnablements.length > 0) {
      for (const item of currentPlan.blockingEnablements) {
        if (isSymlinkStillOwnedByAsset(ctx, library.rootPath, entry, item.installPath)) {
          fs.unlinkSync(item.installPath);
          ctx.sqliteStore.deleteManagedLinkHint(item.installPath);
          disabledPaths.push(item.installPath);
        }
      }
    }

    writeLibraryAssetsFile(library.rootPath, {
      ...assetsFile,
      assets: assetsFile.assets.filter((a) => a.assetId !== entry.assetId),
    });

    if (entry.kind === "external") {
      const locks = readCollectionsLockFile(library.rootPath);
      writeCollectionsLockFile(library.rootPath, {
        ...locks,
        entries: locks.entries.filter((l) => l.assetId !== entry.assetId),
      });
    } else {
      const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
      if (isPathInside(sourceDir, library.rootPath)) {
        fs.rmSync(sourceDir, { recursive: true, force: true });
        // Clean empty variant parent folder `variants/<assetId>` if applicable
        const parentDir = path.dirname(sourceDir);
        if (
          path.basename(parentDir) === entry.assetId &&
          isPathInside(parentDir, library.rootPath) &&
          fs.existsSync(parentDir) &&
          fs.readdirSync(parentDir).length === 0
        ) {
          fs.rmdirSync(parentDir);
        }
      }
    }

    ctx.managedStore.removeAssetStorage(entry.assetId);

    const store = ctx.sqliteStore;
    store.deletePersonalMetadata(entry.assetId);
    store.deleteReviewRecord(entry.assetId);
    store.deleteUpdateCandidate(entry.assetId);
    store.deleteManagedLinkHintsForAsset(entry.assetId);
    store.deleteWorkflowBindingsForWorkflow(library.libraryId, entry.assetId);
    store.appendOperationLog({
      libraryId: library.libraryId,
      operation: "asset:remove",
      targetId: entry.assetId,
      status: "ok",
      summary: `从当前资产库安全移除资产 "${entry.skillName}" (${entry.assetId})`,
      nowIso,
    });

    return { removed: true, disabledPaths, plan: currentPlan };
  });
}

/**
 * Aggregated read-only overview dashboard summary for Desktop Overview view.
 */
export function getLibraryOverviewSummary(ctx: StudioEngineContext): LibraryOverviewSummary {
  const registeredLibraries = listLibraries(ctx);
  const activeLibrary = ctx.resolveEffectiveLibrary({ requireActive: false });
  const scan = scanInstallations(ctx, { allTargets: true });
  const doctor = runHealthDoctor(ctx, { allTargets: true });

  const healthIssuesCount = doctor.totalIssues;
  const externalInstallationsCount =
    scan.summary.byOwnership["external-symlink"] + scan.summary.byOwnership["external-directory"];

  if (!activeLibrary) {
    return {
      activeLibrary: null,
      registeredLibraries,
      assetCounts: {
        totalActive: 0,
        archived: 0,
        byKind: { native: 0, adapted: 0, external: 0, composite: 0 },
      },
      pendingUpdatesCount: 0,
      healthIssuesCount,
      externalInstallationsCount,
      reviewDueCount: 0,
      reviewPreview: [],
    };
  }

  const allAssets = listLibraryAssets(ctx, { includeArchived: true });
  const byKind: Record<AssetKind, number> = {
    native: 0,
    adapted: 0,
    external: 0,
    composite: 0,
  };
  let totalActive = 0;
  let archived = 0;
  let pendingUpdatesCount = 0;
  const store = ctx.getExistingSqliteStoreOrNull();
  const { defaultUpdatePolicy } = readLibraryAssetsFile(activeLibrary.rootPath);
  const nowMs = Date.now();

  for (const item of allAssets) {
    if (item.personalMeta.isArchived) {
      archived++;
    } else {
      totalActive++;
      byKind[item.asset.kind]++;
      const candidate = store?.getUpdateCandidate(item.asset.assetId);
      // Same alert rules as the update center: locked/paused, skipped, and snoozed items are silent.
      if (
        candidate &&
        shouldSurfaceUpdateAlert(
          evaluateUpdatePolicyMatrix(item.asset.updatePolicy, defaultUpdatePolicy),
          candidate,
          nowMs,
        )
      ) {
        pendingUpdatesCount++;
      }
    }
  }

  const reviewQueue = listPeriodicReviewQueue(ctx);

  return {
    activeLibrary,
    registeredLibraries,
    assetCounts: {
      totalActive,
      archived,
      byKind,
    },
    pendingUpdatesCount,
    healthIssuesCount,
    externalInstallationsCount,
    reviewDueCount: reviewQueue.length,
    reviewPreview: reviewQueue.slice(0, 5),
  };
}
