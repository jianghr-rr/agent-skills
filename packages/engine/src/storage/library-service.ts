import fs from "node:fs";
import path from "node:path";
import {
  createLibraryId,
  type LibraryId,
  LibraryIdSchema,
  type LibraryManifest,
  LibraryManifestSchema,
  type RegisteredLibrary,
  SKILL_STUDIO_SCHEMA_VERSION,
  StudioError,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { normalizeRealPath } from "../lib/fs-atomic.js";
import {
  COLLECTIONS_LOCK_FILENAME,
  hasLibraryManifest,
  isGitRepositoryDir,
  LIBRARY_ASSETS_FILENAME,
  LIBRARY_MANIFEST_FILENAME,
  readLibraryManifest,
  SOURCES_FILENAME,
  writeCollectionsLockFile,
  writeLibraryAssetsFile,
  writeLibraryManifest,
  writeSourcesFile,
} from "./library-manifest-store.js";

export interface InitLibraryInput {
  readonly dir: string;
  readonly name?: string;
  readonly activate?: boolean;
  readonly nowIso?: string;
}

export interface InitLibraryResult {
  readonly library: RegisteredLibrary;
  readonly manifest: LibraryManifest;
  readonly createdFiles: string[];
}

export interface OpenLibraryInput {
  readonly dir: string;
  readonly activate?: boolean;
  readonly nowIso?: string;
}

/**
 * Initialize a brand-new local personal skill library (supports plain non-Git directories and Git repos).
 */
export function initLibrary(ctx: StudioEngineContext, input: InitLibraryInput): InitLibraryResult {
  if (!input.dir || input.dir.trim().length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "初始化资产库必须提供目标目录路径");
  }

  const normalizedDir = normalizeRealPath(input.dir);
  if (hasLibraryManifest(normalizedDir)) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `目标目录已存在 ${LIBRARY_MANIFEST_FILENAME}，请使用 \`library open\` 关联既有资产库: "${normalizedDir}"`,
    );
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const defaultName = path.basename(normalizedDir).trim() || "Personal Skill Library";
  const displayName = (input.name?.trim() || defaultName).slice(0, 100);
  const libraryId = createLibraryId();

  const manifest = LibraryManifestSchema.parse({
    schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
    libraryId,
    name: displayName,
    createdAt: nowIso,
  });

  const existingActive = ctx.getExistingSqliteStoreOrNull()?.getActiveLibrary() ?? null;
  const shouldActivate = input.activate !== undefined ? input.activate : existingActive === null;
  const isGitRepo = isGitRepositoryDir(normalizedDir);

  const createdFiles = [
    path.join(normalizedDir, LIBRARY_MANIFEST_FILENAME),
    path.join(normalizedDir, SOURCES_FILENAME),
    path.join(normalizedDir, LIBRARY_ASSETS_FILENAME),
    path.join(normalizedDir, COLLECTIONS_LOCK_FILENAME),
  ];

  if (ctx.dryRun) {
    return {
      library: {
        libraryId,
        rootPath: normalizedDir,
        displayName,
        isActive: shouldActivate,
        isGitRepo,
        lastOpenedAt: nowIso,
      },
      manifest,
      createdFiles,
    };
  }

  return ctx.withWriteLockSync(() => {
    fs.mkdirSync(path.join(normalizedDir, "skills"), { recursive: true });
    writeLibraryManifest(normalizedDir, manifest);
    writeSourcesFile(normalizedDir, {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      sources: [],
    });
    writeLibraryAssetsFile(normalizedDir, {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      defaultUpdatePolicy: "standard",
      assets: [],
    });
    writeCollectionsLockFile(normalizedDir, {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      entries: [],
    });

    const realNormalizedRoot = normalizeRealPath(normalizedDir);
    const registered = ctx.sqliteStore.registerLibrary({
      libraryId,
      rootPath: realNormalizedRoot,
      displayName,
      activate: shouldActivate,
      isGitRepo: isGitRepositoryDir(realNormalizedRoot),
      nowIso,
    });
    ctx.sqliteStore.appendOperationLog({
      libraryId,
      operation: "library:init",
      targetId: realNormalizedRoot,
      status: "ok",
      summary: `初始化资产库 "${displayName}" (${realNormalizedRoot})`,
      nowIso,
    });

    return {
      library: registered,
      manifest,
      createdFiles: [
        path.join(realNormalizedRoot, LIBRARY_MANIFEST_FILENAME),
        path.join(realNormalizedRoot, SOURCES_FILENAME),
        path.join(realNormalizedRoot, LIBRARY_ASSETS_FILENAME),
        path.join(realNormalizedRoot, COLLECTIONS_LOCK_FILENAME),
      ],
    };
  });
}

/**
 * Associate and register an existing local skill library directory on disk.
 */
export function openLibrary(ctx: StudioEngineContext, input: OpenLibraryInput): RegisteredLibrary {
  if (!input.dir || input.dir.trim().length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "关联资产库必须提供目标目录路径");
  }

  const normalizedDir = normalizeRealPath(input.dir);
  if (!fs.existsSync(normalizedDir) || !fs.statSync(normalizedDir).isDirectory()) {
    throw new StudioError("NOT_FOUND", `资产库目录不存在: "${normalizedDir}"`);
  }
  if (!hasLibraryManifest(normalizedDir)) {
    throw new StudioError(
      "NOT_FOUND",
      `目录缺少 ${LIBRARY_MANIFEST_FILENAME}，不是有效的 Skill Studio 资产库: "${normalizedDir}"`,
    );
  }

  const manifest = readLibraryManifest(normalizedDir);
  const nowIso = input.nowIso ?? new Date().toISOString();
  const shouldActivate = input.activate ?? true;
  const isGitRepo = isGitRepositoryDir(normalizedDir);

  if (ctx.dryRun) {
    return {
      libraryId: manifest.libraryId,
      rootPath: normalizedDir,
      displayName: manifest.name,
      isActive: shouldActivate,
      isGitRepo,
      lastOpenedAt: nowIso,
    };
  }

  return ctx.withWriteLockSync(() => {
    const registered = ctx.sqliteStore.registerLibrary({
      libraryId: manifest.libraryId,
      rootPath: normalizedDir,
      displayName: manifest.name,
      activate: shouldActivate,
      isGitRepo,
      nowIso,
    });
    ctx.sqliteStore.appendOperationLog({
      libraryId: manifest.libraryId,
      operation: "library:open",
      targetId: normalizedDir,
      status: "ok",
      summary: `关联资产库 "${manifest.name}" (${normalizedDir})`,
      nowIso,
    });
    return registered;
  });
}

/**
 * List all registered local skill libraries, refreshing Git repository detection dynamically.
 */
export function listLibraries(ctx: StudioEngineContext): RegisteredLibrary[] {
  const store = ctx.getExistingSqliteStoreOrNull();
  if (!store) {
    return [];
  }
  return store.listLibraries().map((lib) => ({
    ...lib,
    isGitRepo: fs.existsSync(lib.rootPath) ? isGitRepositoryDir(lib.rootPath) : lib.isGitRepo,
  }));
}

/**
 * Switch the single active library by `lib_<ulid>` or registered directory path.
 */
export function switchActiveLibrary(
  ctx: StudioEngineContext,
  libraryIdOrDir: string,
  nowIso = new Date().toISOString(),
): RegisteredLibrary {
  const trimmed = libraryIdOrDir.trim();
  if (!trimmed) {
    throw new StudioError("INVALID_ARGUMENT", "切换资产库必须指定 libraryId 或目录路径");
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  if (!store) {
    throw new StudioError("NOT_FOUND", `尚未登记任何本地资产库，无法切换到 "${trimmed}"`);
  }

  let target: RegisteredLibrary | null = null;
  const parsedId = LibraryIdSchema.safeParse(trimmed);
  if (parsedId.success) {
    target = store.getLibraryById(parsedId.data as LibraryId);
  }
  if (!target) {
    const normalizedDir = normalizeRealPath(trimmed);
    target = store.getLibraryByRootPath(normalizedDir);
  }
  if (!target) {
    throw new StudioError("NOT_FOUND", `未找到已登记的资产库: "${trimmed}"`);
  }

  const freshIsGit = fs.existsSync(target.rootPath)
    ? isGitRepositoryDir(target.rootPath)
    : target.isGitRepo;

  if (ctx.dryRun) {
    return {
      ...target,
      isActive: true,
      isGitRepo: freshIsGit,
      lastOpenedAt: nowIso,
    };
  }

  const targetId = target.libraryId;
  return ctx.withWriteLockSync(() => {
    ctx.sqliteStore.updateLibraryGitFlag(targetId, freshIsGit);
    const switched = ctx.sqliteStore.switchActiveLibrary(targetId, nowIso);
    ctx.sqliteStore.appendOperationLog({
      libraryId: targetId,
      operation: "library:switch",
      targetId: switched.rootPath,
      status: "ok",
      summary: `切换当前活动资产库至 "${switched.displayName}"`,
      nowIso,
    });
    return switched;
  });
}

export interface RenameLibraryInput {
  readonly libraryId: LibraryId;
  readonly name: string;
  readonly nowIso?: string;
}

/**
 * Rename a registered local skill library, updating both its L1 manifest (`skill-studio.library.json`)
 * and the L3 SQLite registry (`registered_libraries.display_name`).
 */
export function renameLibrary(
  ctx: StudioEngineContext,
  input: RenameLibraryInput,
): RegisteredLibrary {
  const displayName = input.name.trim();
  if (!displayName || displayName.length > 100) {
    throw new StudioError("INVALID_ARGUMENT", "技能库名称不能为空且不能超过 100 个字符");
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  if (!store) {
    throw new StudioError("NOT_FOUND", `尚未登记任何本地资产库，无法重命名 "${input.libraryId}"`);
  }

  const target = store.getLibraryById(input.libraryId);
  if (!target) {
    throw new StudioError("NOT_FOUND", `未找到已登记的资产库: "${input.libraryId}"`);
  }

  if (!fs.existsSync(target.rootPath) || !hasLibraryManifest(target.rootPath)) {
    throw new StudioError(
      "NOT_FOUND",
      `资产库目录或清单文件不存在，无法更新名称: "${target.rootPath}"`,
    );
  }

  const manifest = readLibraryManifest(target.rootPath);
  const nowIso = input.nowIso ?? new Date().toISOString();

  if (ctx.dryRun) {
    return {
      ...target,
      displayName,
    };
  }

  return ctx.withWriteLockSync(() => {
    writeLibraryManifest(target.rootPath, {
      ...manifest,
      name: displayName,
    });
    const updated = ctx.sqliteStore.renameLibrary(target.libraryId, displayName);
    ctx.sqliteStore.appendOperationLog({
      libraryId: target.libraryId,
      operation: "library:rename",
      targetId: target.rootPath,
      status: "ok",
      summary: `重命名资产库 "${target.displayName}" -> "${displayName}"`,
      nowIso,
    });
    return updated;
  });
}
