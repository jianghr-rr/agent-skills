import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  AssetManifestEntrySchema,
  createAssetId,
  createSnapshotId,
  type LibraryId,
  ReviewRecordSchema,
  SKILL_STUDIO_SCHEMA_VERSION,
  SkillNameSchema,
  type SnapshotId,
  type StableSnapshot,
  StableSnapshotSchema,
  StudioError,
  WorkflowSpecSchema,
} from "@skill-studio/shared";
import { parse as parseYaml } from "yaml";
import type { StudioEngineContext } from "../context.js";
import { isPathInside, writeFileAtomicSync, writeJsonAtomicSync } from "../lib/fs-atomic.js";
import {
  computeDirectoryTreeSha256,
  computePlanDigest,
  computeSha256Hex,
} from "../lib/tree-hash.js";
import {
  allocateSourceAssetRelativePath,
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";
import {
  ensureWorkflowPackageJsonSync,
  renderCompiledWorkflowMarkdown,
} from "../workflows/workflow-compiler.js";

export const DEFAULT_SNAPSHOT_RETENTION_COUNT = 20;

export interface CreateNativeAssetInput {
  readonly skillName: string;
  readonly kind?: "native" | "composite";
  readonly authoringMode?: "handwritten" | "visual";
  readonly description?: string;
  readonly body?: string;
  readonly nowIso?: string;
}

export interface CreateNativeAssetResult {
  readonly created: boolean;
  readonly asset: AssetManifestEntry;
  readonly sourceDir: string;
}

export interface PublishStableSnapshotInput {
  readonly assetId: AssetId;
  readonly versionLabel?: string;
  readonly note?: string;
  readonly nowIso?: string;
}

export interface PublishStableSnapshotResult {
  readonly published: boolean;
  readonly asset: AssetManifestEntry;
  readonly snapshot: StableSnapshot;
  readonly snapshotSkillDir: string;
  readonly currentLinkPath: string;
}

export type SnapshotProtectionReason =
  "active" | "locked-policy" | "within-retention-window" | null;

export interface StableSnapshotListItem {
  readonly snapshot: StableSnapshot;
  readonly isActive: boolean;
  readonly isLockedOrReferenced: boolean;
  readonly protectedReason: SnapshotProtectionReason;
  readonly materialAvailable: boolean;
  readonly integrityValid: boolean;
}

export interface ListStableSnapshotsResult {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly activeStableSnapshotId: SnapshotId | null;
  readonly retentionLimit: number;
  readonly snapshots: StableSnapshotListItem[];
  readonly pruneCandidates: SnapshotId[];
}

export interface PruneStableSnapshotsPlan {
  readonly libraryId: LibraryId;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly retentionLimit: number;
  readonly activeStableSnapshotId: SnapshotId | null;
  readonly keptSnapshotIds: SnapshotId[];
  readonly pruneCandidates: SnapshotId[];
  readonly planDigest: string;
}

export interface ExecutePruneStableSnapshotsResult {
  readonly pruned: boolean;
  readonly plan: PruneStableSnapshotsPlan;
  readonly prunedSnapshotIds: SnapshotId[];
}

function buildInitialSkillMarkdown(input: {
  skillName: string;
  description: string;
  body?: string;
}): string {
  const defaultBody =
    input.body ??
    `# ${input.skillName}\n\n## Goal\n\n${input.description}\n\n## Steps\n\n1. Inspect context before proposing or applying changes.\n2. Verify outputs deterministically.\n`;
  const normalizedBody = defaultBody.endsWith("\n") ? defaultBody : `${defaultBody}\n`;
  return [
    "---",
    `name: ${input.skillName}`,
    `description: ${JSON.stringify(input.description)}`,
    "---",
    "",
    normalizedBody,
  ].join("\n");
}

/**
 * Strict structure validation for native / adapted / composite `SKILL.md` packages
 * prior to promoting a development directory to an active stable snapshot (Constitution III).
 */
export function validateManagedSkillDirectory(skillDir: string, expectedSkillName: string): string {
  const validExpectedName = SkillNameSchema.parse(expectedSkillName);
  const skillMdPath = path.join(skillDir, "SKILL.md");
  const stat = fs.lstatSync(skillMdPath, { throwIfNoEntry: false });
  if (!stat || (!stat.isFile() && !stat.isSymbolicLink())) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `技能目录缺少标准入口文件 SKILL.md: "${expectedSkillName}"`,
    );
  }

  const rawContent = fs.readFileSync(skillMdPath, "utf8");
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(rawContent);
  if (!fmMatch || fmMatch[1] === undefined) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `SKILL.md 缺少合法的 YAML Frontmatter 头信息: "${expectedSkillName}"`,
    );
  }

  let parsedFm: unknown;
  try {
    parsedFm = parseYaml(fmMatch[1]);
  } catch (error) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `SKILL.md Frontmatter YAML 解析失败: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (!parsedFm || typeof parsedFm !== "object" || Array.isArray(parsedFm)) {
    throw new StudioError("VALIDATION_FAILED", "SKILL.md Frontmatter 必须为键值对象");
  }

  const fmRecord = parsedFm as Record<string, unknown>;
  const declaredName = typeof fmRecord.name === "string" ? fmRecord.name.trim() : "";
  if (declaredName !== validExpectedName) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `SKILL.md Frontmatter name ("${declaredName}") 必须与资产标准名称 ("${validExpectedName}") 一致`,
    );
  }

  const declaredDesc = typeof fmRecord.description === "string" ? fmRecord.description.trim() : "";
  if (declaredDesc.length === 0 || declaredDesc.length > 1024) {
    throw new StudioError(
      "VALIDATION_FAILED",
      "SKILL.md Frontmatter description 必须为 1–1024 字符的非空描述",
    );
  }

  const markdownBody = fmMatch[2] ?? "";
  const forbiddenHostVar = ["$", "{CLAUDE_SKILL_DIR}"].join("");
  if (markdownBody.includes(forbiddenHostVar)) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `SKILL.md 正文严禁硬编码单宿主专属路径变量 (${forbiddenHostVar})`,
    );
  }

  // Verify directory boundary safety (rejects escaping symlinks & special files) and return treeSha256
  return computeDirectoryTreeSha256(skillDir);
}

/**
 * Create a new native or composite asset in L1 (`skills/<name>` for first, `variants/<assetId>/<name>` for variants).
 * Does not publish or enable to any host automatically (`AC-17`, `FR-002`, `FR-014`).
 */
export function createNativeAsset(
  ctx: StudioEngineContext,
  input: CreateNativeAssetInput,
): CreateNativeAssetResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const skillName = SkillNameSchema.parse(input.skillName.trim());
  const kind = input.kind ?? "native";
  const authoringMode = input.authoringMode ?? "handwritten";
  const description = (
    input.description?.trim() || `Reusable ${skillName} skill authored in Skill Studio.`
  ).slice(0, 1024);

  if (description.length === 0) {
    throw new StudioError("VALIDATION_FAILED", "Skill 描述不能为空");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const preAssetsFile = readLibraryAssetsFile(library.rootPath);
  const assetId = createAssetId();
  const sourceRef = allocateSourceAssetRelativePath(preAssetsFile.assets, assetId, skillName);

  const assetEntry = AssetManifestEntrySchema.parse({
    assetId,
    skillName,
    kind,
    authoringMode,
    sourceRef,
    activeStableSnapshotId: null,
    updatePolicy: "inherit",
    ...(kind === "composite" ? { portableDependencies: [] } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, assetEntry);
  const initialMarkdown = buildInitialSkillMarkdown({
    skillName,
    description,
    ...(input.body !== undefined ? { body: input.body } : {}),
  });

  if (ctx.dryRun) {
    return {
      created: false,
      asset: assetEntry,
      sourceDir,
    };
  }

  return ctx.withWriteLockSync(() => {
    const latestAssetsFile = readLibraryAssetsFile(library.rootPath);
    const finalSourceRef = allocateSourceAssetRelativePath(
      latestAssetsFile.assets,
      assetId,
      skillName,
    );
    const finalAsset = AssetManifestEntrySchema.parse({
      ...assetEntry,
      sourceRef: finalSourceRef,
    });
    const finalSourceDir = resolveLibrarySourceAssetDir(library.rootPath, finalAsset);

    if (fs.existsSync(path.join(finalSourceDir, "SKILL.md"))) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `目标源码目录已存在 SKILL.md，拒绝覆盖: "${finalSourceDir}"`,
      );
    }

    fs.mkdirSync(finalSourceDir, { recursive: true });

    if (kind === "composite" && authoringMode === "visual") {
      ensureWorkflowPackageJsonSync(finalSourceDir, {
        skillName,
        description,
        version: "0.1.0",
      });
      const initialStages = [
        {
          stageId: "stage-1",
          order: 1,
          title: "Initial Stage",
          goal: description,
          inputs: ["Task context"],
          outputs: ["Verified result"],
          requiresHumanConfirmation: true,
          stopConditions: ["Stop and wait if required user confirmation has not been granted."],
        },
      ];
      const compiledInitialMd = renderCompiledWorkflowMarkdown(
        {
          schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
          skillName,
          description,
          portableDependencies: [],
          stages: initialStages,
        },
        { version: "0.1.0" },
      );
      const mdSha = computeSha256Hex(compiledInitialMd);
      const initialWorkflowSpec = WorkflowSpecSchema.parse({
        schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
        skillName,
        description,
        portableDependencies: [],
        stages: initialStages,
        generatedSkillMdSha256: mdSha,
      });
      writeFileAtomicSync(path.join(finalSourceDir, "SKILL.md"), compiledInitialMd);
      writeJsonAtomicSync(path.join(finalSourceDir, "workflow.spec.json"), initialWorkflowSpec, [
        "schemaVersion",
        "skillName",
        "description",
        "portableDependencies",
        "stages",
        "generatedSkillMdSha256",
      ]);
    } else {
      if (kind === "composite") {
        ensureWorkflowPackageJsonSync(finalSourceDir, {
          skillName,
          description,
          version: "0.1.0",
        });
      }
      writeFileAtomicSync(path.join(finalSourceDir, "SKILL.md"), initialMarkdown);
    }

    validateManagedSkillDirectory(finalSourceDir, skillName);

    writeLibraryAssetsFile(library.rootPath, {
      ...latestAssetsFile,
      assets: [...latestAssetsFile.assets, finalAsset],
    });

    ctx.sqliteStore.upsertReviewRecord(
      ReviewRecordSchema.parse({
        assetId: finalAsset.assetId,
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
      operation: "asset:createNative",
      targetId: finalAsset.assetId,
      status: "ok",
      summary: `新建${kind === "composite" ? "组合工作流" : "自研"}资产 "${skillName}" (${finalAsset.assetId}) -> ${finalSourceRef}`,
      nowIso,
    });

    return {
      created: true,
      asset: finalAsset,
      sourceDir: finalSourceDir,
    };
  });
}

function readRawSnapshotsFromDisk(
  ctx: StudioEngineContext,
  assetId: AssetId,
  skillName: string,
): Array<{
  snapshot: StableSnapshot;
  materialAvailable: boolean;
  integrityValid: boolean;
}> {
  const versionsParent = path.join(ctx.managedStore.getSnapshotAssetRoot(assetId), "versions");
  if (!fs.existsSync(versionsParent)) {
    return [];
  }

  const snapDirs = fs
    .readdirSync(versionsParent, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));

  const out: Array<{
    snapshot: StableSnapshot;
    materialAvailable: boolean;
    integrityValid: boolean;
  }> = [];

  for (const dirName of snapDirs) {
    const snapId = dirName as SnapshotId;
    const metaPath = ctx.managedStore.getSnapshotMetaPath(assetId, snapId);
    const skillDir = ctx.managedStore.getSnapshotVersionSkillDir(assetId, snapId, skillName);
    if (!fs.existsSync(metaPath)) {
      continue;
    }
    try {
      const snapshot = StableSnapshotSchema.parse(JSON.parse(fs.readFileSync(metaPath, "utf8")));
      const materialAvailable =
        fs.existsSync(skillDir) && fs.existsSync(path.join(skillDir, "SKILL.md"));
      let integrityValid = false;
      if (materialAvailable) {
        try {
          integrityValid = computeDirectoryTreeSha256(skillDir) === snapshot.treeSha256;
        } catch {
          integrityValid = false;
        }
      }
      out.push({ snapshot, materialAvailable, integrityValid });
    } catch {
      // Skip malformed metadata files during read-only listing
    }
  }

  return out.sort((a, b) => {
    const timeDiff = Date.parse(b.snapshot.publishedAt) - Date.parse(a.snapshot.publishedAt);
    if (timeDiff !== 0) return timeDiff;
    return a.snapshot.snapshotId > b.snapshot.snapshotId ? -1 : 1;
  });
}

/**
 * Freeze and publish a new immutable stable snapshot from L1 dev source to L2 `snapshots/<assetId>/versions/<snapId>/`,
 * atomically switch `snapshots/<assetId>/current`, and update L1 `activeStableSnapshotId`.
 * Strictly NEVER runs `git commit` or `git push` (`AC-17`, `FR-014`).
 */
export function publishStableSnapshot(
  ctx: StudioEngineContext,
  input: PublishStableSnapshotInput,
): PublishStableSnapshotResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const preAssetsFile = readLibraryAssetsFile(library.rootPath);
  const preEntry = preAssetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!preEntry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }
  if (preEntry.kind === "external" || preEntry.authoringMode === "readonly") {
    throw new StudioError(
      "READONLY_ASSET",
      `第三方只读原版资产 "${preEntry.skillName}" 不支持发布自研稳定快照；请先派生本地改编副本 (adapted)`,
    );
  }

  const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, preEntry);
  const treeSha256 = validateManagedSkillDirectory(sourceDir, preEntry.skillName);

  const existingSnapshots = readRawSnapshotsFromDisk(ctx, preEntry.assetId, preEntry.skillName);
  const versionLabel = input.versionLabel?.trim() || `v0.${String(existingSnapshots.length + 1)}.0`;
  if (versionLabel.length > 64) {
    throw new StudioError("VALIDATION_FAILED", "快照版本标签长度不得超过 64 个字符");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const snapshotId = createSnapshotId();

  if (ctx.dryRun) {
    const previewSnapshot = StableSnapshotSchema.parse({
      snapshotId,
      assetId: preEntry.assetId,
      versionLabel,
      treeSha256,
      ...(input.note !== undefined ? { note: input.note } : {}),
      publishedAt: nowIso,
    });
    const previewAsset: AssetManifestEntry = {
      ...preEntry,
      activeStableSnapshotId: snapshotId,
      updatedAt: nowIso,
    };
    return {
      published: false,
      asset: previewAsset,
      snapshot: previewSnapshot,
      snapshotSkillDir: ctx.managedStore.getSnapshotVersionSkillDir(
        preEntry.assetId,
        snapshotId,
        preEntry.skillName,
      ),
      currentLinkPath: ctx.managedStore.getSnapshotCurrentSkillLink(
        preEntry.assetId,
        preEntry.skillName,
      ),
    };
  }

  return ctx.withWriteLockSync(() => {
    const assetsFile = readLibraryAssetsFile(library.rootPath);
    const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
    if (!entry) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
    }
    const latestSourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
    validateManagedSkillDirectory(latestSourceDir, entry.skillName);

    const published = ctx.managedStore.publishStableSnapshotFromDir({
      assetId: entry.assetId,
      snapshotId,
      skillName: entry.skillName,
      sourceSkillDir: latestSourceDir,
      versionLabel,
      ...(input.note !== undefined ? { note: input.note } : {}),
      publishedAt: nowIso,
    });

    const updatedAsset: AssetManifestEntry = {
      ...entry,
      activeStableSnapshotId: published.snapshot.snapshotId,
      updatedAt: nowIso,
    };

    writeLibraryAssetsFile(library.rootPath, {
      ...assetsFile,
      assets: assetsFile.assets.map((a) => (a.assetId === entry.assetId ? updatedAsset : a)),
    });

    const existingReview = ctx.sqliteStore.getReviewRecord(entry.assetId);
    ctx.sqliteStore.upsertReviewRecord(
      ReviewRecordSchema.parse({
        assetId: entry.assetId,
        collectedAt: existingReview?.collectedAt ?? entry.createdAt,
        lastViewedAt: existingReview?.lastViewedAt ?? null,
        lastUpdatedAt: nowIso,
        lastReviewedAt: existingReview?.lastReviewedAt ?? null,
        verifiedInvocationState: existingReview?.verifiedInvocationState ?? "unknown",
        lastVerifiedInvokedAt: existingReview?.lastVerifiedInvokedAt ?? null,
      }),
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "snapshot:publish",
      targetId: entry.assetId,
      status: "ok",
      summary: `发布稳定快照 "${entry.skillName}" ${versionLabel} (${published.snapshot.snapshotId})`,
      details: {
        snapshotId: published.snapshot.snapshotId,
        versionLabel,
        treeSha256: published.snapshot.treeSha256,
      },
      nowIso,
    });

    return {
      published: true,
      asset: updatedAsset,
      snapshot: published.snapshot,
      snapshotSkillDir: published.snapshotSkillDir,
      currentLinkPath: published.currentLinkPath,
    };
  });
}

/**
 * List historical stable snapshots with retention protection evaluation (`R-07`, `T041`):
 * - Active snapshot (`activeStableSnapshotId`) and locked snapshots are permanently retained.
 * - Unreferenced historical snapshots keep the most recent `retentionLimit` (default 20).
 */
export function listStableSnapshots(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; retentionLimit?: number },
): ListStableSnapshotsResult {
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
  const configuredLimit =
    input.retentionLimit ??
    store?.getSetting<number>("snapshotRetentionCount", DEFAULT_SNAPSHOT_RETENTION_COUNT) ??
    DEFAULT_SNAPSHOT_RETENTION_COUNT;
  const retentionLimit = Math.max(0, Math.trunc(configuredLimit));

  const pinnedIds = new Set(
    store?.getSetting<string[]>(`locked_snapshots:${entry.assetId}`, []) ?? [],
  );
  const isAssetLockedPolicy = entry.updatePolicy === "locked";

  const rawList = readRawSnapshotsFromDisk(ctx, entry.assetId, entry.skillName);
  let unreferencedRetainedCount = 0;
  const snapshots: StableSnapshotListItem[] = [];
  const pruneCandidates: SnapshotId[] = [];

  for (const item of rawList) {
    const snapId = item.snapshot.snapshotId;
    const isActive = snapId === entry.activeStableSnapshotId;
    const isLockedOrReferenced = isAssetLockedPolicy || pinnedIds.has(snapId);

    let protectedReason: SnapshotProtectionReason = null;
    if (isActive) {
      protectedReason = "active";
    } else if (isLockedOrReferenced) {
      protectedReason = "locked-policy";
    } else if (unreferencedRetainedCount < retentionLimit) {
      protectedReason = "within-retention-window";
      unreferencedRetainedCount++;
    } else {
      pruneCandidates.push(snapId);
    }

    snapshots.push({
      snapshot: item.snapshot,
      isActive,
      isLockedOrReferenced,
      protectedReason,
      materialAvailable: item.materialAvailable,
      integrityValid: item.integrityValid,
    });
  }

  return {
    assetId: entry.assetId,
    skillName: entry.skillName,
    activeStableSnapshotId: entry.activeStableSnapshotId,
    retentionLimit,
    snapshots,
    pruneCandidates,
  };
}

export function planPruneStableSnapshots(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; retentionLimit?: number },
): PruneStableSnapshotsPlan {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const listing = listStableSnapshots(
    ctx,
    input.retentionLimit !== undefined
      ? { assetId: input.assetId, retentionLimit: input.retentionLimit }
      : { assetId: input.assetId },
  );

  const keptSnapshotIds = listing.snapshots
    .filter((s) => s.protectedReason !== null)
    .map((s) => s.snapshot.snapshotId);

  const planDigest = computePlanDigest({
    libraryId: library.libraryId,
    assetId: listing.assetId,
    retentionLimit: listing.retentionLimit,
    activeStableSnapshotId: listing.activeStableSnapshotId,
    keptSnapshotIds,
    pruneCandidates: listing.pruneCandidates,
  });

  return {
    libraryId: library.libraryId,
    assetId: listing.assetId,
    skillName: listing.skillName,
    retentionLimit: listing.retentionLimit,
    activeStableSnapshotId: listing.activeStableSnapshotId,
    keptSnapshotIds,
    pruneCandidates: listing.pruneCandidates,
    planDigest,
  };
}

export function executePruneStableSnapshots(
  ctx: StudioEngineContext,
  input: {
    assetId: AssetId;
    retentionLimit?: number;
    planDigest?: string;
    nowIso?: string;
  },
): ExecutePruneStableSnapshotsResult {
  const currentPlan = planPruneStableSnapshots(
    ctx,
    input.retentionLimit !== undefined
      ? { assetId: input.assetId, retentionLimit: input.retentionLimit }
      : { assetId: input.assetId },
  );

  if (input.planDigest !== undefined && input.planDigest !== currentPlan.planDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "快照清理预览计划已过期（快照状态已变更），请重新预览确认",
      {
        details: {
          expectedPlanDigest: currentPlan.planDigest,
          receivedPlanDigest: input.planDigest,
        },
      },
    );
  }

  if (ctx.dryRun || currentPlan.pruneCandidates.length === 0) {
    return {
      pruned: false,
      plan: currentPlan,
      prunedSnapshotIds: [],
    };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  return ctx.withWriteLockSync(() => {
    const prunedSnapshotIds: SnapshotId[] = [];
    for (const snapId of currentPlan.pruneCandidates) {
      if (snapId === currentPlan.activeStableSnapshotId) {
        continue;
      }
      const snapDir = ctx.managedStore.getSnapshotVersionDir(currentPlan.assetId, snapId);
      if (isPathInside(snapDir, ctx.managedStore.rootDir) && fs.existsSync(snapDir)) {
        fs.rmSync(snapDir, { recursive: true, force: true });
        prunedSnapshotIds.push(snapId);
      }
    }

    ctx.sqliteStore.appendOperationLog({
      libraryId: currentPlan.libraryId,
      operation: "snapshot:prune",
      targetId: currentPlan.assetId,
      status: "ok",
      summary: `清理资产 "${currentPlan.skillName}" 超限未引用历史快照 ${prunedSnapshotIds.length} 个`,
      nowIso,
    });

    return {
      pruned: true,
      plan: currentPlan,
      prunedSnapshotIds,
    };
  });
}
