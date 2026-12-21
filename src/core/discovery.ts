import fs from "node:fs";
import path from "node:path";
import { getSkillsDir } from "../lib/paths.js";

/**
 * List all non-hidden skill directories under `skills/` (including broken/orphan dirs lacking SKILL.md).
 * Used by full-repository static validation to prevent broken directories from slipping through silently.
 */
export function listAllSkillDirNames(repoRoot: string): string[] {
  const skillsDir = getSkillsDir(repoRoot);
  if (!fs.existsSync(skillsDir)) {
    return [];
  }

  return fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter(
      (entry) => !entry.name.startsWith(".") && (entry.isDirectory() || entry.isSymbolicLink()),
    )
    .map((entry) => entry.name)
    .sort();
}

/**
 * Single authoritative discovery for deliverable product skills under `skills/<name>/`.
 * Strictly ignores hidden entries and never scans repo-dev `.agents/skills/` or `.claude/skills/`.
 */
export function listSkillDirNames(repoRoot: string): string[] {
  const skillsDir = getSkillsDir(repoRoot);
  return listAllSkillDirNames(repoRoot).filter((name) =>
    fs.existsSync(path.join(skillsDir, name, "SKILL.md")),
  );
}
