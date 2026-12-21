import fs from "node:fs";
import path from "node:path";
import { getSkillsDir, isPathInside, normalizeRealPath } from "./paths.js";

export type TargetEntryState =
  | "missing"
  | "linked-managed"
  | "stale-managed"
  | "broken-external"
  | "conflict-symlink"
  | "conflict-file";

export interface TargetInspection {
  state: TargetEntryState;
  entryPath: string;
  rawLinkTarget?: string;
  resolvedTarget?: string;
  entryKind?: "symlink" | "directory" | "file" | "other";
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

/**
 * Inspect a single `<targetDir>/<name>` path without modifying the filesystem.
 * Ownership is determined purely via lstat + readlink + realpath normalization.
 */
export function inspectTargetEntry(
  targetDir: string,
  skillName: string,
  repoRoot: string,
): TargetInspection {
  const entryPath = path.join(targetDir, skillName);
  const managedSkillsDir = getSkillsDir(repoRoot);
  const expectedSkillDir = path.join(managedSkillsDir, skillName);

  let stats: fs.Stats;
  try {
    stats = fs.lstatSync(entryPath);
  } catch (error) {
    if (isEnoent(error)) {
      return { state: "missing", entryPath };
    }
    throw error;
  }

  if (stats.isSymbolicLink()) {
    const rawLinkTarget = fs.readlinkSync(entryPath);
    const resolvedCandidate = path.resolve(path.dirname(entryPath), rawLinkTarget);
    const normalizedTarget = normalizeRealPath(resolvedCandidate);
    const normalizedExpected = normalizeRealPath(expectedSkillDir);
    const targetExists = fs.existsSync(entryPath);

    if (targetExists) {
      if (normalizedTarget === normalizedExpected) {
        return {
          state: "linked-managed",
          entryPath,
          rawLinkTarget,
          resolvedTarget: normalizedTarget,
          entryKind: "symlink",
        };
      }
      return {
        state: "conflict-symlink",
        entryPath,
        rawLinkTarget,
        resolvedTarget: normalizedTarget,
        entryKind: "symlink",
      };
    }

    if (
      normalizedTarget === normalizedExpected ||
      isPathInside(resolvedCandidate, managedSkillsDir)
    ) {
      return {
        state: "stale-managed",
        entryPath,
        rawLinkTarget,
        resolvedTarget: normalizedTarget,
        entryKind: "symlink",
      };
    }

    return {
      state: "broken-external",
      entryPath,
      rawLinkTarget,
      resolvedTarget: normalizedTarget,
      entryKind: "symlink",
    };
  }

  return {
    state: "conflict-file",
    entryPath,
    entryKind: stats.isDirectory() ? "directory" : stats.isFile() ? "file" : "other",
  };
}
