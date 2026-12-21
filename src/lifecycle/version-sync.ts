import fs from "node:fs";
import path from "node:path";
import { listSkillDirNames } from "../core/discovery.js";
import { formatFrontmatter, parseFrontmatter } from "../lib/frontmatter.js";
import { createRepoContext, getEvalsDir, getSkillsDir, type RepoContext } from "../lib/paths.js";
import { skillPackageJsonSchema } from "../schemas/skill.js";
import { assertValidSkillName } from "./options.js";

export type VersionSyncStatus = "up-to-date" | "updated" | "would-update" | "out-of-sync";

export interface VersionSyncAction {
  skill: string;
  version: string;
  status: VersionSyncStatus;
  skillMdChanged: boolean;
  evalsChanged: boolean;
  previousSkillMdVersion?: string;
  previousEvalsVersion?: string;
}

export interface VersionSyncOptions extends Partial<RepoContext> {
  names?: string[];
  dryRun?: boolean;
  check?: boolean;
  syncEvals?: boolean;
}

export interface VersionSyncResult {
  dryRun: boolean;
  check: boolean;
  syncEvals: boolean;
  inSync: boolean;
  actions: VersionSyncAction[];
}

function resolveSkillsToSync(repoRoot: string, names?: string[]): string[] {
  if (!names || names.length === 0) {
    return listSkillDirNames(repoRoot);
  }
  const unique = new Set<string>();
  for (const raw of names) {
    const valid = assertValidSkillName(raw);
    const skillMdPath = path.join(getSkillsDir(repoRoot), valid, "SKILL.md");
    if (!fs.existsSync(skillMdPath)) {
      throw new Error(`未在 skills/ 中找到 Skill "${valid}"`);
    }
    unique.add(valid);
  }
  return [...unique];
}

export function syncSkillVersions(options: VersionSyncOptions = {}): VersionSyncResult {
  const ctx = createRepoContext(options);
  const dryRun = options.dryRun ?? false;
  const check = options.check ?? false;
  const syncEvals = options.syncEvals ?? true;
  const readOnly = dryRun || check;
  const skillNames = resolveSkillsToSync(ctx.repoRoot, options.names);
  const actions: VersionSyncAction[] = [];

  for (const skill of skillNames) {
    const skillDir = path.join(getSkillsDir(ctx.repoRoot), skill);
    const pkgPath = path.join(skillDir, "package.json");
    if (!fs.existsSync(pkgPath)) {
      throw new Error(`Skill "${skill}" 缺少 package.json，无法同步版本`);
    }

    let rawPkg: unknown;
    try {
      rawPkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Skill "${skill}" package.json 解析失败: ${detail}`);
    }

    const parsedPkg = skillPackageJsonSchema.safeParse(rawPkg);
    if (!parsedPkg.success) {
      const issue = parsedPkg.error.issues[0]?.message ?? "package.json 校验失败";
      throw new Error(`Skill "${skill}" package.json 无效: ${issue}`);
    }

    const authoritativeVersion = parsedPkg.data.version;
    const skillMdPath = path.join(skillDir, "SKILL.md");
    const skillMdRaw = fs.readFileSync(skillMdPath, "utf8");
    const { data, body } = parseFrontmatter(skillMdRaw);

    const existingMetadata =
      data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata)
        ? { ...(data.metadata as Record<string, unknown>) }
        : {};
    const previousSkillMdVersion =
      typeof existingMetadata.version === "string" ? existingMetadata.version : undefined;
    const skillMdChanged = previousSkillMdVersion !== authoritativeVersion;

    const evalsPath = path.join(getEvalsDir(ctx.repoRoot), skill, "evals.json");
    let evalsChanged = false;
    let previousEvalsVersion: string | undefined;
    let parsedEvalsObj: Record<string, unknown> | undefined;

    if (syncEvals && fs.existsSync(evalsPath)) {
      let rawEvals: unknown;
      try {
        rawEvals = JSON.parse(fs.readFileSync(evalsPath, "utf8"));
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`Skill "${skill}" evals.json 解析失败: ${detail}`);
      }
      if (rawEvals && typeof rawEvals === "object" && !Array.isArray(rawEvals)) {
        parsedEvalsObj = { ...(rawEvals as Record<string, unknown>) };
        previousEvalsVersion =
          typeof parsedEvalsObj.version === "string" ? parsedEvalsObj.version : undefined;
        evalsChanged = previousEvalsVersion !== authoritativeVersion;
      }
    }

    if (!skillMdChanged && !evalsChanged) {
      actions.push({
        skill,
        version: authoritativeVersion,
        status: "up-to-date",
        skillMdChanged: false,
        evalsChanged: false,
        ...(previousSkillMdVersion ? { previousSkillMdVersion } : {}),
        ...(previousEvalsVersion ? { previousEvalsVersion } : {}),
      });
      continue;
    }

    if (!readOnly) {
      if (skillMdChanged) {
        existingMetadata.version = authoritativeVersion;
        const nextFrontmatter: Record<string, unknown> = {
          ...data,
          metadata: existingMetadata,
        };
        fs.writeFileSync(skillMdPath, formatFrontmatter(nextFrontmatter, body), "utf8");
      }
      if (evalsChanged && parsedEvalsObj) {
        parsedEvalsObj.version = authoritativeVersion;
        fs.writeFileSync(evalsPath, `${JSON.stringify(parsedEvalsObj, null, 2)}\n`, "utf8");
      }
    }

    const status: VersionSyncStatus = check ? "out-of-sync" : dryRun ? "would-update" : "updated";

    actions.push({
      skill,
      version: authoritativeVersion,
      status,
      skillMdChanged,
      evalsChanged,
      ...(previousSkillMdVersion ? { previousSkillMdVersion } : {}),
      ...(previousEvalsVersion ? { previousEvalsVersion } : {}),
    });
  }

  const inSync = check ? !actions.some((a) => a.status === "out-of-sync") : true;

  return {
    dryRun,
    check,
    syncEvals,
    inSync,
    actions,
  };
}
