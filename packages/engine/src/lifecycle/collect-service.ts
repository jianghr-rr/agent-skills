import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  AssetManifestEntrySchema,
  createAssetId,
  createLockEntryId,
  type ExternalCollectionLock,
  ExternalCollectionLockSchema,
  type LibraryId,
  ReviewRecordSchema,
  type SkillAuditReport,
  SkillNameSchema,
  type SourceId,
  SourceIdSchema,
  type SourceRecord,
  type SourceType,
  StudioError,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { auditSkillDirectory } from "../diagnostics/skill-audit-service.js";
import { assertSafeRelativePath, resolveSafeChildPath } from "../lib/fs-atomic.js";
import { computePlanDigest } from "../lib/tree-hash.js";
import {
  type DiscoveredSourceSkill,
  discoverSkillsInMaterializedDir,
  type ParsedSourceLocator,
  parseSourceLocator,
  withMaterializedSource,
} from "../sources/source-service.js";
import {
  readCollectionsLockFile,
  readLibraryAssetsFile,
  readSourcesFile,
  writeCollectionsLockFile,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";

export interface CollectPlanItem {
  readonly skillName: string;
  readonly description: string;
  readonly skillSubPath: string;
  readonly treeSha256: string;
  readonly sameNameExistingAssetIds: AssetId[];
  readonly audit: SkillAuditReport;
}

export interface CollectPlan {
  readonly libraryId: LibraryId;
  readonly sourceId: SourceId | null;
  readonly sourceType: SourceType;
  readonly sourceLocator: string;
  readonly commitSha: string | null;
  readonly canExecute: boolean;
  readonly requiresSecurityAcknowledgement: boolean;
  readonly items: CollectPlanItem[];
  readonly warnings: string[];
  readonly planDigest: string;
}

export interface CollectRequestInput {
  readonly sourceIdOrLocator: string;
  /** Select by Skill name; must be unique within the source (otherwise use `skillSubPaths`). */
  readonly skillNames?: readonly string[];
  /** Select by exact repo-relative Skill directory (disambiguates same-name Skills in one source). */
  readonly skillSubPaths?: readonly string[];
  readonly acknowledgeSecurityRisks?: boolean;
  readonly cwd?: string;
}

export interface ExecuteCollectResult {
  readonly collected: boolean;
  readonly plan: CollectPlan;
  readonly assets: AssetManifestEntry[];
  readonly locks: ExternalCollectionLock[];
}

function resolveSourceTarget(
  libraryRoot: string,
  sourceIdOrLocator: string,
  cwd?: string,
): { registeredSource: SourceRecord | null; parsed: ParsedSourceLocator } {
  const sourcesFile = readSourcesFile(libraryRoot);
  const trimmed = sourceIdOrLocator.trim();

  const parsedSourceId = SourceIdSchema.safeParse(trimmed);
  if (parsedSourceId.success) {
    const byId = sourcesFile.sources.find((s) => s.sourceId === parsedSourceId.data);
    if (!byId) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到已登记来源: ${trimmed}`);
    }
    return {
      registeredSource: byId,
      parsed: {
        type: byId.type,
        locator: byId.locator,
        ...(byId.defaultRef ? { defaultRef: byId.defaultRef } : {}),
        ...(byId.rootSubPath ? { rootSubPath: byId.rootSubPath } : {}),
      },
    };
  }

  const parsed = parseSourceLocator(trimmed, cwd ? { cwd } : {});
  const byLocator =
    sourcesFile.sources.find((s) => s.type === parsed.type && s.locator === parsed.locator) ?? null;

  return {
    registeredSource: byLocator,
    parsed: byLocator
      ? {
          type: byLocator.type,
          locator: byLocator.locator,
          ...(parsed.defaultRef
            ? { defaultRef: parsed.defaultRef }
            : byLocator.defaultRef
              ? { defaultRef: byLocator.defaultRef }
              : {}),
          ...(parsed.rootSubPath
            ? { rootSubPath: parsed.rootSubPath }
            : byLocator.rootSubPath
              ? { rootSubPath: byLocator.rootSubPath }
              : {}),
        }
      : parsed,
  };
}

interface NormalizedCollectSelection {
  readonly skillNames: string[];
  readonly skillSubPaths: string[];
}

function normalizeCollectSelection(input: CollectRequestInput): NormalizedCollectSelection {
  const skillNames: string[] = [];
  for (const name of input.skillNames ?? []) {
    const valid = SkillNameSchema.parse(name.trim());
    if (!skillNames.includes(valid)) {
      skillNames.push(valid);
    }
  }
  const skillSubPaths: string[] = [];
  for (const rawSubPath of input.skillSubPaths ?? []) {
    const trimmed = rawSubPath.trim();
    const normalized = trimmed === "." ? "." : assertSafeRelativePath(trimmed);
    if (!skillSubPaths.includes(normalized)) {
      skillSubPaths.push(normalized);
    }
  }
  if (skillNames.length === 0 && skillSubPaths.length === 0) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "收藏操作至少需要指定一个 `--skill <skill-name>` 或 `--subpath <skill-dir>`",
    );
  }
  return { skillNames, skillSubPaths };
}

/**
 * Resolve the requested selection against freshly discovered Skills. Selection by name must be
 * unambiguous: when one source contains several same-name Skill directories, the caller must pick
 * an exact `skillSubPath` instead of silently collecting the first match.
 */
function buildCollectPlanFromDiscovery(input: {
  readonly libraryId: LibraryId;
  readonly registeredSource: SourceRecord | null;
  readonly parsed: ParsedSourceLocator;
  readonly repoRootDir: string;
  readonly commitSha: string | null;
  readonly discovered: readonly DiscoveredSourceSkill[];
  readonly selection: NormalizedCollectSelection;
  readonly existingAssets: readonly AssetManifestEntry[];
  readonly acknowledgeSecurityRisks: boolean;
}): CollectPlan {
  const { parsed, discovered, selection } = input;
  const selected: DiscoveredSourceSkill[] = [];
  const pushUnique = (skill: DiscoveredSourceSkill): void => {
    if (!selected.some((s) => s.skillSubPath === skill.skillSubPath)) {
      selected.push(skill);
    }
  };

  for (const wantedName of selection.skillNames) {
    const matches = discovered.filter((s) => s.skillName === wantedName);
    const [onlyMatch, ...otherMatches] = matches;
    if (!onlyMatch) {
      throw new StudioError(
        "NOT_FOUND",
        `在来源 "${parsed.locator}" 中未找到请求收藏的 Skill: "${wantedName}"`,
      );
    }
    if (otherMatches.length > 0) {
      const candidateSubPaths = matches.map((m) => m.skillSubPath);
      throw new StudioError(
        "INVALID_ARGUMENT",
        `来源 "${parsed.locator}" 中存在多个同名 Skill "${wantedName}"，请通过子路径精确指定: ${candidateSubPaths.join(", ")}`,
        { details: { skillName: wantedName, candidateSubPaths } },
      );
    }
    pushUnique(onlyMatch);
  }

  for (const wantedSubPath of selection.skillSubPaths) {
    const match = discovered.find((s) => s.skillSubPath === wantedSubPath);
    if (!match) {
      throw new StudioError(
        "NOT_FOUND",
        `在来源 "${parsed.locator}" 中未找到子路径为 "${wantedSubPath}" 的 Skill`,
      );
    }
    pushUnique(match);
  }

  const warnings: string[] = [];
  const items: CollectPlanItem[] = selected.map((match) => {
    const sameNameExistingAssetIds = input.existingAssets
      .filter((a) => a.skillName === match.skillName)
      .map((a) => a.assetId);
    if (sameNameExistingAssetIds.length > 0) {
      warnings.push(
        `技能库中已有同名技能 "${match.skillName}"，收藏后将作为独立版本并存（不会覆盖旧版）`,
      );
    }
    const materializedSkillDir =
      match.skillSubPath === "."
        ? path.resolve(input.repoRootDir)
        : resolveSafeChildPath(input.repoRootDir, match.skillSubPath);
    const audit = auditSkillDirectory(materializedSkillDir, {
      expectedSkillName: match.skillName,
      isExternal: true,
    });
    if (audit.highestLevel === "fatal") {
      const fatalMsg = audit.issues
        .filter((i) => i.tier === "fatal")
        .map((i) => `${i.title} (${i.file})`)
        .join("；");
      warnings.push(`技能 "${match.skillName}" 文件不完整或含越界链接，无法收藏：${fatalMsg}`);
    } else if (audit.highestLevel === "security") {
      const secMsg = audit.issues
        .filter((i) => i.tier === "security")
        .map((i) => `${i.title} (${i.file}${i.line ? `:${i.line}` : ""})`)
        .join("；");
      warnings.push(`技能 "${match.skillName}" 检出安全风险：${secMsg}`);
    }
    return {
      skillName: match.skillName,
      description: match.description,
      skillSubPath: match.skillSubPath,
      treeSha256: match.treeSha256,
      sameNameExistingAssetIds,
      audit,
    };
  });

  const hasFatal = items.some((i) => i.audit.highestLevel === "fatal");
  const hasSecurity = items.some((i) => i.audit.highestLevel === "security");
  const requiresSecurityAcknowledgement = !hasFatal && hasSecurity;
  const canExecute = !hasFatal && (!hasSecurity || input.acknowledgeSecurityRisks);

  const sourceId = input.registeredSource?.sourceId ?? null;
  const planDigest = computePlanDigest({
    libraryId: input.libraryId,
    sourceId,
    sourceType: parsed.type,
    sourceLocator: parsed.locator,
    commitSha: input.commitSha,
    items: items.map((item) => ({
      skillName: item.skillName,
      skillSubPath: item.skillSubPath,
      treeSha256: item.treeSha256,
      sameNameExistingAssetIds: item.sameNameExistingAssetIds,
      highestLevel: item.audit.highestLevel,
    })),
  });

  return {
    libraryId: input.libraryId,
    sourceId,
    sourceType: parsed.type,
    sourceLocator: parsed.locator,
    commitSha: input.commitSha,
    canExecute,
    requiresSecurityAcknowledgement,
    items,
    warnings,
    planDigest,
  };
}

/**
 * Pure read-only selective collection planner (zero writes to L1, L2, L3, or host directories).
 */
export async function planCollect(
  ctx: StudioEngineContext,
  input: CollectRequestInput,
): Promise<CollectPlan> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const selection = normalizeCollectSelection(input);
  const { registeredSource, parsed } = resolveSourceTarget(
    library.rootPath,
    input.sourceIdOrLocator,
    input.cwd,
  );
  const existingAssets = readLibraryAssetsFile(library.rootPath).assets;

  return await withMaterializedSource(ctx, parsed, (snapshot) =>
    buildCollectPlanFromDiscovery({
      libraryId: library.libraryId,
      registeredSource,
      parsed,
      repoRootDir: snapshot.repoRootDir,
      commitSha: snapshot.commitSha,
      discovered: discoverSkillsInMaterializedDir(snapshot.repoRootDir, snapshot.rootSubPath),
      selection,
      existingAssets,
      acknowledgeSecurityRisks: input.acknowledgeSecurityRisks ?? false,
    }),
  );
}

/**
 * Execute selective collection into L1 (`library-assets.json`, `collections.lock.json`) and
 * L2 (`managed-store/external/<assetId>/{revisions,current}`).
 * Guarantees 0 writes to any host directory when enablement is not requested (AC-08, AC-10).
 */
export async function executeCollect(
  ctx: StudioEngineContext,
  input: CollectRequestInput & { readonly planDigest?: string; readonly nowIso?: string },
): Promise<ExecuteCollectResult> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const selection = normalizeCollectSelection(input);
  const { registeredSource, parsed } = resolveSourceTarget(
    library.rootPath,
    input.sourceIdOrLocator,
    input.cwd,
  );
  const preAssetsFile = readLibraryAssetsFile(library.rootPath);

  return await withMaterializedSource(ctx, parsed, (snapshot) => {
    const acknowledgeSecurityRisks = input.acknowledgeSecurityRisks ?? false;
    const plan = buildCollectPlanFromDiscovery({
      libraryId: library.libraryId,
      registeredSource,
      parsed,
      repoRootDir: snapshot.repoRootDir,
      commitSha: snapshot.commitSha,
      discovered: discoverSkillsInMaterializedDir(snapshot.repoRootDir, snapshot.rootSubPath),
      selection,
      existingAssets: preAssetsFile.assets,
      acknowledgeSecurityRisks,
    });

    const fatalItem = plan.items.find((i) => i.audit.highestLevel === "fatal");
    if (fatalItem) {
      const reason = fatalItem.audit.issues
        .filter((i) => i.tier === "fatal")
        .map((i) => `${i.title}：${i.message}`)
        .join("；");
      throw new StudioError("VALIDATION_FAILED", `无法收藏 "${fatalItem.skillName}"：${reason}`, {
        details: { plan },
      });
    }

    const riskyItem = plan.items.find((i) => i.audit.highestLevel === "security");
    if (riskyItem && !acknowledgeSecurityRisks) {
      const reason = riskyItem.audit.issues
        .filter((i) => i.tier === "security")
        .map((i) => `${i.title} (${i.file}${i.line ? `:${i.line}` : ""})`)
        .join("；");
      throw new StudioError(
        "VALIDATION_FAILED",
        `已暂停收藏 "${riskyItem.skillName}"：检出安全风险 [${reason}]。如你已了解风险并仅作为只读参考收藏，请勾选风险确认后再试。`,
        { details: { plan, requiresSecurityAcknowledgement: true } },
      );
    }

    if (input.planDigest !== undefined && input.planDigest !== plan.planDigest) {
      throw new StudioError(
        "PLAN_DIGEST_MISMATCH",
        "收藏预览计划已过期（上游内容或本地资产库状态已变更），请重新预览并确认",
        {
          details: {
            expectedPlanDigest: plan.planDigest,
            receivedPlanDigest: input.planDigest,
          },
        },
      );
    }

    if (ctx.dryRun) {
      return {
        collected: false,
        plan,
        assets: [],
        locks: [],
      };
    }

    const nowIso = input.nowIso ?? new Date().toISOString();

    return ctx.withWriteLockSync(() => {
      const assetsFile = readLibraryAssetsFile(library.rootPath);
      const locksFile = readCollectionsLockFile(library.rootPath);

      const createdAssets: AssetManifestEntry[] = [];
      const createdLocks: ExternalCollectionLock[] = [];

      for (const item of plan.items) {
        const assetId = createAssetId();
        const lockEntryId = createLockEntryId();
        const materializedSkillDir =
          item.skillSubPath === "."
            ? path.resolve(snapshot.repoRootDir)
            : resolveSafeChildPath(snapshot.repoRootDir, item.skillSubPath);

        const staged = ctx.managedStore.stageAndCommitExternalRevision(
          assetId,
          item.skillName,
          materializedSkillDir,
          { commitSha: snapshot.commitSha },
        );

        const assetEntry = AssetManifestEntrySchema.parse({
          assetId,
          skillName: item.skillName,
          kind: "external",
          authoringMode: "readonly",
          sourceRef: lockEntryId,
          upstreamOrigin: {
            ...(registeredSource ? { sourceId: registeredSource.sourceId } : {}),
            repoUrl: parsed.locator,
            subPath: item.skillSubPath,
            ...(snapshot.commitSha ? { baseRevisionSha: snapshot.commitSha } : {}),
          },
          activeStableSnapshotId: null,
          updatePolicy: "inherit",
          ...(item.audit.highestLevel === "security" && acknowledgeSecurityRisks
            ? { securityRiskAcknowledgedAt: nowIso }
            : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        const lockEntry = ExternalCollectionLockSchema.parse({
          lockEntryId,
          assetId,
          sourceType: parsed.type,
          repoUrlOrPath: parsed.locator,
          skillSubPath: item.skillSubPath,
          skillName: item.skillName,
          lockedCommitSha: snapshot.commitSha,
          lockedTreeSha256: staged.treeSha256,
          lockedAt: nowIso,
        });

        createdAssets.push(assetEntry);
        createdLocks.push(lockEntry);
      }

      writeLibraryAssetsFile(library.rootPath, {
        ...assetsFile,
        assets: [...assetsFile.assets, ...createdAssets],
      });
      writeCollectionsLockFile(library.rootPath, {
        ...locksFile,
        entries: [...locksFile.entries, ...createdLocks],
      });

      for (const created of createdAssets) {
        ctx.sqliteStore.upsertReviewRecord(
          ReviewRecordSchema.parse({
            assetId: created.assetId,
            collectedAt: nowIso,
            lastViewedAt: null,
            lastUpdatedAt: null,
            lastReviewedAt: null,
            verifiedInvocationState: "unknown",
            lastVerifiedInvokedAt: null,
          }),
        );
        ctx.sqliteStore.appendOperationLog({
          libraryId: library.libraryId,
          operation: "collect:execute",
          targetId: created.assetId,
          status: "ok",
          summary: `收藏 Skill "${created.skillName}" (${created.assetId}) 自 "${parsed.locator}"`,
          nowIso,
        });
      }

      return {
        collected: true,
        plan,
        assets: createdAssets,
        locks: createdLocks,
      };
    });
  });
}
