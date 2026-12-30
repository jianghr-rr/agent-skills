import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetKind,
  type AssetManifestEntry,
  AssetManifestEntrySchema,
  type AuthoringMode,
  createAssetId,
  ReviewRecordSchema,
  SkillNameSchema,
  type SnapshotId,
  StudioError,
  type UpstreamOrigin,
} from "@skill-studio/shared";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { StudioEngineContext } from "../context.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import {
  copyDirectorySafeSync,
  isSameOrInsidePath,
  normalizeRealPath,
  resolveSafeChildPath,
  writeFileAtomicSync,
} from "../lib/fs-atomic.js";
import { computeDirectoryTreeSha256, computeSha256Hex } from "../lib/tree-hash.js";
import { computeDirectoriesDiff, type FileDiffItem } from "../lifecycle/update-checker.js";
import {
  allocateSourceAssetRelativePath,
  readCollectionsLockFile,
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";

export interface AssetFileTreeNode {
  readonly relativePath: string;
  readonly name: string;
  readonly entryType: "file" | "directory";
  readonly sizeBytes: number;
}

export interface ReadAssetFileTreeResult {
  readonly assetId: AssetId | null;
  readonly skillName: string;
  readonly kind: AssetKind | "unmanaged-external";
  readonly authoringMode: AuthoringMode;
  readonly writable: boolean;
  readonly rootDir: string;
  readonly activeStableSnapshotId: SnapshotId | null;
  readonly entries: AssetFileTreeNode[];
}

export interface ReadAssetTextFileResult {
  readonly assetId: AssetId | null;
  readonly relativePath: string;
  readonly content: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly writable: boolean;
  readonly isMarkdown: boolean;
}

export interface SaveAssetTextFileResult {
  readonly saved: boolean;
  readonly assetId: AssetId;
  readonly relativePath: string;
  readonly byteLength: number;
  readonly sha256: string;
}

export interface DiffAssetDevVsStableResult {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly activeStableSnapshotId: SnapshotId | null;
  readonly hasActiveSnapshot: boolean;
  readonly devTreeSha256: string;
  readonly stableTreeSha256: string | null;
  readonly hasChanges: boolean;
  readonly files: FileDiffItem[];
  readonly unifiedDiff: string;
}

export interface OpenExternalEditorResult {
  readonly launched: boolean;
  readonly command: string;
  readonly args: string[];
  readonly targetPath: string;
}

export interface ForkToAdaptedAssetResult {
  readonly forked: boolean;
  readonly sourceAssetId: AssetId;
  readonly asset: AssetManifestEntry;
  readonly sourceDir: string;
}

interface ResolvedEditorTarget {
  readonly assetId: AssetId | null;
  readonly entry: AssetManifestEntry | null;
  readonly skillName: string;
  readonly kind: AssetKind | "unmanaged-external";
  readonly authoringMode: AuthoringMode;
  readonly writable: boolean;
  readonly rootDir: string;
  readonly activeStableSnapshotId: SnapshotId | null;
}

function resolveEditorTarget(
  ctx: StudioEngineContext,
  input: { assetId?: AssetId; externalInstallPath?: string },
): ResolvedEditorTarget {
  if (input.assetId) {
    const library = ctx.resolveEffectiveLibrary({ requireActive: true });
    if (!library) {
      throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
    }
    const assetsFile = readLibraryAssetsFile(library.rootPath);
    const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
    if (!entry) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
    }

    if (entry.kind === "external") {
      const currentLink = ctx.managedStore.getExternalCurrentSkillLink(
        entry.assetId,
        entry.skillName,
      );
      if (!fs.existsSync(currentLink)) {
        throw new StudioError(
          "NOT_FOUND",
          `受管第三方原版目录不存在: "${entry.skillName}" (${entry.assetId})`,
        );
      }
      return {
        assetId: entry.assetId,
        entry,
        skillName: entry.skillName,
        kind: "external",
        authoringMode: "readonly",
        writable: false,
        rootDir: fs.realpathSync(currentLink),
        activeStableSnapshotId: null,
      };
    }

    const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
    if (!fs.existsSync(sourceDir)) {
      throw new StudioError("NOT_FOUND", `资产源码目录不存在: "${sourceDir}"`);
    }
    return {
      assetId: entry.assetId,
      entry,
      skillName: entry.skillName,
      kind: entry.kind,
      authoringMode: entry.authoringMode,
      writable: entry.authoringMode !== "readonly",
      rootDir: fs.realpathSync(sourceDir),
      activeStableSnapshotId: entry.activeStableSnapshotId,
    };
  }

  if (input.externalInstallPath) {
    const rawPath = path.resolve(input.externalInstallPath.trim());
    if (!fs.existsSync(rawPath)) {
      throw new StudioError("NOT_FOUND", `未接管外部安装目录不存在: "${rawPath}"`);
    }
    const normalizedCandidate = path.join(
      normalizeRealPath(path.dirname(rawPath)),
      path.basename(rawPath),
    );
    const scan = scanInstallations(ctx, { allTargets: true });
    const matched = scan.evaluations.find(
      (ev) =>
        ev.installPath === rawPath ||
        path.join(
          normalizeRealPath(path.dirname(ev.installPath)),
          path.basename(ev.installPath),
        ) === normalizedCandidate,
    );
    if (
      !matched ||
      (matched.ownership !== "external-directory" && matched.ownership !== "external-symlink")
    ) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `拒绝读取未受认可的外部路径（仅允许只读查看已知宿主或已登记项目技能目录中的未接管外部安装）: "${rawPath}"`,
      );
    }
    const realRoot = fs.realpathSync(rawPath);
    if (!fs.statSync(realRoot).isDirectory()) {
      throw new StudioError("INVALID_ARGUMENT", `外部安装目标不是目录: "${rawPath}"`);
    }
    return {
      assetId: null,
      entry: null,
      skillName: path.basename(rawPath),
      kind: "unmanaged-external",
      authoringMode: "readonly",
      writable: false,
      rootDir: realRoot,
      activeStableSnapshotId: null,
    };
  }

  throw new StudioError("INVALID_ARGUMENT", "文件读取必须提供 assetId 或 externalInstallPath");
}

/**
 * Read file tree of a managed asset or unmanaged external installation with strict authoringMode permission flags (`AC-22`, `FR-015`).
 */
export function readAssetFileTree(
  ctx: StudioEngineContext,
  input: { assetId?: AssetId; externalInstallPath?: string },
): ReadAssetFileTreeResult {
  const target = resolveEditorTarget(ctx, input);
  const excluded = new Set([".git", ".DS_Store"]);
  const entries: AssetFileTreeNode[] = [];

  function walk(currentDir: string, relPrefix: string): void {
    const children = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .filter((e) => !excluded.has(e.name))
      .sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) {
          return a.isDirectory() ? -1 : 1;
        }
        return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      });

    for (const child of children) {
      const fullPath = path.join(currentDir, child.name);
      const relPosix = relPrefix ? `${relPrefix}/${child.name}` : child.name;
      const stat = fs.lstatSync(fullPath);

      if (stat.isSymbolicLink()) {
        const rawLink = fs.readlinkSync(fullPath);
        const candidate = path.resolve(currentDir, rawLink);
        if (path.isAbsolute(rawLink) || !isSameOrInsidePath(candidate, target.rootDir)) {
          throw new StudioError(
            "VALIDATION_FAILED",
            `文件树安全阻断：符号链接越出资产目录边界 "${relPosix}" -> "${rawLink}"`,
          );
        }
        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          const resolvedStat = fs.statSync(fullPath);
          entries.push({
            relativePath: relPosix,
            name: child.name,
            entryType: "file",
            sizeBytes: resolvedStat.size,
          });
        }
        continue;
      }

      if (stat.isDirectory()) {
        entries.push({
          relativePath: relPosix,
          name: child.name,
          entryType: "directory",
          sizeBytes: 0,
        });
        walk(fullPath, relPosix);
        continue;
      }

      if (stat.isFile()) {
        entries.push({
          relativePath: relPosix,
          name: child.name,
          entryType: "file",
          sizeBytes: stat.size,
        });
      }
    }
  }

  walk(target.rootDir, "");

  return {
    assetId: target.assetId,
    skillName: target.skillName,
    kind: target.kind,
    authoringMode: target.authoringMode,
    writable: target.writable,
    rootDir: target.rootDir,
    activeStableSnapshotId: target.activeStableSnapshotId,
    entries,
  };
}

/**
 * Read a single UTF-8 text/Markdown file inside an asset directory safely (`AC-22`, `FR-015`).
 */
export function readAssetTextFile(
  ctx: StudioEngineContext,
  input: { assetId?: AssetId; externalInstallPath?: string; relativePath: string },
): ReadAssetTextFileResult {
  const target = resolveEditorTarget(ctx, input);
  const safePath = resolveSafeChildPath(target.rootDir, input.relativePath);
  if (!fs.existsSync(safePath)) {
    throw new StudioError("NOT_FOUND", `资产文件不存在: "${input.relativePath}"`);
  }
  const realFile = fs.realpathSync(safePath);
  if (!isSameOrInsidePath(realFile, target.rootDir)) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `文件读取安全阻断：目标路径越出资产目录边界 "${input.relativePath}"`,
    );
  }
  const stat = fs.statSync(realFile);
  if (!stat.isFile()) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `请求读取的目标不是普通文件: "${input.relativePath}"`,
    );
  }

  const buf = fs.readFileSync(realFile);
  const checkLen = Math.min(buf.byteLength, 4096);
  for (let i = 0; i < checkLen; i++) {
    if (buf[i] === 0) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        `内置文本编辑器暂不支持二进制文件: "${input.relativePath}"`,
      );
    }
  }

  const content = buf.toString("utf8");
  const normalizedRel = path.relative(target.rootDir, realFile).replace(/\\/g, "/");
  const lower = normalizedRel.toLowerCase();

  return {
    assetId: target.assetId,
    relativePath: normalizedRel,
    content,
    byteLength: buf.byteLength,
    sha256: computeSha256Hex(buf),
    writable: target.writable,
    isMarkdown: lower.endsWith(".md") || lower.endsWith(".mdx"),
  };
}

function assertNoSymlinkAncestorsInsideRoot(rootDir: string, candidatePath: string): void {
  const rel = path.relative(rootDir, candidatePath);
  const segments = rel.split(path.sep).filter((s) => s.length > 0);
  let current = rootDir;
  for (const seg of segments) {
    current = path.join(current, seg);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) {
      throw new StudioError(
        "VALIDATION_FAILED",
        `文件写入安全阻断：拒绝通过符号链接写入 "${path.relative(rootDir, current)}"`,
      );
    }
  }
}

/**
 * Save UTF-8 text/Markdown file to an editable L1 asset directory.
 * Strictly blocks writes to `kind === "external"` or `authoringMode === "readonly"` with `READONLY_ASSET` (exitCode 2).
 * Leaves L2 `snapshots/<assetId>/current` untouched for 0% stable drift (`AC-17`, `AC-22`, `FR-014`, `FR-015`).
 */
export function saveAssetTextFile(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; relativePath: string; content: string; nowIso?: string },
): SaveAssetTextFileResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  if (entry.kind === "external" || entry.authoringMode === "readonly") {
    throw new StudioError(
      "READONLY_ASSET",
      `资产 "${entry.skillName}" (${entry.assetId}) 为第三方只读原版，严禁直接修改源码；请先创建本地改编副本 (adapted)`,
    );
  }

  const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
  if (!fs.existsSync(sourceDir)) {
    throw new StudioError("NOT_FOUND", `资产开发源码目录不存在: "${sourceDir}"`);
  }
  const realSourceRoot = fs.realpathSync(sourceDir);
  const targetFilePath = resolveSafeChildPath(realSourceRoot, input.relativePath);
  assertNoSymlinkAncestorsInsideRoot(realSourceRoot, targetFilePath);

  const normalizedRel = path.relative(realSourceRoot, targetFilePath).replace(/\\/g, "/");
  const buf = Buffer.from(input.content, "utf8");
  const sha256 = computeSha256Hex(buf);

  if (ctx.dryRun) {
    return {
      saved: false,
      assetId: entry.assetId,
      relativePath: normalizedRel,
      byteLength: buf.byteLength,
      sha256,
    };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  return ctx.withWriteLockSync(() => {
    writeFileAtomicSync(targetFilePath, input.content);

    const freshAssets = readLibraryAssetsFile(library.rootPath);
    writeLibraryAssetsFile(library.rootPath, {
      ...freshAssets,
      assets: freshAssets.assets.map((a) =>
        a.assetId === entry.assetId ? { ...a, updatedAt: nowIso } : a,
      ),
    });

    return {
      saved: true,
      assetId: entry.assetId,
      relativePath: normalizedRel,
      byteLength: buf.byteLength,
      sha256,
    };
  });
}

/**
 * Compute file-level diff between L1 development source and the currently active L2 stable snapshot (`AC-17`, `AC-22`).
 */
export function diffAssetDevVsStable(
  ctx: StudioEngineContext,
  input: { assetId: AssetId },
): DiffAssetDevVsStableResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  if (entry.kind === "external") {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `第三方原版资产 "${entry.skillName}" 无开发态与稳定快照双态差异`,
    );
  }

  const devSourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
  const devTreeSha256 = computeDirectoryTreeSha256(devSourceDir);

  if (entry.activeStableSnapshotId) {
    const stableSkillDir = ctx.managedStore.getSnapshotVersionSkillDir(
      entry.assetId,
      entry.activeStableSnapshotId,
      entry.skillName,
    );
    if (fs.existsSync(stableSkillDir)) {
      const stableTreeSha256 = computeDirectoryTreeSha256(stableSkillDir);
      const diff = computeDirectoriesDiff(stableSkillDir, devSourceDir);
      return {
        assetId: entry.assetId,
        skillName: entry.skillName,
        activeStableSnapshotId: entry.activeStableSnapshotId,
        hasActiveSnapshot: true,
        devTreeSha256,
        stableTreeSha256,
        hasChanges: diff.files.length > 0,
        files: diff.files,
        unifiedDiff: diff.unifiedDiff,
      };
    }
  }

  // No published snapshot yet: compare empty staging directory against devSourceDir
  const emptyStaging = ctx.managedStore.createStagingWorkspace("diff-empty");
  try {
    const diff = computeDirectoriesDiff(emptyStaging.dir, devSourceDir);
    return {
      assetId: entry.assetId,
      skillName: entry.skillName,
      activeStableSnapshotId: null,
      hasActiveSnapshot: false,
      devTreeSha256,
      stableTreeSha256: null,
      hasChanges: diff.files.length > 0,
      files: diff.files,
      unifiedDiff: diff.unifiedDiff,
    };
  } finally {
    emptyStaging.cleanup();
  }
}

function parseConfiguredEditorTokens(rawSetting: string): { command: string; args: string[] } {
  const trimmed = rawSetting.trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "尚未配置外部编辑器命令，请在设置页配置外部编辑器路径（如 code 或 cursor）",
    );
  }

  // Unquoted path containing spaces (e.g. `/Applications/Visual Studio Code.app/.../code`)
  if (fs.existsSync(trimmed)) {
    return { command: trimmed, args: [] };
  }

  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i] ?? "";
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }

  if (quote !== null || escaping) {
    throw new StudioError("INVALID_ARGUMENT", `外部编辑器命令引号或转义未闭合: "${trimmed}"`);
  }
  if (current.length > 0) {
    tokens.push(current);
  }

  const command = tokens[0];
  if (!command) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "尚未配置外部编辑器命令，请在设置页配置外部编辑器路径（如 code 或 cursor）",
    );
  }
  return {
    command,
    args: tokens.slice(1),
  };
}

function launchEditorProcessDetachedSafe(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<void> {
  if (!command || command.includes("\0") || args.some((a) => a.includes("\0"))) {
    return Promise.reject(new StudioError("INVALID_ARGUMENT", "外部编辑器启动参数包含非法空字节"));
  }

  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });

    let stderrText = "";
    let settled = false;

    const onStderr = (chunk: Buffer | string): void => {
      if (stderrText.length < 4096) {
        stderrText += chunk.toString();
      }
    };
    child.stderr?.on("data", onStderr);

    const detachTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.stderr?.off("data", onStderr);
      child.stderr?.destroy();
      child.unref();
      resolve();
    }, 350);

    child.once("error", (error: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(detachTimer);
      if (error.code === "ENOENT") {
        reject(
          new StudioError("UPSTREAM_UNREACHABLE", `未找到外部编辑器可执行文件: ${command}`, {
            cause: error,
          }),
        );
        return;
      }
      reject(
        new StudioError("INTERNAL_ERROR", `启动外部编辑器失败 (${command}): ${error.message}`, {
          cause: error,
        }),
      );
    });

    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(detachTimer);
      if (code === 0 || code === null) {
        resolve();
        return;
      }
      reject(
        new StudioError(
          "INTERNAL_ERROR",
          `外部编辑器启动返回非零退出码 (${String(code)}): ${stderrText.trim() || command}`,
        ),
      );
    });
  });
}

/**
 * Launch user-specified external editor strictly via `execFileSafe` argument array (`shell: false`).
 * Blocks readonly third-party assets per `AC-22` & Constitution IV.
 */
export async function openInExternalEditor(
  ctx: StudioEngineContext,
  input: {
    assetId: AssetId;
    relativePath?: string;
    editorCommand?: string;
    editorArgs?: readonly string[];
  },
): Promise<OpenExternalEditorResult> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  if (entry.kind === "external" || entry.authoringMode === "readonly") {
    throw new StudioError(
      "READONLY_ASSET",
      `资产 "${entry.skillName}" 为只读原版，禁止直接调用外部编辑器修改；请先派生本地改编副本 (adapted)`,
    );
  }

  const sourceDir = fs.realpathSync(resolveLibrarySourceAssetDir(library.rootPath, entry));
  const targetPath = input.relativePath
    ? resolveSafeChildPath(sourceDir, input.relativePath)
    : sourceDir;

  let command: string;
  let baseArgs: string[];

  if (input.editorCommand && input.editorCommand.trim().length > 0) {
    command = input.editorCommand.trim();
    baseArgs = [...(input.editorArgs ?? [])];
  } else {
    const store = ctx.getExistingSqliteStoreOrNull();
    const configured =
      store?.getSetting<string>("externalEditorCommand", "") ||
      ctx.env.SKILL_STUDIO_EXTERNAL_EDITOR ||
      ctx.env.VISUAL ||
      ctx.env.EDITOR ||
      "";
    const parsed = parseConfiguredEditorTokens(configured);
    command = parsed.command;
    baseArgs = [...parsed.args, ...(input.editorArgs ?? [])];
  }

  let finalCommand = command;
  let finalArgs = [...baseArgs, targetPath];

  if (
    process.platform === "darwin" &&
    command.endsWith(".app") &&
    fs.existsSync(command) &&
    fs.statSync(command).isDirectory()
  ) {
    finalCommand = "/usr/bin/open";
    finalArgs = ["-a", command, ...baseArgs, targetPath];
  }

  if (ctx.dryRun) {
    return {
      launched: false,
      command: finalCommand,
      args: finalArgs,
      targetPath,
    };
  }

  await launchEditorProcessDetachedSafe(finalCommand, finalArgs, {
    cwd: sourceDir,
    env: { ...process.env, ...ctx.env, HOME: ctx.homeDir },
  });

  return {
    launched: true,
    command: finalCommand,
    args: finalArgs,
    targetPath,
  };
}

export function rewriteSkillFrontmatterNameIfNeeded(
  skillDir: string,
  targetSkillName: string,
): void {
  const skillMdPath = path.join(skillDir, "SKILL.md");
  if (!fs.existsSync(skillMdPath)) {
    return;
  }
  const raw = fs.readFileSync(skillMdPath, "utf8");
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n[\s\S]*)?$/.exec(raw);
  if (!fmMatch || fmMatch[1] === undefined) {
    const prepended = `---\nname: ${targetSkillName}\ndescription: "Adapted ${targetSkillName} skill."\n---\n\n${raw}`;
    writeFileAtomicSync(skillMdPath, prepended);
    return;
  }

  try {
    const parsed = parseYaml(fmMatch[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      if (record.name === targetSkillName) {
        return;
      }
      const nextFm = stringifyYaml({ ...record, name: targetSkillName }).trimEnd();
      const tail = fmMatch[2] ?? "\n";
      writeFileAtomicSync(skillMdPath, `---\n${nextFm}\n---${tail}`);
    }
  } catch {
    // Keep original file if YAML cannot be rewritten automatically
  }
}

/**
 * Derive an independent local `adapted` asset copy with a fresh `ast_<ulid>` and upstream provenance
 * from a readonly third-party `external` asset (or existing managed asset), leaving the original intact (`AC-22`, `FR-015`).
 */
export function forkToAdaptedAsset(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; skillName?: string; nowIso?: string },
): ForkToAdaptedAssetResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const preAssetsFile = readLibraryAssetsFile(library.rootPath);
  const sourceEntry = preAssetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!sourceEntry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到源资产: ${input.assetId}`);
  }

  const targetSkillName = SkillNameSchema.parse((input.skillName ?? sourceEntry.skillName).trim());

  let sourceMaterialDir: string;
  let upstreamOrigin: UpstreamOrigin | undefined = sourceEntry.upstreamOrigin;

  if (sourceEntry.kind === "external") {
    const extLink = ctx.managedStore.getExternalCurrentSkillLink(
      sourceEntry.assetId,
      sourceEntry.skillName,
    );
    if (!fs.existsSync(extLink)) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `源第三方资产本地受管内容不存在: "${sourceEntry.skillName}" (${sourceEntry.assetId})`,
      );
    }
    sourceMaterialDir = fs.realpathSync(extLink);

    const locksFile = readCollectionsLockFile(library.rootPath);
    const lock = locksFile.entries.find((l) => l.assetId === sourceEntry.assetId);
    if (lock) {
      upstreamOrigin = {
        ...(sourceEntry.upstreamOrigin?.sourceId
          ? { sourceId: sourceEntry.upstreamOrigin.sourceId }
          : {}),
        repoUrl: lock.repoUrlOrPath,
        subPath: lock.skillSubPath,
        baseRevisionSha: lock.lockedCommitSha ?? lock.lockedTreeSha256,
      };
    }
  } else {
    const l1Source = resolveLibrarySourceAssetDir(library.rootPath, sourceEntry);
    if (!fs.existsSync(l1Source)) {
      throw new StudioError("NOT_FOUND", `源资产源码目录不存在: "${l1Source}"`);
    }
    sourceMaterialDir = fs.realpathSync(l1Source);
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const newAssetId = createAssetId();
  const previewSourceRef = allocateSourceAssetRelativePath(
    preAssetsFile.assets,
    newAssetId,
    targetSkillName,
  );

  const previewAsset = AssetManifestEntrySchema.parse({
    assetId: newAssetId,
    skillName: targetSkillName,
    kind: "adapted",
    authoringMode: "handwritten",
    sourceRef: previewSourceRef,
    ...(upstreamOrigin ? { upstreamOrigin } : {}),
    activeStableSnapshotId: null,
    updatePolicy: "inherit",
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  if (ctx.dryRun) {
    return {
      forked: false,
      sourceAssetId: sourceEntry.assetId,
      asset: previewAsset,
      sourceDir: resolveLibrarySourceAssetDir(library.rootPath, previewAsset),
    };
  }

  return ctx.withWriteLockSync(() => {
    const latestAssets = readLibraryAssetsFile(library.rootPath);
    const finalSourceRef = allocateSourceAssetRelativePath(
      latestAssets.assets,
      newAssetId,
      targetSkillName,
    );
    const finalAsset = AssetManifestEntrySchema.parse({
      ...previewAsset,
      sourceRef: finalSourceRef,
    });
    const finalSourceDir = resolveLibrarySourceAssetDir(library.rootPath, finalAsset);

    copyDirectorySafeSync(sourceMaterialDir, finalSourceDir);
    if (targetSkillName !== sourceEntry.skillName) {
      rewriteSkillFrontmatterNameIfNeeded(finalSourceDir, targetSkillName);
    }

    writeLibraryAssetsFile(library.rootPath, {
      ...latestAssets,
      assets: [...latestAssets.assets, finalAsset],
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
      operation: "asset:forkAdapted",
      targetId: finalAsset.assetId,
      status: "ok",
      summary: `基于 "${sourceEntry.skillName}" (${sourceEntry.assetId}) 派生本地改编副本 "${targetSkillName}" (${finalAsset.assetId})`,
      details: {
        sourceAssetId: sourceEntry.assetId,
        adaptedAssetId: finalAsset.assetId,
        sourceRef: finalSourceRef,
      },
      nowIso,
    });

    return {
      forked: true,
      sourceAssetId: sourceEntry.assetId,
      asset: finalAsset,
      sourceDir: finalSourceDir,
    };
  });
}
