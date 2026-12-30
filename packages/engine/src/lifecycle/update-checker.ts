import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  type ConcreteUpdatePolicy,
  type ExternalCollectionLock,
  type LibraryId,
  type SourceRecord,
  StudioError,
  type UpdateCandidate,
  UpdateCandidateSchema,
  type UpdateCheckStatus,
  type UpdatePolicy,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { isSameOrInsidePath, resolveSafeChildPath } from "../lib/fs-atomic.js";
import { computeDirectoryTreeSha256 } from "../lib/tree-hash.js";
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
} from "../storage/library-manifest-store.js";
import { evaluateUpdatePolicyMatrix, shouldSurfaceUpdateAlert } from "./update-policy-service.js";

export interface AssetUpdateCheckItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly zhName?: string;
  readonly configuredPolicy: UpdatePolicy;
  readonly effectivePolicy: ConcreteUpdatePolicy;
  readonly status: UpdateCheckStatus;
  readonly currentRevisionSha: string | null;
  readonly currentTreeSha256: string;
  readonly candidateRevisionSha: string | null;
  readonly candidateTreeSha256: string | null;
  readonly skippedTreeSha256: string | null;
  readonly snoozedUntil: string | null;
  readonly shouldAlert: boolean;
  readonly localModified: boolean;
  readonly errorCategory: UpstreamErrorCategory | null;
  readonly errorMessage: string | null;
  readonly lastCheckedAt: string;
}

export interface CheckAssetUpdatesResult {
  readonly libraryId: LibraryId;
  readonly defaultUpdatePolicy: ConcreteUpdatePolicy;
  readonly results: AssetUpdateCheckItem[];
  readonly skippedPausedAssetIds: AssetId[];
}

export interface FileDiffItem {
  readonly path: string;
  readonly status: "added" | "modified" | "deleted";
  readonly beforeContent: string | null;
  readonly afterContent: string | null;
  readonly unifiedPatch: string;
}

export interface AssetUpdateDiffResult {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly currentTreeSha256: string;
  readonly candidateTreeSha256: string;
  readonly localModified: boolean;
  readonly files: FileDiffItem[];
  readonly unifiedDiff: string;
}

export function inspectLocalExternalIntegrity(
  ctx: StudioEngineContext,
  entry: Pick<AssetManifestEntry, "assetId" | "skillName">,
  lock: Pick<ExternalCollectionLock, "lockedTreeSha256">,
): { currentDir: string; localModified: boolean; actualLocalTreeSha256: string | null } {
  const currentDir = ctx.managedStore.getExternalCurrentSkillLink(entry.assetId, entry.skillName);
  if (!fs.existsSync(currentDir)) {
    return { currentDir, localModified: true, actualLocalTreeSha256: null };
  }
  try {
    const actualSha = computeDirectoryTreeSha256(currentDir);
    return {
      currentDir,
      localModified: actualSha !== lock.lockedTreeSha256,
      actualLocalTreeSha256: actualSha,
    };
  } catch {
    return { currentDir, localModified: true, actualLocalTreeSha256: null };
  }
}

function collectRelativeTextFilesMap(rootDir: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  if (!fs.existsSync(rootDir)) {
    return out;
  }
  const realRoot = fs.realpathSync(rootDir);
  const excluded = new Set([".git", ".DS_Store"]);

  function walk(currentDir: string, relPrefix: string): void {
    const entries = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .filter((e) => !excluded.has(e.name))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      const full = path.join(currentDir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) {
        const rawTarget = fs.readlinkSync(full);
        const resolved = path.resolve(currentDir, rawTarget);
        if (path.isAbsolute(rawTarget) || !isSameOrInsidePath(resolved, realRoot)) {
          throw new StudioError("VALIDATION_FAILED", `差异计算阻断：越界符号链接 "${rel}"`);
        }
        out.set(rel, Buffer.from(`symlink -> ${rawTarget}\n`, "utf8"));
        continue;
      }
      if (stat.isDirectory()) {
        walk(full, rel);
        continue;
      }
      if (stat.isFile()) {
        out.set(rel, fs.readFileSync(full));
      }
    }
  }

  walk(realRoot, "");
  return out;
}

function isLikelyBinaryBuffer(buf: Buffer): boolean {
  const checkLen = Math.min(buf.byteLength, 4096);
  for (let i = 0; i < checkLen; i++) {
    if (buf[i] === 0) {
      return true;
    }
  }
  return false;
}

function buildSimpleUnifiedFilePatch(
  relPath: string,
  beforeText: string | null,
  afterText: string | null,
): string {
  const headerA = beforeText === null ? "--- /dev/null" : `--- a/${relPath}`;
  const headerB = afterText === null ? "+++ /dev/null" : `+++ b/${relPath}`;
  const beforeLines =
    beforeText === null ? [] : beforeText.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const afterLines =
    afterText === null ? [] : afterText.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");

  // Compact prefix/suffix trimming unified hunk
  let prefix = 0;
  while (
    prefix < beforeLines.length &&
    prefix < afterLines.length &&
    beforeLines[prefix] === afterLines[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    beforeLines.length - 1 - suffix >= prefix &&
    afterLines.length - 1 - suffix >= prefix &&
    beforeLines[beforeLines.length - 1 - suffix] === afterLines[afterLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const contextBeforeStart = Math.max(0, prefix - 2);
  const contextAfterEndBefore = Math.min(beforeLines.length, beforeLines.length - suffix + 2);
  const contextAfterEndAfter = Math.min(afterLines.length, afterLines.length - suffix + 2);

  const bodyLines: string[] = [];
  for (let i = contextBeforeStart; i < prefix; i++) {
    bodyLines.push(` ${beforeLines[i] ?? ""}`);
  }
  for (let i = prefix; i < beforeLines.length - suffix; i++) {
    bodyLines.push(`-${beforeLines[i] ?? ""}`);
  }
  for (let i = prefix; i < afterLines.length - suffix; i++) {
    bodyLines.push(`+${afterLines[i] ?? ""}`);
  }
  const trailingCount = contextAfterEndBefore - (beforeLines.length - suffix);
  for (let k = 0; k < trailingCount; k++) {
    const line = afterLines[afterLines.length - suffix + k];
    if (line !== undefined && afterLines.length - suffix + k < contextAfterEndAfter) {
      bodyLines.push(` ${line}`);
    }
  }

  const oldStart = beforeLines.length === 0 ? 0 : contextBeforeStart + 1;
  const oldCount = beforeLines.length === 0 ? 0 : contextAfterEndBefore - contextBeforeStart;
  const newStart = afterLines.length === 0 ? 0 : contextBeforeStart + 1;
  const newCount = afterLines.length === 0 ? 0 : contextAfterEndAfter - contextBeforeStart;

  return [
    headerA,
    headerB,
    `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`,
    ...bodyLines,
  ].join("\n");
}

function compareCodepointOrder(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function computeDirectoriesDiff(
  currentDir: string,
  candidateDir: string,
): { files: FileDiffItem[]; unifiedDiff: string } {
  const beforeMap = collectRelativeTextFilesMap(currentDir);
  const afterMap = collectRelativeTextFilesMap(candidateDir);
  const allPaths = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort(
    compareCodepointOrder,
  );

  const files: FileDiffItem[] = [];
  const patches: string[] = [];

  for (const relPath of allPaths) {
    const beforeBuf = beforeMap.get(relPath);
    const afterBuf = afterMap.get(relPath);

    if (beforeBuf && afterBuf && beforeBuf.equals(afterBuf)) {
      continue;
    }

    let status: "added" | "modified" | "deleted" = "modified";
    if (!beforeBuf) {
      status = "added";
    } else if (!afterBuf) {
      status = "deleted";
    }

    const beforeIsBinary = beforeBuf ? isLikelyBinaryBuffer(beforeBuf) : false;
    const afterIsBinary = afterBuf ? isLikelyBinaryBuffer(afterBuf) : false;

    if (beforeIsBinary || afterIsBinary) {
      const patch = `--- a/${relPath}\n+++ b/${relPath}\nBinary files differ`;
      files.push({
        path: relPath,
        status,
        beforeContent: null,
        afterContent: null,
        unifiedPatch: patch,
      });
      patches.push(patch);
      continue;
    }

    const beforeText = beforeBuf ? beforeBuf.toString("utf8") : null;
    const afterText = afterBuf ? afterBuf.toString("utf8") : null;
    const unifiedPatch = buildSimpleUnifiedFilePatch(relPath, beforeText, afterText);

    files.push({
      path: relPath,
      status,
      beforeContent: beforeText,
      afterContent: afterText,
      unifiedPatch,
    });
    patches.push(unifiedPatch);
  }

  return {
    files,
    unifiedDiff: patches.join("\n\n"),
  };
}

/**
 * Resolve how to re-materialize the upstream of a collected asset.
 * The same repository may be registered several times with different branches/tags, so the
 * `sourceId` recorded at collection time wins; matching by locator is only a legacy fallback.
 */
export function resolveSourceLocatorForLock(
  entry: Pick<AssetManifestEntry, "upstreamOrigin">,
  lock: ExternalCollectionLock,
  sources: readonly SourceRecord[],
): ParsedSourceLocator {
  const sameUpstream = (s: SourceRecord): boolean =>
    s.type === lock.sourceType && s.locator === lock.repoUrlOrPath;
  const recordedSourceId = entry.upstreamOrigin?.sourceId;
  const matched =
    (recordedSourceId
      ? sources.find((s) => s.sourceId === recordedSourceId && sameUpstream(s))
      : undefined) ?? sources.find(sameUpstream);
  return {
    type: lock.sourceType,
    locator: lock.repoUrlOrPath,
    ...(matched?.defaultRef ? { defaultRef: matched.defaultRef } : {}),
  };
}

export function materializationGroupKey(parsed: ParsedSourceLocator): string {
  return `${parsed.type}::${parsed.locator}::${parsed.defaultRef ?? ""}`;
}

/**
 * Subpath-granular read-only upstream update checker (`AC-13`, `FR-010`, `FR-011`).
 * - Only reports `update-available` when the specific `skillSubPath` subtree SHA-256 differs from `lockedTreeSha256`.
 * - Strictly distinguishes `check-failed` (`RATE_LIMITED`, `NETWORK_ERROR`, etc.) from `up-to-date`.
 * - Never replaces any active L2 revision or host symlink.
 */
export async function checkAssetUpdates(
  ctx: StudioEngineContext,
  options: { assetIds?: readonly AssetId[]; nowMs?: number } = {},
): Promise<CheckAssetUpdatesResult> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const locksFile = readCollectionsLockFile(library.rootPath);
  const sourcesFile = readSourcesFile(library.rootPath);
  const store = ctx.getExistingSqliteStoreOrNull();

  const lockByAssetId = new Map<AssetId, ExternalCollectionLock>(
    locksFile.entries.map((l) => [l.assetId, l]),
  );
  const personalMetaMap = new Map(
    (store?.listPersonalMetadataByLibrary(library.libraryId) ?? []).map((m) => [m.assetId, m]),
  );

  const isExplicitTargetedCheck = Boolean(options.assetIds && options.assetIds.length > 0);
  const skippedPausedAssetIds: AssetId[] = [];
  const targetsToCheck: Array<{
    entry: AssetManifestEntry;
    lock: ExternalCollectionLock;
    policyMatrix: ReturnType<typeof evaluateUpdatePolicyMatrix>;
  }> = [];

  if (isExplicitTargetedCheck) {
    for (const requestedId of options.assetIds ?? []) {
      const entry = assetsFile.assets.find((a) => a.assetId === requestedId);
      if (!entry) {
        throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${requestedId}`);
      }
      const lock = lockByAssetId.get(entry.assetId);
      if (!lock) {
        continue;
      }
      const policyMatrix = evaluateUpdatePolicyMatrix(
        entry.updatePolicy,
        assetsFile.defaultUpdatePolicy,
      );
      targetsToCheck.push({ entry, lock, policyMatrix });
    }
  } else {
    for (const entry of assetsFile.assets) {
      if (entry.kind !== "external") {
        continue;
      }
      const meta = personalMetaMap.get(entry.assetId);
      if (meta?.isArchived) {
        continue;
      }
      const lock = lockByAssetId.get(entry.assetId);
      if (!lock) {
        continue;
      }
      const policyMatrix = evaluateUpdatePolicyMatrix(
        entry.updatePolicy,
        assetsFile.defaultUpdatePolicy,
      );
      if (!policyMatrix.allowPeriodicCheck) {
        skippedPausedAssetIds.push(entry.assetId);
        continue;
      }
      targetsToCheck.push({ entry, lock, policyMatrix });
    }
  }

  // Group checks by upstream repository locator so multi-skill repos only materialize once
  const groups = new Map<
    string,
    {
      parsed: ParsedSourceLocator;
      items: typeof targetsToCheck;
    }
  >();

  for (const item of targetsToCheck) {
    const parsed = resolveSourceLocatorForLock(item.entry, item.lock, sourcesFile.sources);
    const groupKey = materializationGroupKey(parsed);
    const existingGroup = groups.get(groupKey);
    if (existingGroup) {
      existingGroup.items.push(item);
    } else {
      groups.set(groupKey, { parsed, items: [item] });
    }
  }

  const results: AssetUpdateCheckItem[] = [];
  const candidatesToPersist: UpdateCandidate[] = [];

  for (const group of groups.values()) {
    try {
      await withMaterializedSource(ctx, group.parsed, (snapshot) => {
        for (const { entry, lock, policyMatrix } of group.items) {
          const prevCandidate = store?.getUpdateCandidate(entry.assetId) ?? null;
          const localIntegrity = inspectLocalExternalIntegrity(ctx, entry, lock);
          const zhName = personalMetaMap.get(entry.assetId)?.zhName;

          let upstreamSkillDir: string;
          try {
            upstreamSkillDir =
              lock.skillSubPath === "."
                ? path.resolve(snapshot.repoRootDir)
                : resolveSafeChildPath(snapshot.repoRootDir, lock.skillSubPath);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const candidateRec = UpdateCandidateSchema.parse({
              assetId: entry.assetId,
              currentRevisionSha: lock.lockedCommitSha,
              currentTreeSha256: lock.lockedTreeSha256,
              candidateRevisionSha: null,
              candidateTreeSha256: null,
              skippedTreeSha256: prevCandidate?.skippedTreeSha256 ?? null,
              snoozedUntil: prevCandidate?.snoozedUntil ?? null,
              lastCheckStatus: "check-failed",
              lastCheckError: `UPSTREAM_MISSING: ${msg}`,
              lastCheckedAt: nowIso,
            });
            candidatesToPersist.push(candidateRec);
            results.push({
              assetId: entry.assetId,
              skillName: entry.skillName,
              ...(zhName ? { zhName } : {}),
              configuredPolicy: entry.updatePolicy,
              effectivePolicy: policyMatrix.effectivePolicy,
              status: "check-failed",
              currentRevisionSha: lock.lockedCommitSha,
              currentTreeSha256: lock.lockedTreeSha256,
              candidateRevisionSha: null,
              candidateTreeSha256: null,
              skippedTreeSha256: candidateRec.skippedTreeSha256,
              snoozedUntil: candidateRec.snoozedUntil,
              shouldAlert: false,
              localModified: localIntegrity.localModified,
              errorCategory: "UPSTREAM_MISSING",
              errorMessage: msg,
              lastCheckedAt: nowIso,
            });
            continue;
          }

          if (
            !fs.existsSync(upstreamSkillDir) ||
            !fs.existsSync(path.join(upstreamSkillDir, "SKILL.md"))
          ) {
            const msg = `上游仓库中未找到子路径 "${lock.skillSubPath}/SKILL.md"`;
            const candidateRec = UpdateCandidateSchema.parse({
              assetId: entry.assetId,
              currentRevisionSha: lock.lockedCommitSha,
              currentTreeSha256: lock.lockedTreeSha256,
              candidateRevisionSha: null,
              candidateTreeSha256: null,
              skippedTreeSha256: prevCandidate?.skippedTreeSha256 ?? null,
              snoozedUntil: prevCandidate?.snoozedUntil ?? null,
              lastCheckStatus: "check-failed",
              lastCheckError: `UPSTREAM_MISSING: ${msg}`,
              lastCheckedAt: nowIso,
            });
            candidatesToPersist.push(candidateRec);
            results.push({
              assetId: entry.assetId,
              skillName: entry.skillName,
              ...(zhName ? { zhName } : {}),
              configuredPolicy: entry.updatePolicy,
              effectivePolicy: policyMatrix.effectivePolicy,
              status: "check-failed",
              currentRevisionSha: lock.lockedCommitSha,
              currentTreeSha256: lock.lockedTreeSha256,
              candidateRevisionSha: null,
              candidateTreeSha256: null,
              skippedTreeSha256: candidateRec.skippedTreeSha256,
              snoozedUntil: candidateRec.snoozedUntil,
              shouldAlert: false,
              localModified: localIntegrity.localModified,
              errorCategory: "UPSTREAM_MISSING",
              errorMessage: msg,
              lastCheckedAt: nowIso,
            });
            continue;
          }

          const upstreamSubtreeSha256 = computeDirectoryTreeSha256(upstreamSkillDir);
          const hasUpstreamChange = upstreamSubtreeSha256 !== lock.lockedTreeSha256;

          const status: UpdateCheckStatus = localIntegrity.localModified
            ? "local-modified"
            : hasUpstreamChange
              ? "update-available"
              : "up-to-date";

          const candidateTreeSha256 = hasUpstreamChange ? upstreamSubtreeSha256 : null;
          const candidateRevisionSha = hasUpstreamChange ? snapshot.commitSha : null;

          const candidateRec = UpdateCandidateSchema.parse({
            assetId: entry.assetId,
            currentRevisionSha: lock.lockedCommitSha,
            currentTreeSha256: lock.lockedTreeSha256,
            candidateRevisionSha,
            candidateTreeSha256,
            skippedTreeSha256: prevCandidate?.skippedTreeSha256 ?? null,
            snoozedUntil: prevCandidate?.snoozedUntil ?? null,
            lastCheckStatus: status,
            lastCheckError: null,
            lastCheckedAt: nowIso,
          });
          candidatesToPersist.push(candidateRec);

          const shouldAlert = shouldSurfaceUpdateAlert(policyMatrix, candidateRec, nowMs);

          results.push({
            assetId: entry.assetId,
            skillName: entry.skillName,
            ...(zhName ? { zhName } : {}),
            configuredPolicy: entry.updatePolicy,
            effectivePolicy: policyMatrix.effectivePolicy,
            status,
            currentRevisionSha: lock.lockedCommitSha,
            currentTreeSha256: lock.lockedTreeSha256,
            candidateRevisionSha,
            candidateTreeSha256,
            skippedTreeSha256: candidateRec.skippedTreeSha256,
            snoozedUntil: candidateRec.snoozedUntil,
            shouldAlert,
            localModified: localIntegrity.localModified,
            errorCategory: null,
            errorMessage: null,
            lastCheckedAt: nowIso,
          });
        }
      });
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : String(error);
      const errorCategory: UpstreamErrorCategory =
        error instanceof StudioError && typeof error.details?.errorCategory === "string"
          ? (error.details.errorCategory as UpstreamErrorCategory)
          : classifyUpstreamFailure(errMessage);

      for (const { entry, lock, policyMatrix } of group.items) {
        const prevCandidate = store?.getUpdateCandidate(entry.assetId) ?? null;
        const localIntegrity = inspectLocalExternalIntegrity(ctx, entry, lock);
        const zhName = personalMetaMap.get(entry.assetId)?.zhName;

        const candidateRec = UpdateCandidateSchema.parse({
          assetId: entry.assetId,
          currentRevisionSha: lock.lockedCommitSha,
          currentTreeSha256: lock.lockedTreeSha256,
          candidateRevisionSha: prevCandidate?.candidateRevisionSha ?? null,
          candidateTreeSha256: prevCandidate?.candidateTreeSha256 ?? null,
          skippedTreeSha256: prevCandidate?.skippedTreeSha256 ?? null,
          snoozedUntil: prevCandidate?.snoozedUntil ?? null,
          lastCheckStatus: "check-failed",
          lastCheckError: `${errorCategory}: ${errMessage}`,
          lastCheckedAt: nowIso,
        });
        candidatesToPersist.push(candidateRec);

        results.push({
          assetId: entry.assetId,
          skillName: entry.skillName,
          ...(zhName ? { zhName } : {}),
          configuredPolicy: entry.updatePolicy,
          effectivePolicy: policyMatrix.effectivePolicy,
          status: "check-failed",
          currentRevisionSha: lock.lockedCommitSha,
          currentTreeSha256: lock.lockedTreeSha256,
          candidateRevisionSha: candidateRec.candidateRevisionSha,
          candidateTreeSha256: candidateRec.candidateTreeSha256,
          skippedTreeSha256: candidateRec.skippedTreeSha256,
          snoozedUntil: candidateRec.snoozedUntil,
          shouldAlert: false,
          localModified: localIntegrity.localModified,
          errorCategory,
          errorMessage: errMessage,
          lastCheckedAt: nowIso,
        });
      }
    }
  }

  if (!ctx.dryRun && candidatesToPersist.length > 0) {
    ctx.withWriteLockSync(() => {
      for (const rec of candidatesToPersist) {
        ctx.sqliteStore.upsertUpdateCandidate(rec);
      }
    });
  }

  return {
    libraryId: library.libraryId,
    defaultUpdatePolicy: assetsFile.defaultUpdatePolicy,
    results,
    skippedPausedAssetIds,
  };
}

/**
 * Assemble cached update center state for all non-archived external assets in the active library
 * without triggering upstream network fetches (used for instant Desktop UpdatesView & Overview rendering).
 */
export function listCachedAssetUpdateItems(
  ctx: StudioEngineContext,
  nowMs = Date.now(),
): CheckAssetUpdatesResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const locksFile = readCollectionsLockFile(library.rootPath);
  const store = ctx.getExistingSqliteStoreOrNull();
  const lockByAssetId = new Map<AssetId, ExternalCollectionLock>(
    locksFile.entries.map((l) => [l.assetId, l]),
  );
  const personalMetaMap = new Map(
    (store?.listPersonalMetadataByLibrary(library.libraryId) ?? []).map((m) => [m.assetId, m]),
  );

  const results: AssetUpdateCheckItem[] = [];
  const skippedPausedAssetIds: AssetId[] = [];

  for (const entry of assetsFile.assets) {
    if (entry.kind !== "external") continue;
    const meta = personalMetaMap.get(entry.assetId);
    if (meta?.isArchived) continue;
    const lock = lockByAssetId.get(entry.assetId);
    if (!lock) continue;

    const policyMatrix = evaluateUpdatePolicyMatrix(
      entry.updatePolicy,
      assetsFile.defaultUpdatePolicy,
    );
    if (!policyMatrix.allowPeriodicCheck) {
      skippedPausedAssetIds.push(entry.assetId);
    }

    const cached = store?.getUpdateCandidate(entry.assetId) ?? null;
    const localIntegrity = inspectLocalExternalIntegrity(ctx, entry, lock);

    let status: UpdateCheckStatus = cached?.lastCheckStatus ?? "up-to-date";
    if (localIntegrity.localModified && status !== "check-failed") {
      status = "local-modified";
    } else if (
      status === "update-available" &&
      cached?.candidateTreeSha256 === lock.lockedTreeSha256
    ) {
      status = "up-to-date";
    }

    let errorCategory: UpstreamErrorCategory | null = null;
    let errorMessage: string | null = cached?.lastCheckError ?? null;
    if (cached?.lastCheckError) {
      const colonIdx = cached.lastCheckError.indexOf(":");
      if (colonIdx > 0) {
        errorCategory = cached.lastCheckError.slice(0, colonIdx).trim() as UpstreamErrorCategory;
        errorMessage = cached.lastCheckError.slice(colonIdx + 1).trim();
      }
    }

    const shouldAlert = cached
      ? shouldSurfaceUpdateAlert(
          policyMatrix,
          {
            ...cached,
            lastCheckStatus: status,
          },
          nowMs,
        )
      : false;

    results.push({
      assetId: entry.assetId,
      skillName: entry.skillName,
      ...(meta?.zhName ? { zhName: meta.zhName } : {}),
      configuredPolicy: entry.updatePolicy,
      effectivePolicy: policyMatrix.effectivePolicy,
      status,
      currentRevisionSha: lock.lockedCommitSha,
      currentTreeSha256: lock.lockedTreeSha256,
      candidateRevisionSha: cached?.candidateRevisionSha ?? null,
      candidateTreeSha256: cached?.candidateTreeSha256 ?? null,
      skippedTreeSha256: cached?.skippedTreeSha256 ?? null,
      snoozedUntil: cached?.snoozedUntil ?? null,
      shouldAlert,
      localModified: localIntegrity.localModified,
      errorCategory,
      errorMessage,
      lastCheckedAt: cached?.lastCheckedAt ?? entry.updatedAt,
    });
  }

  return {
    libraryId: library.libraryId,
    defaultUpdatePolicy: assetsFile.defaultUpdatePolicy,
    results,
    skippedPausedAssetIds,
  };
}

/**
 * Generate file-level diff between the currently active L2 managed version and the upstream candidate (`AC-13`, `FR-010`).
 */
export async function getAssetUpdateDiff(
  ctx: StudioEngineContext,
  input: { assetId: AssetId },
): Promise<AssetUpdateDiffResult> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }
  const locksFile = readCollectionsLockFile(library.rootPath);
  const lock = locksFile.entries.find((l) => l.assetId === entry.assetId);
  if (!lock) {
    throw new StudioError("INVALID_ARGUMENT", `资产 "${entry.skillName}" 无外部上游锁记录`);
  }

  const sourcesFile = readSourcesFile(library.rootPath);
  const parsed = resolveSourceLocatorForLock(entry, lock, sourcesFile.sources);
  const localIntegrity = inspectLocalExternalIntegrity(ctx, entry, lock);

  return await withMaterializedSource(ctx, parsed, (snapshot) => {
    const upstreamSkillDir =
      lock.skillSubPath === "."
        ? path.resolve(snapshot.repoRootDir)
        : resolveSafeChildPath(snapshot.repoRootDir, lock.skillSubPath);
    if (!fs.existsSync(upstreamSkillDir)) {
      throw new StudioError("UPSTREAM_UNREACHABLE", `上游仓库缺少子路径: "${lock.skillSubPath}"`);
    }
    const candidateTreeSha256 = computeDirectoryTreeSha256(upstreamSkillDir);
    const diff = computeDirectoriesDiff(localIntegrity.currentDir, upstreamSkillDir);

    return {
      assetId: entry.assetId,
      skillName: entry.skillName,
      currentTreeSha256: lock.lockedTreeSha256,
      candidateTreeSha256,
      localModified: localIntegrity.localModified,
      files: diff.files,
      unifiedDiff: diff.unifiedDiff,
    };
  });
}
