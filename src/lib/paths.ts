import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HOST_GLOBAL_RELATIVE_SEGMENTS,
  HOST_PROJECT_RELATIVE_SEGMENTS,
  type InstallScope,
  type InstallTarget,
} from "../hosts/types.js";

export interface RepoContext {
  repoRoot: string;
  homeDir: string;
  projectDir?: string;
}

export function getDefaultRepoRoot(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, "..", "..");
}

export function createRepoContext(overrides: Partial<RepoContext> = {}): RepoContext {
  return {
    repoRoot: path.resolve(overrides.repoRoot ?? getDefaultRepoRoot()),
    homeDir: path.resolve(overrides.homeDir ?? os.homedir()),
    ...(overrides.projectDir ? { projectDir: path.resolve(overrides.projectDir) } : {}),
  };
}

export function getSkillsDir(repoRoot: string): string {
  return path.join(repoRoot, "skills");
}

export function getEvalsDir(repoRoot: string): string {
  return path.join(repoRoot, "evals");
}

export function getTargetDir(
  homeDir: string,
  target: InstallTarget,
  scope: InstallScope = "global",
  projectDir?: string,
): string {
  if (scope === "project") {
    if (!projectDir) {
      throw new Error("项目级作用域 (--scope project) 需要有效的 projectDir");
    }
    return path.join(path.resolve(projectDir), ...HOST_PROJECT_RELATIVE_SEGMENTS[target]);
  }
  return path.join(path.resolve(homeDir), ...HOST_GLOBAL_RELATIVE_SEGMENTS[target]);
}

/**
 * Normalize a path by resolving the deepest existing ancestor via realpathSync.
 * This prevents false mismatches on macOS where /var is a symlink to /private/var,
 * while still supporting paths whose leaf does not exist yet (e.g. broken symlinks).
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
