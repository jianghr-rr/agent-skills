import fs from "node:fs";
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
  type PresetId,
  ReviewRecordSchema,
  type SkillAuditReport,
  SkillNameSchema,
  type SourceType,
  StudioError,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { auditSkillDirectory } from "../diagnostics/skill-audit-service.js";
import {
  copyDirectorySafeSync,
  isSameOrInsidePath,
  resolveSafeChildPath,
} from "../lib/fs-atomic.js";
import { computeDirectoryTreeSha256, computePlanDigest } from "../lib/tree-hash.js";
import {
  extractZipArchiveSafeSync,
  writeZipArchiveSync,
  type ZipWriteEntryInput,
} from "../lib/zip-archive.js";
import { stripUrlCredentials } from "../sources/credential-provider.js";
import {
  discoverSkillsInMaterializedDir,
  parseSourceLocator,
  withMaterializedSource,
} from "../sources/source-service.js";
import {
  readCollectionsLockFile,
  readLibraryAssetsFile,
  readPresetsFile,
  resolveLibrarySourceAssetDir,
  writeCollectionsLockFile,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";

const EXPORT_EXCLUDED_NAMES = new Set([".git", "node_modules", ".DS_Store", "evals"]);

export interface ExportShareZipInput {
  readonly outputZipPath: string;
  readonly assetIds?: readonly AssetId[];
  readonly presetId?: PresetId;
  readonly nowIso?: string;
}

export interface ExportShareZipResult {
  readonly exported: boolean;
  readonly outputZipPath: string;
  readonly skillCount: number;
  readonly exportedSkills: Array<{
    readonly assetId: AssetId;
    readonly skillName: string;
    readonly entryCount: number;
  }>;
  readonly privacyStripped: true;
}

export type ShareImportSourceKind = "zip" | "skills-lock";

export interface ImportPackageCandidate {
  readonly skillName: string;
  readonly subPath: string;
  readonly sourceType: SourceType;
  readonly originLocator: string;
  readonly commitSha: string | null;
  readonly treeSha256: string;
  readonly sameNameExistingAssetIds: AssetId[];
  readonly audit: SkillAuditReport;
}

export interface ImportPackagePlan {
  readonly libraryId: LibraryId;
  readonly sourceKind: ShareImportSourceKind;
  readonly sourcePath: string;
  readonly candidates: ImportPackageCandidate[];
  readonly canExecute: boolean;
  readonly requiresSecurityAcknowledgement: boolean;
  readonly warnings: string[];
  readonly planDigest: string;
}

export interface ImportPackageRequestInput {
  readonly sourcePath: string;
  readonly skillNames?: readonly string[];
  readonly acknowledgeSecurityRisks?: boolean;
  readonly cwd?: string;
}

export interface ExecuteImportPackageResult {
  readonly imported: boolean;
  readonly plan: ImportPackagePlan;
  readonly assets: AssetManifestEntry[];
  readonly locks: ExternalCollectionLock[];
}

function resolveEffectiveExportDir(
  ctx: StudioEngineContext,
  libraryRoot: string,
  asset: AssetManifestEntry,
): string {
  if (asset.kind === "external") {
    const extDir = ctx.managedStore.getExternalCurrentSkillLink(asset.assetId, asset.skillName);
    if (fs.existsSync(extDir)) {
      return fs.realpathSync(extDir);
    }
    const lock = readCollectionsLockFile(libraryRoot).entries.find(
      (e) => e.assetId === asset.assetId,
    );
    if (lock) {
      const revDir = ctx.managedStore.getExternalRevisionSkillDir(
        asset.assetId,
        lock.lockedTreeSha256,
        asset.skillName,
      );
      if (fs.existsSync(revDir)) {
        return fs.realpathSync(revDir);
      }
    }
    throw new StudioError("NOT_FOUND", `找不到技能 "${asset.skillName}" 的本地内容目录`);
  }

  if (asset.activeStableSnapshotId) {
    const snapDir = ctx.managedStore.getSnapshotVersionSkillDir(
      asset.assetId,
      asset.activeStableSnapshotId,
      asset.skillName,
    );
    if (fs.existsSync(snapDir)) {
      return fs.realpathSync(snapDir);
    }
  }

  const draftDir = resolveLibrarySourceAssetDir(libraryRoot, asset);
  if (!fs.existsSync(draftDir)) {
    throw new StudioError("NOT_FOUND", `找不到技能 "${asset.skillName}" 的源码目录`);
  }
  return fs.realpathSync(draftDir);
}

function collectCleanSkillZipEntries(
  skillRootDir: string,
  skillName: string,
): ZipWriteEntryInput[] {
  const entries: ZipWriteEntryInput[] = [];

  function walk(currentDir: string, relPrefix: string): void {
    const children = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .filter((e) => !EXPORT_EXCLUDED_NAMES.has(e.name))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const child of children) {
      const fullPath = path.join(currentDir, child.name);
      const relPosix = relPrefix ? `${relPrefix}/${child.name}` : child.name;
      const stat = fs.lstatSync(fullPath);

      if (stat.isSymbolicLink()) {
        const resolved = fs.realpathSync(fullPath);
        if (!isSameOrInsidePath(resolved, skillRootDir)) {
          throw new StudioError(
            "VALIDATION_FAILED",
            `导出安全拦截：技能 "${skillName}" 包含指向目录外部的软链接 "${relPosix}"`,
          );
        }
        const targetStat = fs.statSync(resolved);
        if (targetStat.isFile()) {
          entries.push({
            relativePath: `${skillName}/${relPosix}`,
            data: fs.readFileSync(resolved),
          });
        }
        continue;
      }

      if (stat.isDirectory()) {
        walk(fullPath, relPosix);
      } else if (stat.isFile()) {
        let data = fs.readFileSync(fullPath);
        if (relPosix === "workflow.spec.json" || relPosix === "skill-workflow.json") {
          try {
            const parsed = JSON.parse(data.toString("utf8")) as Record<string, unknown>;
            if (Array.isArray(parsed.portableDependencies)) {
              parsed.portableDependencies = parsed.portableDependencies.map((dep) => {
                if (
                  dep &&
                  typeof dep === "object" &&
                  typeof (dep as { sourceHint?: unknown }).sourceHint === "string"
                ) {
                  return {
                    ...(dep as Record<string, unknown>),
                    sourceHint: stripUrlCredentials(
                      String((dep as { sourceHint: string }).sourceHint),
                    ),
                  };
                }
                return dep;
              });
              data = Buffer.from(`${JSON.stringify(parsed, null, 2)}\n`, "utf8");
            }
          } catch {
            // Keep original bytes if malformed
          }
        }
        entries.push({
          relativePath: `${skillName}/${relPosix}`,
          data,
        });
      }
    }
  }

  walk(skillRootDir, "");
  return entries;
}

/**
 * Export one or more skills (or a Preset's valid skills) into a clean, privacy-stripped `.zip` archive (`FR-016`, `AC-7`).
 * Guarantees zero L3 personal notes/tags/categories, zero machine paths, and zero credentials.
 */
export function exportShareArchive(
  ctx: StudioEngineContext,
  input: ExportShareZipInput,
): ExportShareZipResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }

  const rawOut = input.outputZipPath.trim();
  if (!rawOut) {
    throw new StudioError("INVALID_ARGUMENT", "请指定分享压缩包 (.zip) 的保存路径");
  }
  const outputZipPath = path.resolve(rawOut);

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const assetById = new Map(assetsFile.assets.map((a) => [a.assetId, a]));

  const targetAssets: AssetManifestEntry[] = [];
  if (input.presetId) {
    const preset = readPresetsFile(library.rootPath).presets.find(
      (p) => p.presetId === input.presetId,
    );
    if (!preset) {
      throw new StudioError("NOT_FOUND", `未找到指定的常用组合 (${input.presetId})`);
    }
    for (const member of preset.items) {
      const found = assetById.get(member.assetId);
      if (found) {
        targetAssets.push(found);
      }
    }
  }

  for (const id of input.assetIds ?? []) {
    const found = assetById.get(id);
    if (!found) {
      throw new StudioError("NOT_FOUND", `当前技能库中未找到所选技能 (${id})`);
    }
    if (!targetAssets.some((a) => a.assetId === found.assetId)) {
      targetAssets.push(found);
    }
  }

  if (targetAssets.length === 0) {
    throw new StudioError("VALIDATION_FAILED", "没有可导出的有效技能");
  }

  const seenSkillNames = new Set<string>();
  for (const asset of targetAssets) {
    if (seenSkillNames.has(asset.skillName)) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `本次导出同时选了两个同名技能 "${asset.skillName}"，为保证解压目录干净，请分别单独导出`,
      );
    }
    seenSkillNames.add(asset.skillName);
  }

  const allZipEntries: ZipWriteEntryInput[] = [];
  const exportedSkills: Array<{ assetId: AssetId; skillName: string; entryCount: number }> = [];

  for (const asset of targetAssets) {
    const rootDir = resolveEffectiveExportDir(ctx, library.rootPath, asset);
    const audit = auditSkillDirectory(rootDir, {
      expectedSkillName: asset.skillName,
      isExternal: asset.kind === "external",
    });
    if (audit.highestLevel === "fatal") {
      throw new StudioError(
        "VALIDATION_FAILED",
        `无法导出 "${asset.skillName}"：技能入口文件损坏或包含越界链接`,
      );
    }
    if (audit.highestLevel === "security") {
      const secTitles = audit.issues
        .filter((i) => i.tier === "security")
        .map((i) => i.title)
        .join("、");
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `导出安全拦截：技能 "${asset.skillName}" 中检出安全风险（${secTitles}），已阻止打包外发`,
      );
    }

    const skillEntries = collectCleanSkillZipEntries(rootDir, asset.skillName);
    allZipEntries.push(...skillEntries);
    exportedSkills.push({
      assetId: asset.assetId,
      skillName: asset.skillName,
      entryCount: skillEntries.length,
    });
  }

  if (!ctx.dryRun) {
    writeZipArchiveSync(outputZipPath, allZipEntries);
    const nowIso = input.nowIso ?? new Date().toISOString();
    ctx.withWriteLockSync(() => {
      ctx.sqliteStore.appendOperationLog({
        libraryId: library.libraryId,
        operation: "share:exportZip",
        targetId: outputZipPath,
        status: "ok",
        summary: `导出干净分享包 "${path.basename(outputZipPath)}"（共 ${exportedSkills.length} 项技能，已剔除私人备注与本机路径）`,
        nowIso,
      });
    });
  }

  return {
    exported: !ctx.dryRun,
    outputZipPath,
    skillCount: exportedSkills.length,
    exportedSkills,
    privacyStripped: true,
  };
}

interface ParsedLockSkillSpec {
  readonly requestedSkillName: string;
  readonly locator: string;
  readonly ref?: string;
  readonly subPathHint?: string;
}

function parseSkillsLockSpecs(lockFilePath: string): ParsedLockSkillSpec[] {
  const raw = fs.readFileSync(lockFilePath, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `技能锁清单 JSON 格式无法解析: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new StudioError("VALIDATION_FAILED", "技能锁清单格式不正确（应为 JSON 对象）");
  }

  const record = parsed as Record<string, unknown>;
  const lockBaseDir = path.dirname(lockFilePath);
  const specs: ParsedLockSkillSpec[] = [];

  // Format A: community `skills-lock.json` (`{ version: 1|2, skills: { [skillName]: { source, sourceUrl?, skillPath?, subPath?, ref?, commit? } } }`)
  if (record.skills && typeof record.skills === "object" && !Array.isArray(record.skills)) {
    for (const [keyName, rawEntry] of Object.entries(record.skills as Record<string, unknown>)) {
      if (!rawEntry || typeof rawEntry !== "object") continue;
      const entry = rawEntry as Record<string, unknown>;
      const rawSource =
        (typeof entry.sourceUrl === "string" && entry.sourceUrl.trim()) ||
        (typeof entry.source === "string" && entry.source.trim()) ||
        "";
      if (!rawSource) {
        throw new StudioError(
          "VALIDATION_FAILED",
          `skills-lock.json 中技能 "${keyName}" 缺少有效的 source 来源地址`,
        );
      }

      let locator = rawSource;
      if (rawSource.startsWith(".") || rawSource.startsWith("/") || entry.sourceType === "local") {
        locator = path.resolve(lockBaseDir, rawSource);
      }

      let subPathHint: string | undefined;
      const rawSkillPath =
        (typeof entry.skillPath === "string" && entry.skillPath.trim()) ||
        (typeof entry.subPath === "string" && entry.subPath.trim()) ||
        "";
      if (rawSkillPath) {
        const cleaned = rawSkillPath
          .replace(/\\/g, "/")
          .replace(/\/SKILL\.md$/i, "")
          .trim();
        subPathHint = cleaned.length === 0 || cleaned === "SKILL.md" ? "." : cleaned;
      }

      const ref =
        (typeof entry.commit === "string" && entry.commit.trim()) ||
        (typeof entry.ref === "string" && entry.ref.trim()) ||
        undefined;

      specs.push({
        requestedSkillName: SkillNameSchema.parse(keyName.trim()),
        locator,
        ...(ref ? { ref } : {}),
        ...(subPathHint ? { subPathHint } : {}),
      });
    }
    return specs;
  }

  // Format B: Skill Studio `collections.lock.json` (`{ entries: [...] }`)
  if (Array.isArray(record.entries)) {
    for (const rawEntry of record.entries) {
      if (!rawEntry || typeof rawEntry !== "object") continue;
      const entry = rawEntry as Record<string, unknown>;
      const skillName =
        typeof entry.skillName === "string" ? SkillNameSchema.parse(entry.skillName.trim()) : null;
      const repoUrlOrPath =
        typeof entry.repoUrlOrPath === "string" ? entry.repoUrlOrPath.trim() : "";
      if (!skillName || !repoUrlOrPath) continue;
      const subPathHint =
        typeof entry.skillSubPath === "string" && entry.skillSubPath.trim()
          ? entry.skillSubPath.trim()
          : undefined;
      const ref =
        typeof entry.lockedCommitSha === "string" && entry.lockedCommitSha.trim()
          ? entry.lockedCommitSha.trim()
          : undefined;
      specs.push({
        requestedSkillName: skillName,
        locator: repoUrlOrPath,
        ...(ref ? { ref } : {}),
        ...(subPathHint ? { subPathHint } : {}),
      });
    }
    return specs;
  }

  throw new StudioError(
    "VALIDATION_FAILED",
    "无法识别该锁文件结构（支持标准 skills-lock.json 或 collections.lock.json）",
  );
}

interface MaterializedImportCandidate extends ImportPackageCandidate {
  readonly materializedDir: string;
}

async function materializeAndAuditImportSource(
  ctx: StudioEngineContext,
  stagingDir: string,
  input: ImportPackageRequestInput,
  existingAssets: readonly AssetManifestEntry[],
): Promise<{
  sourceKind: ShareImportSourceKind;
  resolvedSourcePath: string;
  items: MaterializedImportCandidate[];
  warnings: string[];
}> {
  const baseCwd = input.cwd ? path.resolve(input.cwd) : process.cwd();
  const resolvedSourcePath = path.resolve(baseCwd, input.sourcePath.trim());
  if (!fs.existsSync(resolvedSourcePath) || !fs.statSync(resolvedSourcePath).isFile()) {
    throw new StudioError("NOT_FOUND", `未找到待导入的文件: "${resolvedSourcePath}"`);
  }

  const wantedNames =
    input.skillNames && input.skillNames.length > 0
      ? new Set(input.skillNames.map((n) => SkillNameSchema.parse(n.trim())))
      : null;

  const lowerName = path.basename(resolvedSourcePath).toLowerCase();
  const sourceKind: ShareImportSourceKind = lowerName.endsWith(".zip")
    ? "zip"
    : lowerName.endsWith(".json")
      ? "skills-lock"
      : (() => {
          throw new StudioError(
            "INVALID_ARGUMENT",
            "仅支持导入 .zip 技能压缩包或 skills-lock.json 清单文件",
          );
        })();

  const items: MaterializedImportCandidate[] = [];
  const warnings: string[] = [];

  if (sourceKind === "zip") {
    const unzipRoot = path.join(stagingDir, "unzipped");
    extractZipArchiveSafeSync(resolvedSourcePath, unzipRoot);
    const discovered = discoverSkillsInMaterializedDir(unzipRoot);
    if (discovered.length === 0) {
      throw new StudioError(
        "VALIDATION_FAILED",
        "该 .zip 压缩包中没有找到包含 SKILL.md 的标准技能目录",
      );
    }

    const filtered = wantedNames
      ? discovered.filter((d) => wantedNames.has(d.skillName))
      : discovered;
    if (filtered.length === 0) {
      throw new StudioError("NOT_FOUND", "压缩包中未找到指定名称的技能");
    }

    for (const disc of filtered) {
      const matDir =
        disc.skillSubPath === "." ? unzipRoot : resolveSafeChildPath(unzipRoot, disc.skillSubPath);
      const audit = auditSkillDirectory(matDir, {
        expectedSkillName: disc.skillName,
        isExternal: true,
      });
      const sameNameExistingAssetIds = existingAssets
        .filter((a) => a.skillName === disc.skillName)
        .map((a) => a.assetId);
      if (sameNameExistingAssetIds.length > 0) {
        warnings.push(
          `技能库中已有同名技能 "${disc.skillName}"，导入后将作为独立只读版本并存（不会覆盖旧版，也不会自动开启）`,
        );
      }
      items.push({
        skillName: disc.skillName,
        subPath: disc.skillSubPath,
        sourceType: "local",
        originLocator: `zip:${path.basename(resolvedSourcePath)}`,
        commitSha: null,
        treeSha256: disc.treeSha256,
        sameNameExistingAssetIds,
        audit,
        materializedDir: matDir,
      });
    }
  } else {
    const allSpecs = parseSkillsLockSpecs(resolvedSourcePath);
    const specs = wantedNames
      ? allSpecs.filter((s) => wantedNames.has(s.requestedSkillName))
      : allSpecs;
    if (specs.length === 0) {
      throw new StudioError("VALIDATION_FAILED", "该锁清单中没有可导入的技能记录");
    }

    let idx = 0;
    for (const spec of specs) {
      idx++;
      const parsedLocator = parseSourceLocator(spec.locator, {
        cwd: path.dirname(resolvedSourcePath),
      });
      const effectiveLocator = {
        ...parsedLocator,
        ...(spec.ref ? { defaultRef: spec.ref } : {}),
      };

      await withMaterializedSource(ctx, effectiveLocator, (snapshot) => {
        const discovered = discoverSkillsInMaterializedDir(
          snapshot.repoRootDir,
          snapshot.rootSubPath,
        );
        const match =
          (spec.subPathHint
            ? discovered.find((d) => d.skillSubPath === spec.subPathHint)
            : undefined) ?? discovered.find((d) => d.skillName === spec.requestedSkillName);

        if (!match) {
          throw new StudioError(
            "NOT_FOUND",
            `在来源 "${effectiveLocator.locator}" 中未找到锁清单指定的技能 "${spec.requestedSkillName}"`,
          );
        }

        const srcSkillDir =
          match.skillSubPath === "."
            ? snapshot.repoRootDir
            : resolveSafeChildPath(snapshot.repoRootDir, match.skillSubPath);
        const stagedCopyDir = path.join(stagingDir, `lock-item-${idx}`, match.skillName);
        copyDirectorySafeSync(srcSkillDir, stagedCopyDir, {
          excludeNames: EXPORT_EXCLUDED_NAMES,
        });

        const treeSha256 = computeDirectoryTreeSha256(stagedCopyDir);
        const audit = auditSkillDirectory(stagedCopyDir, {
          expectedSkillName: match.skillName,
          isExternal: true,
        });
        const sameNameExistingAssetIds = existingAssets
          .filter((a) => a.skillName === match.skillName)
          .map((a) => a.assetId);
        if (sameNameExistingAssetIds.length > 0) {
          warnings.push(
            `技能库中已有同名技能 "${match.skillName}"，导入后将作为独立只读版本并存（不会覆盖旧版，也不会自动开启）`,
          );
        }

        items.push({
          skillName: match.skillName,
          subPath: match.skillSubPath,
          sourceType: effectiveLocator.type,
          originLocator: stripUrlCredentials(effectiveLocator.locator),
          commitSha: snapshot.commitSha,
          treeSha256,
          sameNameExistingAssetIds,
          audit,
          materializedDir: stagedCopyDir,
        });
      });
    }
  }

  for (const item of items) {
    if (item.audit.highestLevel === "fatal") {
      const msg = item.audit.issues
        .filter((i) => i.tier === "fatal")
        .map((i) => `${i.title} (${i.file})`)
        .join("；");
      warnings.push(`技能 "${item.skillName}" 文件不完整或包含越界链接，无法导入：${msg}`);
    } else if (item.audit.highestLevel === "security") {
      const msg = item.audit.issues
        .filter((i) => i.tier === "security")
        .map((i) => `${i.title} (${i.file}${i.line ? `:${i.line}` : ""})`)
        .join("；");
      warnings.push(`技能 "${item.skillName}" 检出安全风险：${msg}`);
    }
  }

  return {
    sourceKind,
    resolvedSourcePath,
    items,
    warnings,
  };
}

function buildPlanFromMaterializedImport(
  libraryId: LibraryId,
  sourceKind: ShareImportSourceKind,
  sourcePath: string,
  items: readonly MaterializedImportCandidate[],
  warnings: readonly string[],
  acknowledgeSecurityRisks: boolean,
): ImportPackagePlan {
  const candidates: ImportPackageCandidate[] = items.map(
    ({ materializedDir: _unused, ...rest }) => rest,
  );
  const hasFatal = candidates.some((c) => c.audit.highestLevel === "fatal");
  const hasSecurity = candidates.some((c) => c.audit.highestLevel === "security");
  const requiresSecurityAcknowledgement = !hasFatal && hasSecurity;
  const canExecute = !hasFatal && (!hasSecurity || acknowledgeSecurityRisks);

  const planDigest = computePlanDigest({
    libraryId,
    sourceKind,
    sourcePath,
    candidates: candidates.map((c) => ({
      skillName: c.skillName,
      subPath: c.subPath,
      originLocator: c.originLocator,
      treeSha256: c.treeSha256,
      highestLevel: c.audit.highestLevel,
    })),
  });

  return {
    libraryId,
    sourceKind,
    sourcePath,
    candidates,
    canExecute,
    requiresSecurityAcknowledgement,
    warnings: [...warnings],
    planDigest,
  };
}

/**
 * Preview importing a `.zip` skill archive or `skills-lock.json` manifest into the active library (`FR-017`).
 */
export async function planImportPackageOrLock(
  ctx: StudioEngineContext,
  input: ImportPackageRequestInput,
): Promise<ImportPackagePlan> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }
  const existingAssets = readLibraryAssetsFile(library.rootPath).assets;
  const staging = ctx.managedStore.createStagingWorkspace("share-import-plan");
  try {
    const mat = await materializeAndAuditImportSource(ctx, staging.dir, input, existingAssets);
    return buildPlanFromMaterializedImport(
      library.libraryId,
      mat.sourceKind,
      mat.resolvedSourcePath,
      mat.items,
      mat.warnings,
      input.acknowledgeSecurityRisks ?? false,
    );
  } finally {
    staging.cleanup();
  }
}

/**
 * Import skills from a `.zip` archive or `skills-lock.json` manifest strictly into the active library ONLY
 * (0 automatic host or project symlink writes) after passing 3-tier safety checks (`FR-017`, `AC-7`).
 */
export async function executeImportPackageOrLock(
  ctx: StudioEngineContext,
  input: ImportPackageRequestInput & { readonly planDigest?: string; readonly nowIso?: string },
): Promise<ExecuteImportPackageResult> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }
  const acknowledgeSecurityRisks = input.acknowledgeSecurityRisks ?? false;
  const preAssets = readLibraryAssetsFile(library.rootPath).assets;
  const staging = ctx.managedStore.createStagingWorkspace("share-import-exec");

  try {
    const mat = await materializeAndAuditImportSource(ctx, staging.dir, input, preAssets);
    const plan = buildPlanFromMaterializedImport(
      library.libraryId,
      mat.sourceKind,
      mat.resolvedSourcePath,
      mat.items,
      mat.warnings,
      acknowledgeSecurityRisks,
    );

    const fatalItem = mat.items.find((i) => i.audit.highestLevel === "fatal");
    if (fatalItem) {
      const reason = fatalItem.audit.issues
        .filter((i) => i.tier === "fatal")
        .map((i) => `${i.title}：${i.message}`)
        .join("；");
      throw new StudioError("VALIDATION_FAILED", `无法导入 "${fatalItem.skillName}"：${reason}`, {
        details: { plan },
      });
    }

    const riskyItem = mat.items.find((i) => i.audit.highestLevel === "security");
    if (riskyItem && !acknowledgeSecurityRisks) {
      const reason = riskyItem.audit.issues
        .filter((i) => i.tier === "security")
        .map((i) => `${i.title} (${i.file}${i.line ? `:${i.line}` : ""})`)
        .join("；");
      throw new StudioError(
        "VALIDATION_FAILED",
        `已暂停导入 "${riskyItem.skillName}"：检出安全风险 [${reason}]。如你已知悉风险并仅只读收入技能库，请先勾选风险确认。`,
        { details: { plan, requiresSecurityAcknowledgement: true } },
      );
    }

    if (input.planDigest !== undefined && input.planDigest !== plan.planDigest) {
      throw new StudioError(
        "PLAN_DIGEST_MISMATCH",
        "导入预览已过期（待导入文件或技能库状态发生了变化），请重新预览并确认",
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
        imported: false,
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

      for (const item of mat.items) {
        const assetId = createAssetId();
        const lockEntryId = createLockEntryId();

        const committed = ctx.managedStore.stageAndCommitExternalRevision(
          assetId,
          item.skillName,
          item.materializedDir,
          { commitSha: item.commitSha },
        );

        const assetEntry = AssetManifestEntrySchema.parse({
          assetId,
          skillName: item.skillName,
          kind: "external",
          authoringMode: "readonly",
          sourceRef: lockEntryId,
          upstreamOrigin: {
            repoUrl: item.originLocator,
            subPath: item.subPath,
            ...(item.commitSha ? { baseRevisionSha: item.commitSha } : {}),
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
          sourceType: item.sourceType,
          repoUrlOrPath: item.originLocator,
          skillSubPath: item.subPath,
          skillName: item.skillName,
          lockedCommitSha: item.commitSha,
          lockedTreeSha256: committed.treeSha256,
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
      }

      ctx.sqliteStore.appendOperationLog({
        libraryId: library.libraryId,
        operation: "share:import",
        targetId: mat.resolvedSourcePath,
        status: "ok",
        summary: `从 "${path.basename(mat.resolvedSourcePath)}" 导入 ${createdAssets.length} 项技能至技能库（未自动开启任何工具）`,
        nowIso,
      });

      return {
        imported: true,
        plan,
        assets: createdAssets,
        locks: createdLocks,
      };
    });
  } finally {
    staging.cleanup();
  }
}
