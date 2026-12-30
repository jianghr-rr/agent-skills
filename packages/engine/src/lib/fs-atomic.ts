import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { StudioError } from "@skill-studio/shared";

/**
 * Normalize a path by resolving the deepest existing ancestor via realpathSync.
 * Prevents false mismatches on macOS (/var -> /private/var) while supporting non-existent leaves.
 */
export function normalizeRealPath(inputPath: string): string {
  const resolved = path.resolve(inputPath);
  const trailingSegments: string[] = [];
  let current = resolved;

  while (true) {
    if (fs.existsSync(current)) {
      const realBase = fs.realpathSync(current);
      return trailingSegments.length === 0
        ? realBase
        : path.join(realBase, ...trailingSegments.reverse());
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return resolved;
    }
    trailingSegments.push(path.basename(current));
    current = parent;
  }
}

export function isPathInside(candidatePath: string, rootDir: string): boolean {
  const normalizedCandidate = normalizeRealPath(candidatePath);
  const normalizedRoot = normalizeRealPath(rootDir);
  const relative = path.relative(normalizedRoot, normalizedCandidate);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

export function isSameOrInsidePath(candidatePath: string, rootDir: string): boolean {
  const normalizedCandidate = normalizeRealPath(candidatePath);
  const normalizedRoot = normalizeRealPath(rootDir);
  if (normalizedCandidate === normalizedRoot) {
    return true;
  }
  const relative = path.relative(normalizedRoot, normalizedCandidate);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/**
 * Validate a relative path inside a root directory, rejecting empty strings, absolute paths,
 * null bytes, and any `..` traversal segments.
 */
export function assertSafeRelativePath(relPath: string): string {
  if (!relPath || relPath.includes("\0")) {
    throw new StudioError("VALIDATION_FAILED", `非法相对路径: "${relPath}"`);
  }
  const normalizedPosix = relPath.replace(/\\/g, "/");
  if (path.posix.isAbsolute(normalizedPosix) || path.isAbsolute(relPath)) {
    throw new StudioError("VALIDATION_FAILED", `禁止使用绝对路径: "${relPath}"`);
  }
  const segments = normalizedPosix.split("/").filter((seg) => seg.length > 0);
  if (segments.length === 0 || segments.some((seg) => seg === "." || seg === "..")) {
    throw new StudioError("VALIDATION_FAILED", `检测到路径穿越段 (".."): "${relPath}"`);
  }
  return segments.join("/");
}

export function resolveSafeChildPath(rootDir: string, relPath: string): string {
  const safeRel = assertSafeRelativePath(relPath);
  const candidate = path.resolve(rootDir, safeRel);
  if (!isPathInside(candidate, rootDir)) {
    throw new StudioError("VALIDATION_FAILED", `路径越出受控根目录边界: "${relPath}"`);
  }
  return candidate;
}

/**
 * Canonicalize object keys recursively for deterministic JSON serialization.
 */
export function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJsonValue(item));
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const result: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      const propVal = record[key];
      if (propVal !== undefined) {
        result[key] = canonicalizeJsonValue(propVal);
      }
    }
    return result;
  }
  return value;
}

export function stringifyDeterministicJson(
  value: unknown,
  preferredRootKeyOrder?: readonly string[],
): string {
  if (
    preferredRootKeyOrder &&
    preferredRootKeyOrder.length > 0 &&
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    const record = value as Record<string, unknown>;
    const ordered: Record<string, unknown> = {};
    for (const key of preferredRootKeyOrder) {
      if (key in record && record[key] !== undefined) {
        ordered[key] = canonicalizeJsonValue(record[key]);
      }
    }
    const remaining = Object.keys(record)
      .filter((key) => !(key in ordered) && record[key] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const key of remaining) {
      ordered[key] = canonicalizeJsonValue(record[key]);
    }
    return `${JSON.stringify(ordered, null, 2)}\n`;
  }
  return `${JSON.stringify(canonicalizeJsonValue(value), null, 2)}\n`;
}

/**
 * Atomic file write: write to temp file in the same directory, fsync, then POSIX rename.
 */
export function writeFileAtomicSync(targetPath: string, content: string | Uint8Array): void {
  const parentDir = path.dirname(targetPath);
  fs.mkdirSync(parentDir, { recursive: true });
  const nonce = crypto.randomBytes(6).toString("hex");
  const tempPath = path.join(
    parentDir,
    `.${path.basename(targetPath)}.tmp-${process.pid}-${nonce}`,
  );

  let fd: number | null = null;
  try {
    fd = fs.openSync(tempPath, "wx", 0o644);
    if (typeof content === "string") {
      fs.writeFileSync(fd, content, "utf8");
    } else {
      fs.writeFileSync(fd, content);
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore secondary close error
      }
    }
    fs.rmSync(tempPath, { force: true });
    throw error;
  }
}

export function writeJsonAtomicSync(
  targetPath: string,
  value: unknown,
  preferredRootKeyOrder?: readonly string[],
): void {
  writeFileAtomicSync(targetPath, stringifyDeterministicJson(value, preferredRootKeyOrder));
}

/**
 * Atomically create or switch a symlink without deleting or overwriting an existing real directory.
 */
export function switchSymlinkAtomicSync(linkPath: string, targetPath: string): void {
  const existingStat = fs.lstatSync(linkPath, { throwIfNoEntry: false });
  if (existingStat && !existingStat.isSymbolicLink()) {
    throw new StudioError("CONFLICT_BLOCKED", `拒绝用软链接覆盖非软链接实体路径: "${linkPath}"`, {
      details: { linkPath, targetPath },
    });
  }

  const parentDir = path.dirname(linkPath);
  fs.mkdirSync(parentDir, { recursive: true });
  const nonce = crypto.randomBytes(6).toString("hex");
  const tempLinkPath = path.join(
    parentDir,
    `.${path.basename(linkPath)}.lnktmp-${process.pid}-${nonce}`,
  );

  try {
    fs.symlinkSync(targetPath, tempLinkPath, "dir");
    fs.renameSync(tempLinkPath, linkPath);
  } catch (error) {
    fs.rmSync(tempLinkPath, { force: true });
    throw error;
  }
}

export interface SafeCopyOptions {
  readonly allowInternalSymlinks?: boolean;
  readonly excludeNames?: ReadonlySet<string>;
}

/**
 * Copy a directory tree while rejecting path traversal (`..`), escaping symlinks, and special files.
 * Never executes any file during copying (Constitution II & IV).
 */
export function copyDirectorySafeSync(
  sourceDir: string,
  destDir: string,
  options: SafeCopyOptions = {},
): void {
  const sourceStat = fs.lstatSync(sourceDir, { throwIfNoEntry: false });
  if (!sourceStat?.isDirectory() || sourceStat.isSymbolicLink()) {
    throw new StudioError("VALIDATION_FAILED", `源目录不存在或不是受控实体目录: "${sourceDir}"`);
  }

  const realSourceRoot = fs.realpathSync(sourceDir);
  const excludeNames = options.excludeNames ?? new Set([".git"]);

  function walkAndCopy(currentSrc: string, currentDest: string): void {
    fs.mkdirSync(currentDest, { recursive: true });
    const entries = fs
      .readdirSync(currentSrc, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (entry.name === "." || entry.name === ".." || entry.name.includes("\0")) {
        throw new StudioError("VALIDATION_FAILED", `检测到非法目录项名称: "${entry.name}"`);
      }
      if (excludeNames.has(entry.name)) {
        continue;
      }

      const srcChild = path.join(currentSrc, entry.name);
      const dstChild = path.join(currentDest, entry.name);
      const childStat = fs.lstatSync(srcChild);

      if (childStat.isSymbolicLink()) {
        const rawTarget = fs.readlinkSync(srcChild);
        if (!options.allowInternalSymlinks) {
          throw new StudioError(
            "VALIDATION_FAILED",
            `目录复制安全阻断：拒绝包含符号链接 "${path.relative(sourceDir, srcChild)}" -> "${rawTarget}"`,
          );
        }
        const resolvedLinkCandidate = path.resolve(path.dirname(srcChild), rawTarget);
        if (!isSameOrInsidePath(resolvedLinkCandidate, realSourceRoot)) {
          throw new StudioError(
            "VALIDATION_FAILED",
            `目录复制安全阻断：符号链接越出根目录边界 "${path.relative(sourceDir, srcChild)}" -> "${rawTarget}"`,
          );
        }
        if (path.isAbsolute(rawTarget)) {
          throw new StudioError(
            "VALIDATION_FAILED",
            `目录复制安全阻断：禁止绝对路径符号链接 "${rawTarget}"`,
          );
        }
        fs.symlinkSync(rawTarget, dstChild);
        continue;
      }

      if (childStat.isDirectory()) {
        walkAndCopy(srcChild, dstChild);
        continue;
      }

      if (childStat.isFile()) {
        fs.copyFileSync(srcChild, dstChild);
        continue;
      }

      throw new StudioError(
        "VALIDATION_FAILED",
        `目录复制安全阻断：不支持的特殊文件系统对象 "${path.relative(sourceDir, srcChild)}"`,
      );
    }
  }

  walkAndCopy(realSourceRoot, path.resolve(destDir));
}

export interface FileMutexOptions {
  readonly timeoutMs?: number;
  readonly staleMs?: number;
  readonly retryIntervalMs?: number;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    return err.code === "EPERM";
  }
}

function sleepBlockingMs(ms: number): void {
  const shared = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(shared, 0, 0, ms);
}

function tryCleanupStaleLock(lockFilePath: string, staleMs: number): void {
  try {
    const stat = fs.statSync(lockFilePath);
    const raw = fs.readFileSync(lockFilePath, "utf8");
    const parsed = JSON.parse(raw) as { pid?: number; acquiredAtMs?: number };
    const ageMs = Date.now() - (parsed.acquiredAtMs ?? stat.mtimeMs);
    if ((parsed.pid && !isPidAlive(parsed.pid)) || ageMs > staleMs) {
      fs.rmSync(lockFilePath, { force: true });
    }
  } catch {
    // Another process may have already removed or updated the lock
  }
}

function tryPublishAtomicLockFile(lockFilePath: string, token: string): boolean {
  const nonce = crypto.randomBytes(6).toString("hex");
  const tempLockPath = `${lockFilePath}.tmp-${process.pid}-${nonce}`;
  const payload = JSON.stringify({ pid: process.pid, token, acquiredAtMs: Date.now() });

  try {
    fs.writeFileSync(tempLockPath, payload, { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.linkSync(tempLockPath, lockFilePath);
    return true;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EEXIST") {
      return false;
    }
    throw error;
  } finally {
    fs.rmSync(tempLockPath, { force: true });
  }
}

function releaseOwnedLockFile(lockFilePath: string, expectedToken: string): void {
  try {
    const currentRaw = fs.readFileSync(lockFilePath, "utf8");
    const current = JSON.parse(currentRaw) as { token?: string };
    if (current.token === expectedToken) {
      fs.rmSync(lockFilePath, { force: true });
    }
  } catch {
    // Either already removed (ENOENT) or unreadable; never unlink an unverified lock file.
  }
}

/**
 * Asynchronously wait (without blocking the event loop) until no other holder owns `lockFilePath`.
 * Electron's main process calls this before dispatching IPC handlers so that the subsequent
 * synchronous `withFileMutexSync` acquisition normally succeeds immediately instead of freezing
 * the UI with `Atomics.wait` while a CLI process holds the lock. Mutual exclusion is still
 * guaranteed by the real acquisition afterwards; this is only a non-blocking pre-wait.
 */
export async function waitForFileMutexRelease(
  lockFilePath: string,
  options: FileMutexOptions = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const staleMs = options.staleMs ?? 30_000;
  const retryIntervalMs = options.retryIntervalMs ?? 20;
  const deadline = Date.now() + timeoutMs;

  while (fs.existsSync(lockFilePath)) {
    tryCleanupStaleLock(lockFilePath, staleMs);
    if (!fs.existsSync(lockFilePath)) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `等待跨进程写互斥锁超时 (${timeoutMs}ms): "${lockFilePath}"`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, retryIntervalMs));
  }
}

/**
 * Cross-process file mutex ensuring desktop main process and CLI never interleave state mutations.
 */
export function withFileMutexSync<T>(
  lockFilePath: string,
  fn: () => T,
  options: FileMutexOptions = {},
): T {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const staleMs = options.staleMs ?? 30_000;
  const retryIntervalMs = options.retryIntervalMs ?? 20;
  const deadline = Date.now() + timeoutMs;

  fs.mkdirSync(path.dirname(lockFilePath), { recursive: true });
  const token = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`;

  while (!tryPublishAtomicLockFile(lockFilePath, token)) {
    tryCleanupStaleLock(lockFilePath, staleMs);
    if (Date.now() >= deadline) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `等待跨进程写互斥锁超时 (${timeoutMs}ms): "${lockFilePath}"`,
      );
    }
    sleepBlockingMs(retryIntervalMs);
  }

  try {
    return fn();
  } finally {
    releaseOwnedLockFile(lockFilePath, token);
  }
}

export async function withFileMutex<T>(
  lockFilePath: string,
  fn: () => Promise<T> | T,
  options: FileMutexOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const staleMs = options.staleMs ?? 30_000;
  const retryIntervalMs = options.retryIntervalMs ?? 20;
  const deadline = Date.now() + timeoutMs;

  fs.mkdirSync(path.dirname(lockFilePath), { recursive: true });
  const token = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`;

  while (!tryPublishAtomicLockFile(lockFilePath, token)) {
    tryCleanupStaleLock(lockFilePath, staleMs);
    if (Date.now() >= deadline) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `等待跨进程写互斥锁超时 (${timeoutMs}ms): "${lockFilePath}"`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, retryIntervalMs));
  }

  try {
    return await fn();
  } finally {
    releaseOwnedLockFile(lockFilePath, token);
  }
}
