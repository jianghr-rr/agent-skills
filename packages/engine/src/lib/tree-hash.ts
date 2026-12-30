import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { StudioError } from "@skill-studio/shared";
import { canonicalizeJsonValue, isSameOrInsidePath } from "./fs-atomic.js";

export interface TreeHashOptions {
  readonly excludeNames?: ReadonlySet<string>;
}

/**
 * Compute a deterministic 64-char hex SHA-256 over all directory entries and file contents.
 * Rejects any symlink escaping the directory boundary.
 */
export function computeDirectoryTreeSha256(rootDir: string, options: TreeHashOptions = {}): string {
  const rootStat = fs.lstatSync(rootDir, { throwIfNoEntry: false });
  if (!rootStat) {
    throw new StudioError("NOT_FOUND", `计算目录摘要失败，目录不存在: "${rootDir}"`);
  }
  const realRoot = fs.realpathSync(rootDir);
  if (!fs.statSync(realRoot).isDirectory()) {
    throw new StudioError("VALIDATION_FAILED", `计算目录摘要目标不是目录: "${rootDir}"`);
  }

  const excludeNames = options.excludeNames ?? new Set([".git", ".DS_Store"]);
  const treeHasher = crypto.createHash("sha256");
  treeHasher.update("skill-studio-tree-v1\n");

  function visitDir(currentDir: string, relPrefix: string): void {
    const entries = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .filter((entry) => !excludeNames.has(entry.name))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    if (entries.length === 0 && relPrefix.length > 0) {
      treeHasher.update(`dir\0${relPrefix}\n`);
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const stat = fs.lstatSync(fullPath);

      if (stat.isSymbolicLink()) {
        const rawTarget = fs.readlinkSync(fullPath);
        const resolvedCandidate = path.resolve(path.dirname(fullPath), rawTarget);
        if (path.isAbsolute(rawTarget) || !isSameOrInsidePath(resolvedCandidate, realRoot)) {
          throw new StudioError(
            "VALIDATION_FAILED",
            `目录树摘要计算阻断：符号链接越出目录边界 "${relPosix}" -> "${rawTarget}"`,
          );
        }
        const normalizedTarget = rawTarget.replace(/\\/g, "/");
        treeHasher.update(`symlink\0${relPosix}\0${normalizedTarget}\n`);
        continue;
      }

      if (stat.isDirectory()) {
        visitDir(fullPath, relPosix);
        continue;
      }

      if (stat.isFile()) {
        const content = fs.readFileSync(fullPath);
        const fileSha = crypto.createHash("sha256").update(content).digest("hex");
        treeHasher.update(`file\0${relPosix}\0${content.byteLength}\0${fileSha}\n`);
        continue;
      }

      throw new StudioError(
        "VALIDATION_FAILED",
        `目录树摘要计算阻断：不支持的特殊文件对象 "${relPosix}"`,
      );
    }
  }

  visitDir(realRoot, "");
  return treeHasher.digest("hex");
}

export function computeSha256Hex(content: string | Uint8Array): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

/**
 * Deterministic SHA-256 plan digest for two-step plan* / execute* state-drift protection.
 */
export function computePlanDigest(planPayload: unknown): string {
  const canonicalJson = JSON.stringify(canonicalizeJsonValue(planPayload));
  return computeSha256Hex(canonicalJson);
}
