import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  type CollectionsLockFile,
  CollectionsLockFileSchema,
  type LibraryAssetsFile,
  LibraryAssetsFileSchema,
  type LibraryManifest,
  LibraryManifestSchema,
  type PresetsFile,
  PresetsFileSchema,
  SKILL_STUDIO_SCHEMA_VERSION,
  SkillNameSchema,
  type SourcesFile,
  SourcesFileSchema,
  StudioError,
} from "@skill-studio/shared";
import { resolveSafeChildPath, writeJsonAtomicSync } from "../lib/fs-atomic.js";

export const LIBRARY_MANIFEST_FILENAME = "skill-studio.library.json";
export const SOURCES_FILENAME = "sources.json";
export const LIBRARY_ASSETS_FILENAME = "library-assets.json";
export const COLLECTIONS_LOCK_FILENAME = "collections.lock.json";
export const PRESETS_FILENAME = "presets.json";

const LIBRARY_MANIFEST_KEY_ORDER = ["schemaVersion", "libraryId", "name", "createdAt"] as const;
const SOURCES_KEY_ORDER = ["schemaVersion", "sources"] as const;
const LIBRARY_ASSETS_KEY_ORDER = ["schemaVersion", "defaultUpdatePolicy", "assets"] as const;
const COLLECTIONS_LOCK_KEY_ORDER = ["schemaVersion", "entries"] as const;
const PRESETS_KEY_ORDER = ["schemaVersion", "presets"] as const;

function readJsonFileOrThrow(filePath: string, label: string): unknown {
  if (!fs.existsSync(filePath)) {
    throw new StudioError("NOT_FOUND", `未找到 ${label} 文件: "${filePath}"`);
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch (error) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `${label} JSON 解析失败 ("${filePath}"): ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

export function hasLibraryManifest(libraryRoot: string): boolean {
  return fs.existsSync(path.join(path.resolve(libraryRoot), LIBRARY_MANIFEST_FILENAME));
}

export function isGitRepositoryDir(dirPath: string): boolean {
  return fs.existsSync(path.join(path.resolve(dirPath), ".git"));
}

export function readLibraryManifest(libraryRoot: string): LibraryManifest {
  const filePath = path.join(path.resolve(libraryRoot), LIBRARY_MANIFEST_FILENAME);
  return LibraryManifestSchema.parse(readJsonFileOrThrow(filePath, LIBRARY_MANIFEST_FILENAME));
}

export function writeLibraryManifest(libraryRoot: string, manifest: LibraryManifest): void {
  const validated = LibraryManifestSchema.parse(manifest);
  const filePath = path.join(path.resolve(libraryRoot), LIBRARY_MANIFEST_FILENAME);
  writeJsonAtomicSync(filePath, validated, LIBRARY_MANIFEST_KEY_ORDER);
}

export function readSourcesFile(libraryRoot: string): SourcesFile {
  const filePath = path.join(path.resolve(libraryRoot), SOURCES_FILENAME);
  if (!fs.existsSync(filePath)) {
    return { schemaVersion: SKILL_STUDIO_SCHEMA_VERSION, sources: [] };
  }
  return SourcesFileSchema.parse(readJsonFileOrThrow(filePath, SOURCES_FILENAME));
}

export function writeSourcesFile(libraryRoot: string, file: SourcesFile): void {
  const validated = SourcesFileSchema.parse(file);
  const sortedSources = [...validated.sources].sort((a, b) =>
    a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0,
  );
  const filePath = path.join(path.resolve(libraryRoot), SOURCES_FILENAME);
  writeJsonAtomicSync(
    filePath,
    { schemaVersion: validated.schemaVersion, sources: sortedSources },
    SOURCES_KEY_ORDER,
  );
}

export function readLibraryAssetsFile(libraryRoot: string): LibraryAssetsFile {
  const filePath = path.join(path.resolve(libraryRoot), LIBRARY_ASSETS_FILENAME);
  if (!fs.existsSync(filePath)) {
    return {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      defaultUpdatePolicy: "standard",
      assets: [],
    };
  }
  return LibraryAssetsFileSchema.parse(readJsonFileOrThrow(filePath, LIBRARY_ASSETS_FILENAME));
}

export function writeLibraryAssetsFile(libraryRoot: string, file: LibraryAssetsFile): void {
  const validated = LibraryAssetsFileSchema.parse(file);
  const sortedAssets = [...validated.assets].sort((a, b) =>
    a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0,
  );
  const filePath = path.join(path.resolve(libraryRoot), LIBRARY_ASSETS_FILENAME);
  writeJsonAtomicSync(
    filePath,
    {
      schemaVersion: validated.schemaVersion,
      defaultUpdatePolicy: validated.defaultUpdatePolicy,
      assets: sortedAssets,
    },
    LIBRARY_ASSETS_KEY_ORDER,
  );
}

export function readCollectionsLockFile(libraryRoot: string): CollectionsLockFile {
  const filePath = path.join(path.resolve(libraryRoot), COLLECTIONS_LOCK_FILENAME);
  if (!fs.existsSync(filePath)) {
    return { schemaVersion: SKILL_STUDIO_SCHEMA_VERSION, entries: [] };
  }
  return CollectionsLockFileSchema.parse(readJsonFileOrThrow(filePath, COLLECTIONS_LOCK_FILENAME));
}

export function writeCollectionsLockFile(libraryRoot: string, file: CollectionsLockFile): void {
  const validated = CollectionsLockFileSchema.parse(file);
  const sortedEntries = [...validated.entries].sort((a, b) =>
    a.lockEntryId < b.lockEntryId ? -1 : a.lockEntryId > b.lockEntryId ? 1 : 0,
  );
  const filePath = path.join(path.resolve(libraryRoot), COLLECTIONS_LOCK_FILENAME);
  writeJsonAtomicSync(
    filePath,
    { schemaVersion: validated.schemaVersion, entries: sortedEntries },
    COLLECTIONS_LOCK_KEY_ORDER,
  );
}

export function readPresetsFile(libraryRoot: string): PresetsFile {
  const filePath = path.join(path.resolve(libraryRoot), PRESETS_FILENAME);
  if (!fs.existsSync(filePath)) {
    return { schemaVersion: SKILL_STUDIO_SCHEMA_VERSION, presets: [] };
  }
  return PresetsFileSchema.parse(readJsonFileOrThrow(filePath, PRESETS_FILENAME));
}

export function writePresetsFile(libraryRoot: string, file: PresetsFile): void {
  const validated = PresetsFileSchema.parse(file);
  const sortedPresets = [...validated.presets].sort((a, b) =>
    a.presetId < b.presetId ? -1 : a.presetId > b.presetId ? 1 : 0,
  );
  const filePath = path.join(path.resolve(libraryRoot), PRESETS_FILENAME);
  writeJsonAtomicSync(
    filePath,
    { schemaVersion: validated.schemaVersion, presets: sortedPresets },
    PRESETS_KEY_ORDER,
  );
}

/**
 * Determine L1 source path for native/adapted/composite assets (ADR-0009 / research R-03):
 * - First source asset using `<skillName>`: `skills/<skillName>`
 * - Second and subsequent same-name variants: `variants/<assetId>/<skillName>`
 */
export function allocateSourceAssetRelativePath(
  existingAssets: readonly AssetManifestEntry[],
  assetId: AssetId,
  rawSkillName: string,
): string {
  const skillName = SkillNameSchema.parse(rawSkillName);
  const canonicalPrimary = `skills/${skillName}`;
  const isPrimaryOccupied = existingAssets.some(
    (entry) => entry.assetId !== assetId && entry.sourceRef === canonicalPrimary,
  );
  return isPrimaryOccupied ? `variants/${assetId}/${skillName}` : canonicalPrimary;
}

export function resolveLibrarySourceAssetDir(
  libraryRoot: string,
  entry: Pick<AssetManifestEntry, "kind" | "sourceRef">,
): string {
  if (entry.kind === "external") {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `第三方受管资产 (external) 内容位于 L2 受管存储而非 L1 源码目录: "${entry.sourceRef}"`,
    );
  }
  return resolveSafeChildPath(path.resolve(libraryRoot), entry.sourceRef);
}
