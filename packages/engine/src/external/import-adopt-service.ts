import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  AssetManifestEntrySchema,
  createAssetId,
  createLockEntryId,
  createSnapshotId,
  type DiscoveredExternalInstallation,
  type ExternalCollectionLock,
  ExternalCollectionLockSchema,
  type ExternalHostTarget,
  type LibraryId,
  type RegisteredLibrary,
  ReviewRecordSchema,
  type SkillAuditReport,
  SkillNameSchema,
  StudioError,
  type StudioHostId,
} from "@skill-studio/shared";
import { rewriteSkillFrontmatterNameIfNeeded } from "../authoring/editor-service.js";
import { validateManagedSkillDirectory } from "../authoring/snapshot-service.js";
import type { StudioEngineContext } from "../context.js";
import { auditSkillDirectory } from "../diagnostics/skill-audit-service.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import {
  copyDirectorySafeSync,
  isPathInside,
  switchSymlinkAtomicSync,
  writeFileAtomicSync,
} from "../lib/fs-atomic.js";
import { computePlanDigest } from "../lib/tree-hash.js";
import {
  allocateSourceAssetRelativePath,
  COLLECTIONS_LOCK_FILENAME,
  LIBRARY_ASSETS_FILENAME,
  readCollectionsLockFile,
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
  writeCollectionsLockFile,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";
import {
  computeExternalContentTreeSha256,
  EXTERNAL_CONTENT_EXCLUDES,
  inspectExternalProvenance,
  isProtectedSystemPath,
  isProtectedToolSkillName,
} from "./provenance-analyzer.js";

export type ExternalResultingKind = "external" | "adapted";

export interface ImportExternalCopyResult {
  readonly imported: boolean;
  readonly installation: DiscoveredExternalInstallation;
  readonly asset: AssetManifestEntry;
  readonly lock: ExternalCollectionLock | null;
  readonly audit: SkillAuditReport;
}

export interface AdoptPlan {
  readonly libraryId: LibraryId;
  readonly installPath: string;
  readonly skillName: string;
  readonly installation: DiscoveredExternalInstallation;
  readonly resultingKind: ExternalResultingKind;
  readonly hostTargets: ExternalHostTarget[];
  readonly steps: string[];
  readonly canExecute: boolean;
  readonly requiresSecurityAcknowledgement: boolean;
  readonly audit: SkillAuditReport | null;
  readonly blockReason: string | null;
  readonly planDigest: string;
}

export interface ExecuteAdoptResult {
  readonly adopted: boolean;
  readonly plan: AdoptPlan;
  readonly asset: AssetManifestEntry;
  readonly hostLinkTarget: string | null;
}

interface MaterializedAsset {
  readonly asset: AssetManifestEntry;
  readonly lock: ExternalCollectionLock | null;
  readonly hostLinkTarget: string;
  readonly createdSourceDir: string | null;
}

function requireLibrary(ctx: StudioEngineContext): RegisteredLibrary {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }
  return library;
}

function decideResultingKind(info: DiscoveredExternalInstallation): ExternalResultingKind {
  return info.provenanceConfidence === "verified" &&
    info.verifiedUpstream !== null &&
    !info.hasLocalModifications
    ? "external"
    : "adapted";
}

/**
 * Materialize external content into L1/L2 and update L1 manifests (sync, caller holds write lock).
 * - `external`: immutable L2 revision + `collections.lock.json` entry (never executes any file).
 * - `adapted`: L1 source copy (optionally publishing an initial stable snapshot).
 */
function materializeExternalContent(
  ctx: StudioEngineContext,
  library: RegisteredLibrary,
  input: {
    assetId: AssetId;
    info: DiscoveredExternalInstallation;
    realDir: string;
    skillName: string;
    kind: ExternalResultingKind;
    publishInitialSnapshot: boolean;
    securityRiskAcknowledged?: boolean;
    nowIso: string;
  },
): MaterializedAsset {
  const { info, nowIso } = input;
  const upstream = info.verifiedUpstream;
  const assetsFile = readLibraryAssetsFile(library.rootPath);

  if (input.kind === "external") {
    const effectiveUpstream =
      upstream ??
      (input.securityRiskAcknowledged
        ? {
            sourceType: "local" as const,
            locator: input.realDir,
            skillSubPath: ".",
            commitSha: null,
          }
        : null);
    if (!effectiveUpstream) {
      throw new StudioError("VALIDATION_FAILED", "缺少已核实上游信息，无法作为第三方受管原版纳管");
    }
    const staging = ctx.managedStore.createStagingWorkspace("ext-import");
    try {
      const stagedDir = path.join(staging.dir, input.skillName);
      copyDirectorySafeSync(input.realDir, stagedDir, { excludeNames: EXTERNAL_CONTENT_EXCLUDES });
      if (input.skillName !== info.detectedSkillName) {
        rewriteSkillFrontmatterNameIfNeeded(stagedDir, input.skillName);
      }
      const committed = ctx.managedStore.stageAndCommitExternalRevision(
        input.assetId,
        input.skillName,
        stagedDir,
      );
      const lockEntryId = createLockEntryId();
      const asset = AssetManifestEntrySchema.parse({
        assetId: input.assetId,
        skillName: input.skillName,
        kind: "external",
        authoringMode: "readonly",
        sourceRef: lockEntryId,
        upstreamOrigin: {
          repoUrl: effectiveUpstream.locator,
          subPath: effectiveUpstream.skillSubPath,
          ...(effectiveUpstream.commitSha ? { baseRevisionSha: effectiveUpstream.commitSha } : {}),
        },
        activeStableSnapshotId: null,
        updatePolicy: "inherit",
        ...(input.securityRiskAcknowledged ? { securityRiskAcknowledgedAt: nowIso } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      const lock = ExternalCollectionLockSchema.parse({
        lockEntryId,
        assetId: input.assetId,
        sourceType: effectiveUpstream.sourceType,
        repoUrlOrPath: effectiveUpstream.locator,
        skillSubPath: effectiveUpstream.skillSubPath,
        skillName: input.skillName,
        lockedCommitSha: effectiveUpstream.commitSha,
        lockedTreeSha256: committed.treeSha256,
        lockedAt: nowIso,
      });
      const locksFile = readCollectionsLockFile(library.rootPath);
      writeLibraryAssetsFile(library.rootPath, {
        ...assetsFile,
        assets: [...assetsFile.assets, asset],
      });
      writeCollectionsLockFile(library.rootPath, {
        ...locksFile,
        entries: [...locksFile.entries, lock],
      });
      return { asset, lock, hostLinkTarget: committed.currentLinkPath, createdSourceDir: null };
    } finally {
      staging.cleanup();
    }
  }

  const sourceRef = allocateSourceAssetRelativePath(
    assetsFile.assets,
    input.assetId,
    input.skillName,
  );
  let asset = AssetManifestEntrySchema.parse({
    assetId: input.assetId,
    skillName: input.skillName,
    kind: "adapted",
    authoringMode: "handwritten",
    sourceRef,
    ...(upstream
      ? {
          upstreamOrigin: {
            repoUrl: upstream.locator,
            subPath: upstream.skillSubPath,
            ...(upstream.commitSha ? { baseRevisionSha: upstream.commitSha } : {}),
          },
        }
      : {}),
    activeStableSnapshotId: null,
    updatePolicy: "inherit",
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, asset);
  if (fs.existsSync(sourceDir)) {
    throw new StudioError("CONFLICT_BLOCKED", `目标源码目录已存在，拒绝覆盖: "${sourceDir}"`);
  }
  copyDirectorySafeSync(input.realDir, sourceDir, { excludeNames: EXTERNAL_CONTENT_EXCLUDES });
  if (input.skillName !== info.detectedSkillName) {
    rewriteSkillFrontmatterNameIfNeeded(sourceDir, input.skillName);
  }

  let hostLinkTarget = sourceDir;
  if (input.publishInitialSnapshot) {
    validateManagedSkillDirectory(sourceDir, input.skillName);
    const snapshotId = createSnapshotId();
    const published = ctx.managedStore.publishStableSnapshotFromDir({
      assetId: input.assetId,
      snapshotId,
      skillName: input.skillName,
      sourceSkillDir: sourceDir,
      versionLabel: "v0.1.0",
      note: "外部接管时自动生成的初始稳定快照（保留本地修改）",
      publishedAt: nowIso,
    });
    asset = { ...asset, activeStableSnapshotId: published.snapshot.snapshotId };
    hostLinkTarget = published.currentLinkPath;
  }

  writeLibraryAssetsFile(library.rootPath, {
    ...assetsFile,
    assets: [...assetsFile.assets, asset],
  });
  return { asset, lock: null, hostLinkTarget, createdSourceDir: sourceDir };
}

function recordNewAssetPersonalState(
  ctx: StudioEngineContext,
  library: RegisteredLibrary,
  asset: AssetManifestEntry,
  operation: string,
  summary: string,
  nowIso: string,
): void {
  ctx.sqliteStore.upsertReviewRecord(
    ReviewRecordSchema.parse({
      assetId: asset.assetId,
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
    operation,
    targetId: asset.assetId,
    status: "ok",
    summary,
    nowIso,
  });
}

/**
 * Lossless independent copy import (`Import`): creates a new `ast_<ulid>` asset while leaving the
 * original external host file/symlink 100% untouched (`AC-12`, `FR-009`).
 */
export async function importExternalCopy(
  ctx: StudioEngineContext,
  input: {
    installPath: string;
    skillName?: string;
    acknowledgeSecurityRisks?: boolean;
    nowIso?: string;
  },
): Promise<ImportExternalCopyResult> {
  const library = requireLibrary(ctx);
  const info = await inspectExternalProvenance(ctx, { installPath: input.installPath });

  if (info.entryKind === "broken-external-symlink" || !info.resolvedRealPath) {
    throw new StudioError("CONFLICT_BLOCKED", `失效外部软链接无可导入内容: "${info.installPath}"`);
  }

  const requestedSkillName = input.skillName?.trim();
  if (info.adoptableStatus === "blocked-protected") {
    if (isProtectedSystemPath(info.installPath, info.resolvedRealPath)) {
      throw new StudioError("PROTECTED_TARGET", `拒绝导入受保护系统路径: "${info.installPath}"`, {
        details: { installPath: info.installPath, blockReason: info.blockReason },
      });
    }
    if (!requestedSkillName || isProtectedToolSkillName(requestedSkillName)) {
      throw new StudioError(
        "PROTECTED_TARGET",
        `受保护工具技能 "${info.detectedSkillName}" 禁止原名导入，请指定不以 speckit- 开头的新技能名作为二改副本`,
        {
          details: {
            installPath: info.installPath,
            blockReason: info.blockReason,
            requiresRenameForFork: true,
          },
        },
      );
    }
  }

  const skillName = SkillNameSchema.parse(requestedSkillName || info.detectedSkillName.trim());
  if (isProtectedToolSkillName(skillName)) {
    throw new StudioError("PROTECTED_TARGET", `目标技能名不允许使用受保护前缀: "${skillName}"`, {
      details: { installPath: info.installPath, skillName },
    });
  }

  const audit = auditSkillDirectory(info.resolvedRealPath, {
    expectedSkillName: info.detectedSkillName,
    isExternal: true,
  });
  if (audit.highestLevel === "fatal") {
    const reason = audit.issues
      .filter((i) => i.tier === "fatal")
      .map((i) => `${i.title}：${i.message}`)
      .join("；");
    throw new StudioError("VALIDATION_FAILED", `无法导入 "${skillName}"：${reason}`, {
      details: { audit },
    });
  }
  const ackRisk = input.acknowledgeSecurityRisks ?? false;
  if (audit.highestLevel === "security" && !ackRisk) {
    const reason = audit.issues
      .filter((i) => i.tier === "security")
      .map((i) => `${i.title} (${i.file}${i.line ? `:${i.line}` : ""})`)
      .join("；");
    throw new StudioError(
      "VALIDATION_FAILED",
      `已暂停导入 "${skillName}"：检测到安全风险 [${reason}]。如已知悉风险仍要导入，请先勾选风险确认。`,
      { details: { audit, requiresSecurityAcknowledgement: true } },
    );
  }

  const isSecurityQuarantine = audit.highestLevel === "security" && ackRisk;
  const kind = isSecurityQuarantine
    ? "external"
    : skillName === info.detectedSkillName
      ? decideResultingKind(info)
      : "adapted";
  const nowIso = input.nowIso ?? new Date().toISOString();
  const assetId = createAssetId();

  if (ctx.dryRun) {
    const preview = AssetManifestEntrySchema.parse({
      assetId,
      skillName,
      kind,
      authoringMode: kind === "external" ? "readonly" : "handwritten",
      sourceRef:
        kind === "external"
          ? createLockEntryId()
          : allocateSourceAssetRelativePath(
              readLibraryAssetsFile(library.rootPath).assets,
              assetId,
              skillName,
            ),
      activeStableSnapshotId: null,
      updatePolicy: "inherit",
      ...(kind === "external" && audit.highestLevel === "security" && ackRisk
        ? { securityRiskAcknowledgedAt: nowIso }
        : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return { imported: false, installation: info, asset: preview, lock: null, audit };
  }

  const realDir = info.resolvedRealPath;
  return ctx.withWriteLockSync(() => {
    const materialized = materializeExternalContent(ctx, library, {
      assetId,
      info,
      realDir,
      skillName,
      kind,
      publishInitialSnapshot: false,
      securityRiskAcknowledged: audit.highestLevel === "security" && ackRisk,
      nowIso,
    });
    recordNewAssetPersonalState(
      ctx,
      library,
      materialized.asset,
      "external:importCopy",
      `导入外部安装 "${info.installPath}" 为独立${kind === "external" ? "受管原版" : "改编"}副本 (${assetId})，原安装保持不变`,
      nowIso,
    );
    return {
      imported: true,
      installation: info,
      asset: materialized.asset,
      lock: materialized.lock,
      audit,
    };
  });
}

/**
 * Pure read-only adoption plan (`AC-12`, `FR-009`, Constitution IV Adopt red lines).
 */
export async function planAdopt(
  ctx: StudioEngineContext,
  input: { installPath: string; acknowledgeSecurityRisks?: boolean },
): Promise<AdoptPlan> {
  const library = requireLibrary(ctx);
  const info = await inspectExternalProvenance(ctx, { installPath: input.installPath });
  const audit =
    info.resolvedRealPath && fs.existsSync(info.resolvedRealPath)
      ? auditSkillDirectory(info.resolvedRealPath, {
          expectedSkillName: info.detectedSkillName,
          isExternal: true,
        })
      : null;

  const hasFatal = audit?.highestLevel === "fatal";
  const hasSecurity = audit?.highestLevel === "security";
  const ackRisk = input.acknowledgeSecurityRisks ?? false;
  const requiresSecurityAcknowledgement = !hasFatal && Boolean(hasSecurity);
  const resultingKind = hasSecurity ? "external" : decideResultingKind(info);

  let blockReason = info.blockReason;
  if (!blockReason && hasFatal && audit) {
    blockReason = audit.issues
      .filter((i) => i.tier === "fatal")
      .map((i) => `${i.title}：${i.message}`)
      .join("；");
  } else if (!blockReason && hasSecurity && !ackRisk && audit) {
    blockReason = `检测到安全风险（${audit.issues
      .filter((i) => i.tier === "security")
      .map((i) => i.title)
      .join("、")}），接管前需先确认已知悉风险`;
  }

  const canExecute = info.adoptableStatus === "eligible" && !hasFatal && (!hasSecurity || ackRisk);

  const contentTree =
    info.resolvedRealPath && fs.existsSync(info.resolvedRealPath)
      ? (() => {
          try {
            return computeExternalContentTreeSha256(info.resolvedRealPath);
          } catch {
            return null;
          }
        })()
      : null;

  const linkedHosts = info.hostTargets.map((t) => t.hostId).join(", ") || "无";
  const steps =
    info.adoptableStatus === "eligible" && !hasFatal
      ? [
          `先备份原位置 "${info.installPath}" 到安全回滚暂存区 (adopt-rollback)`,
          resultingKind === "adapted"
            ? "检测到本地修改：保存为“我的修改版 (adapted)”并生成初始正式版 v0.1.0"
            : "内容与已核实来源一致：纳入技能库作为只读收藏原版管理",
          `将原位置切换为受管链接（影响工具：${linkedHosts}）`,
          "如中途发生任何异常，自动从 adopt-rollback 完整恢复原状",
        ]
      : [];

  const planDigest = computePlanDigest({
    libraryId: library.libraryId,
    installPath: info.installPath,
    entryKind: info.entryKind,
    linkTarget: info.linkTarget,
    resolvedRealPath: info.resolvedRealPath,
    contentTree,
    adoptableStatus: info.adoptableStatus,
    resultingKind,
    ackRisk,
    skillName: info.detectedSkillName,
  });

  return {
    libraryId: library.libraryId,
    installPath: info.installPath,
    skillName: info.detectedSkillName,
    installation: info,
    resultingKind,
    hostTargets: info.hostTargets,
    steps,
    canExecute,
    requiresSecurityAcknowledgement,
    audit,
    blockReason,
    planDigest,
  };
}

function maybeInjectAdoptFault(ctx: StudioEngineContext, point: string): void {
  if (ctx.env.SKILL_STUDIO_TEST_ADOPT_FAULT?.trim() === point) {
    throw new StudioError("INTERNAL_ERROR", `注入的接管测试故障 (${point})`);
  }
}

function moveDirectoryPreservingIdentity(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") {
      throw error;
    }
    fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

function restoreRawFile(filePath: string, raw: string | null): void {
  if (raw === null) {
    fs.rmSync(filePath, { force: true });
  } else {
    writeFileAtomicSync(filePath, raw);
  }
}

/**
 * Two-phase rollbackable explicit adoption (`Adopt`): verify eligibility + `planDigest` ->
 * full backup to `staging/adopt-rollback/<opId>` -> materialize (`adapted` + initial snapshot when
 * locally modified) -> atomically replace host path with a managed symlink -> verify realpath.
 * Any failure restores the original host target and L1/L2 state from backup (`AC-12`, `FR-009`).
 */
export async function executeAdopt(
  ctx: StudioEngineContext,
  input: {
    installPath: string;
    acknowledgeSecurityRisks?: boolean;
    planDigest?: string;
    nowIso?: string;
  },
): Promise<ExecuteAdoptResult> {
  const plan = await planAdopt(ctx, {
    installPath: input.installPath,
    acknowledgeSecurityRisks: input.acknowledgeSecurityRisks ?? false,
  });
  const info = plan.installation;

  if (!plan.canExecute) {
    throw new StudioError(
      info.adoptableStatus === "blocked-protected" ? "PROTECTED_TARGET" : "CONFLICT_BLOCKED",
      `拒绝接管 "${info.installPath}"（${info.adoptableStatus}）：${info.blockReason ?? "不满足接管准入条件"}`,
      { details: { adoptableStatus: info.adoptableStatus, installPath: info.installPath } },
    );
  }
  if (input.planDigest !== undefined && input.planDigest !== plan.planDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "接管迁移计划已过期（现场状态发生漂移），请重新预览并确认",
      { details: { expectedPlanDigest: plan.planDigest, receivedPlanDigest: input.planDigest } },
    );
  }

  const library = requireLibrary(ctx);
  const realDir = info.resolvedRealPath;
  if (!realDir) {
    throw new StudioError("CONFLICT_BLOCKED", `外部安装内容不可读: "${info.installPath}"`);
  }

  const skillName = info.detectedSkillName;
  const nowIso = input.nowIso ?? new Date().toISOString();
  const assetId = createAssetId();

  if (ctx.dryRun) {
    const preview = AssetManifestEntrySchema.parse({
      assetId,
      skillName,
      kind: plan.resultingKind,
      authoringMode: plan.resultingKind === "external" ? "readonly" : "handwritten",
      sourceRef: plan.resultingKind === "external" ? createLockEntryId() : `skills/${skillName}`,
      activeStableSnapshotId: null,
      updatePolicy: "inherit",
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return { adopted: false, plan, asset: preview, hostLinkTarget: null };
  }

  return await ctx.withWriteLock(() => {
    const opId = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const rollbackDir = path.join(ctx.managedStore.rootDir, "staging", "adopt-rollback", opId);
    fs.mkdirSync(rollbackDir, { recursive: true });

    const assetsPath = path.join(library.rootPath, LIBRARY_ASSETS_FILENAME);
    const locksPath = path.join(library.rootPath, COLLECTIONS_LOCK_FILENAME);
    const rawAssets = fs.existsSync(assetsPath) ? fs.readFileSync(assetsPath, "utf8") : null;
    const rawLocks = fs.existsSync(locksPath) ? fs.readFileSync(locksPath, "utf8") : null;
    fs.writeFileSync(
      path.join(rollbackDir, "rollback-manifest.json"),
      JSON.stringify(
        {
          installPath: info.installPath,
          entryKind: info.entryKind,
          linkTarget: info.linkTarget,
          libraryAssetsRaw: rawAssets,
          collectionsLockRaw: rawLocks,
        },
        null,
        2,
      ),
      "utf8",
    );
    const originalBackupPath = path.join(rollbackDir, "original", path.basename(info.installPath));

    let materialized: MaterializedAsset | null = null;
    let assetStorageTouched = false;
    let movedOriginal = false;
    let removedOriginalSymlink = false;
    let createdManagedLink = false;

    try {
      assetStorageTouched = true;
      materialized = materializeExternalContent(ctx, library, {
        assetId,
        info,
        realDir,
        skillName,
        kind: plan.resultingKind,
        publishInitialSnapshot: true,
        securityRiskAcknowledged:
          plan.resultingKind === "external" &&
          plan.audit?.highestLevel === "security" &&
          (input.acknowledgeSecurityRisks ?? false),
        nowIso,
      });
      maybeInjectAdoptFault(ctx, "after-materialize");

      if (info.entryKind === "external-directory") {
        moveDirectoryPreservingIdentity(info.installPath, originalBackupPath);
        movedOriginal = true;
      } else {
        fs.unlinkSync(info.installPath);
        removedOriginalSymlink = true;
      }

      switchSymlinkAtomicSync(info.installPath, materialized.hostLinkTarget);
      createdManagedLink = true;
      maybeInjectAdoptFault(ctx, "after-replace");

      const actualReal = fs.realpathSync(info.installPath);
      const expectedReal = fs.realpathSync(materialized.hostLinkTarget);
      if (actualReal !== expectedReal) {
        throw new StudioError(
          "INTERNAL_ERROR",
          `接管后 realpath 核验失败: 期望 ${expectedReal}，实际 ${actualReal}`,
        );
      }

      const firstHost = plan.hostTargets[0];
      if (firstHost) {
        ctx.sqliteStore.upsertManagedLinkHint({
          installPath: info.installPath,
          libraryId: library.libraryId,
          assetId,
          hostId: firstHost.hostId,
          scope: firstHost.scope,
          projectPath: firstHost.projectPath,
          mode: "stable",
          updatedAt: nowIso,
        });
      }
      recordNewAssetPersonalState(
        ctx,
        library,
        materialized.asset,
        "external:executeAdopt",
        `显式接管外部安装 "${info.installPath}" 为${plan.resultingKind === "adapted" ? "本地改编" : "受管原版"}资产 (${assetId})`,
        nowIso,
      );

      fs.rmSync(rollbackDir, { recursive: true, force: true });
      return {
        adopted: true,
        plan,
        asset: materialized.asset,
        hostLinkTarget: materialized.hostLinkTarget,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      try {
        if (createdManagedLink) {
          const st = fs.lstatSync(info.installPath, { throwIfNoEntry: false });
          if (st?.isSymbolicLink()) {
            fs.unlinkSync(info.installPath);
          }
        }
        if (movedOriginal) {
          moveDirectoryPreservingIdentity(originalBackupPath, info.installPath);
        }
        if (removedOriginalSymlink && info.linkTarget) {
          fs.symlinkSync(info.linkTarget, info.installPath);
        }
        restoreRawFile(assetsPath, rawAssets);
        restoreRawFile(locksPath, rawLocks);
        if (assetStorageTouched) {
          ctx.managedStore.removeAssetStorage(assetId);
        }
        const createdSourceDir = materialized?.createdSourceDir ?? null;
        if (createdSourceDir && isPathInside(createdSourceDir, library.rootPath)) {
          fs.rmSync(createdSourceDir, { recursive: true, force: true });
          const parent = path.dirname(createdSourceDir);
          if (
            path.basename(parent) === assetId &&
            fs.existsSync(parent) &&
            fs.readdirSync(parent).length === 0
          ) {
            fs.rmdirSync(parent);
          }
        }
        fs.rmSync(rollbackDir, { recursive: true, force: true });
      } catch (rollbackError) {
        throw new StudioError(
          "INTERNAL_ERROR",
          `外部接管失败且自动还原未完成，原现场备份保留于 "${rollbackDir}": ${reason}`,
          {
            cause: rollbackError,
            details: { rolledBack: false, rollbackDir, installPath: info.installPath },
          },
        );
      }
      throw new StudioError(
        "INTERNAL_ERROR",
        `外部接管失败，已从 staging/adopt-rollback 备份完整还原原现场: ${reason}`,
        { cause: error, details: { rolledBack: true, installPath: info.installPath } },
      );
    }
  });
}

export interface RemoveBrokenExternalSymlinksOptions {
  readonly installPaths: readonly string[];
}

export interface RemovedBrokenExternalSymlinkItem {
  readonly installPath: string;
  readonly skillName: string;
  readonly hostId: StudioHostId;
  readonly scope: "global" | "project";
  readonly linkTarget: string | null;
}

export interface RemoveBrokenExternalSymlinksResult {
  readonly removed: RemovedBrokenExternalSymlinkItem[];
  readonly skipped: Array<{ readonly installPath: string; readonly reason: string }>;
}

/**
 * Explicitly remove one or more dangling external symlinks (`broken-external-symlink`)
 * after strict upfront ownership & live filesystem verification.
 * Never deletes directories, regular files, valid symlinks, or managed symlinks.
 */
export function removeBrokenExternalSymlinks(
  ctx: StudioEngineContext,
  options: RemoveBrokenExternalSymlinksOptions,
): RemoveBrokenExternalSymlinksResult {
  const uniquePaths: string[] = [];
  const seen = new Set<string>();
  for (const rawPath of options.installPaths) {
    const trimmed = rawPath.trim();
    if (!trimmed) {
      continue;
    }
    const resolved = path.resolve(trimmed);
    if (!seen.has(resolved)) {
      seen.add(resolved);
      uniquePaths.push(resolved);
    }
  }
  if (uniquePaths.length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "请至少指定一个待删除的失效外部连接路径");
  }

  return ctx.withWriteLockSync(() => {
    const scan = scanInstallations(ctx, { allTargets: true });
    const allByPath = new Map<string, (typeof scan.evaluations)[number]>();
    const brokenByPath = new Map<string, (typeof scan.evaluations)[number]>();

    for (const ev of scan.evaluations) {
      const norm = path.resolve(ev.installPath);
      allByPath.set(norm, ev);
      if (ev.ownership === "broken-external-symlink") {
        brokenByPath.set(norm, ev);
      }
    }

    const toUnlink: Array<(typeof scan.evaluations)[number]> = [];
    const skipped: Array<{ readonly installPath: string; readonly reason: string }> = [];

    // Validate all targets before performing any unlink
    for (const normPath of uniquePaths) {
      const brokenEv = brokenByPath.get(normPath);
      if (!brokenEv) {
        const otherEv = allByPath.get(normPath);
        if (otherEv) {
          throw new StudioError(
            "CONFLICT_BLOCKED",
            `目标不是“原文件已丢失的外部连接”（当前状态：${otherEv.ownership}），拒绝删除: "${normPath}"`,
          );
        }
        const st = fs.lstatSync(normPath, { throwIfNoEntry: false });
        if (!st) {
          skipped.push({ installPath: normPath, reason: "目标已不存在，无需删除" });
          continue;
        }
        throw new StudioError(
          "CONFLICT_BLOCKED",
          `目标不在已扫描的失效外部连接清单中，拒绝删除: "${normPath}"`,
        );
      }

      const st = fs.lstatSync(brokenEv.installPath, { throwIfNoEntry: false });
      if (!st) {
        skipped.push({ installPath: brokenEv.installPath, reason: "目标已不存在，无需删除" });
        continue;
      }
      if (!st.isSymbolicLink()) {
        throw new StudioError(
          "CONFLICT_BLOCKED",
          `目标不是软链接，拒绝删除: "${brokenEv.installPath}"`,
        );
      }
      if (fs.existsSync(brokenEv.installPath)) {
        throw new StudioError(
          "CONFLICT_BLOCKED",
          `软链接指向的原文件当前存在，并非失效连接，拒绝删除: "${brokenEv.installPath}"`,
        );
      }
      toUnlink.push(brokenEv);
    }

    const removed: RemovedBrokenExternalSymlinkItem[] = [];
    for (const ev of toUnlink) {
      fs.unlinkSync(ev.installPath);
      removed.push({
        installPath: ev.installPath,
        skillName: ev.skillName,
        hostId: ev.hostId,
        scope: ev.scope,
        linkTarget: ev.linkTarget,
      });
    }

    return { removed, skipped };
  });
}

export interface RemoveExternalInstallationOptions {
  readonly installPath: string;
}

export interface RemoveExternalInstallationResult {
  readonly removed: boolean;
  readonly installPath: string;
  readonly skillName: string;
  readonly hostId: StudioHostId;
  readonly scope: "global" | "project";
  readonly entryKind: "external-symlink" | "external-directory" | "broken-external-symlink";
  readonly linkTarget: string | null;
}

/**
 * Explicitly remove a single unmanaged external installation (`external-symlink`,
 * `external-directory`, or `broken-external-symlink`) inside a scanned host directory.
 * For symlinks, ONLY the symlink itself is unlinked (target directory is never touched).
 * Strictly blocks Skill Studio managed links, protected `speckit-*` tools, and outside paths.
 */
export function removeExternalInstallation(
  ctx: StudioEngineContext,
  options: RemoveExternalInstallationOptions,
): RemoveExternalInstallationResult {
  const trimmed = options.installPath.trim();
  if (!trimmed) {
    throw new StudioError("INVALID_ARGUMENT", "请指定待移除的外部安装路径");
  }
  const normPath = path.resolve(trimmed);

  return ctx.withWriteLockSync(() => {
    const scan = scanInstallations(ctx, { allTargets: true });
    const matched = scan.evaluations.find((ev) => path.resolve(ev.installPath) === normPath);

    if (!matched) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `目标不在已扫描的 AI 工具安装清单中，拒绝删除: "${normPath}"`,
      );
    }

    if (matched.skillName.startsWith("speckit-")) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `受保护的研发工具技能 "${matched.skillName}" 禁止通过外部清理删除`,
      );
    }

    if (
      matched.ownership !== "external-symlink" &&
      matched.ownership !== "external-directory" &&
      matched.ownership !== "broken-external-symlink"
    ) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `目标属于 Skill Studio 受管安装（${matched.ownership}），请通过技能启停管理而非外部删除: "${matched.installPath}"`,
      );
    }

    const st = fs.lstatSync(matched.installPath, { throwIfNoEntry: false });
    if (!st) {
      return {
        removed: false,
        installPath: matched.installPath,
        skillName: matched.skillName,
        hostId: matched.hostId,
        scope: matched.scope,
        entryKind: matched.ownership,
        linkTarget: matched.linkTarget,
      };
    }

    if (st.isSymbolicLink()) {
      fs.unlinkSync(matched.installPath);
    } else if (st.isDirectory()) {
      fs.rmSync(matched.installPath, { recursive: true, force: true });
    } else {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `目标既不是软链接也不是目录，拒绝删除: "${matched.installPath}"`,
      );
    }

    const existingStore = ctx.getExistingSqliteStoreOrNull();
    if (existingStore) {
      const activeLib = ctx.resolveEffectiveLibrary({ requireActive: false });
      existingStore.appendOperationLog({
        libraryId: activeLib?.libraryId ?? null,
        operation: "external:removeInstallation",
        targetId: matched.installPath,
        status: "ok",
        summary: `移除外部安装 "${matched.skillName}" (${matched.ownership}) at ${matched.installPath}`,
        nowIso: new Date().toISOString(),
      });
    }

    return {
      removed: true,
      installPath: matched.installPath,
      skillName: matched.skillName,
      hostId: matched.hostId,
      scope: matched.scope,
      entryKind: matched.ownership,
      linkTarget: matched.linkTarget,
    };
  });
}
