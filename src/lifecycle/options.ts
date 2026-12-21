import fs from "node:fs";
import path from "node:path";
import { listSkillDirNames } from "../core/discovery.js";
import {
  ALL_INSTALL_TARGETS,
  DEFAULT_INSTALL_TARGETS,
  type InstallScope,
  type InstallTarget,
  PRIMARY_HOST_TARGETS,
  type TargetResolutionContext,
} from "../hosts/types.js";
import { getSkillsDir, isSameOrInsidePath, type RepoContext } from "../lib/paths.js";
import {
  installScopeSchema,
  installTargetSchema,
  SKILL_KINDS,
  type SkillKind,
  skillKindSchema,
  skillNameSchema,
} from "../schemas/skill.js";

export const DOCTOR_DEFAULT_TARGETS: readonly InstallTarget[] = [...ALL_INSTALL_TARGETS];

export function getDirectorySymlinkType(
  platform: NodeJS.Platform = process.platform,
): fs.symlink.Type {
  return platform === "win32" ? "junction" : "dir";
}

export function parseTargets(rawTargets?: string[]): InstallTarget[] {
  if (!rawTargets || rawTargets.length === 0) {
    return [...DEFAULT_INSTALL_TARGETS];
  }
  const unique = new Set<InstallTarget>();
  for (const raw of rawTargets) {
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const parsed = installTargetSchema.safeParse(trimmed);
      if (!parsed.success) {
        throw new Error(
          `不支持的安装目标: "${trimmed}"（可选值：${ALL_INSTALL_TARGETS.join(", ")}）`,
        );
      }
      unique.add(parsed.data);
    }
  }
  if (unique.size === 0) {
    throw new Error(`至少需要指定一个安装目标（${ALL_INSTALL_TARGETS.join(", ")}）`);
  }
  return [...unique];
}

export function parseScope(rawScope?: string): InstallScope {
  if (rawScope === undefined) {
    return "global";
  }
  const parsed = installScopeSchema.safeParse(rawScope.trim());
  if (!parsed.success) {
    throw new Error(`不支持的作用域: "${rawScope}"（可选值：global, project）`);
  }
  return parsed.data;
}

export function parseSkillKind(rawKind?: string): SkillKind {
  if (rawKind === undefined) {
    return "guidance";
  }
  const parsed = skillKindSchema.safeParse(rawKind.trim());
  if (!parsed.success) {
    throw new Error(`不支持的 Skill 类型: "${rawKind}"（可选值：${SKILL_KINDS.join(", ")}）`);
  }
  return parsed.data;
}

export interface ResolveTargetsOptions {
  rawTargets?: string[];
  allTargets?: boolean;
  defaultTargets?: readonly InstallTarget[];
}

export function resolveCommandTargets(options: ResolveTargetsOptions = {}): InstallTarget[] {
  const hasExplicitTargets = Boolean(options.rawTargets && options.rawTargets.length > 0);
  if (options.allTargets && hasExplicitTargets) {
    throw new Error("不能同时指定 --target 与 --all-targets");
  }
  if (options.allTargets) {
    return [...PRIMARY_HOST_TARGETS];
  }
  if (hasExplicitTargets) {
    return parseTargets(options.rawTargets);
  }
  return [...(options.defaultTargets ?? DEFAULT_INSTALL_TARGETS)];
}

export interface ScopeOptions {
  scope?: InstallScope;
  projectDir?: string;
}

export function resolveScopeContext(
  ctx: RepoContext,
  options: ScopeOptions & { allowManagementRepo: boolean },
): TargetResolutionContext {
  const scope = options.scope ?? "global";
  const explicitProjectDir = options.projectDir ?? ctx.projectDir;

  if (scope === "global") {
    if (explicitProjectDir !== undefined) {
      throw new Error("--project 仅适用于 --scope project，不能与 --scope global 同时使用");
    }
    return { homeDir: ctx.homeDir, scope: "global" };
  }

  const effectiveProjectDir = path.resolve(explicitProjectDir ?? process.cwd());
  if (!fs.existsSync(effectiveProjectDir) || !fs.statSync(effectiveProjectDir).isDirectory()) {
    throw new Error(`项目目录不存在或不是有效目录: "${effectiveProjectDir}"`);
  }

  if (!options.allowManagementRepo && isSameOrInsidePath(effectiveProjectDir, ctx.repoRoot)) {
    throw new Error(
      `禁止对管理仓库自身执行项目级安装/卸载，以免污染开发专用 .agents/skills/ 目录: "${effectiveProjectDir}"`,
    );
  }

  return {
    homeDir: ctx.homeDir,
    scope: "project",
    projectDir: effectiveProjectDir,
  };
}

export function resolveOptionTargets(
  options: { targets?: InstallTarget[]; allTargets?: boolean },
  defaultTargets: readonly InstallTarget[],
): InstallTarget[] {
  if (options.allTargets && options.targets && options.targets.length > 0) {
    throw new Error("不能同时指定 targets 与 allTargets");
  }
  if (options.allTargets) {
    return [...PRIMARY_HOST_TARGETS];
  }
  return options.targets ?? [...defaultTargets];
}

export function assertValidSkillName(name: string): string {
  const parsed = skillNameSchema.safeParse(name);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.message ?? "非法 Skill 名称";
    throw new Error(`${issue}: "${name}"`);
  }
  return parsed.data;
}

export function resolveRequestedSkills(
  repoRoot: string,
  names: string[] | undefined,
  all: boolean | undefined,
): string[] {
  const available = listSkillDirNames(repoRoot);
  if (all) {
    return available;
  }
  if (!names || names.length === 0) {
    throw new Error("请指定要操作的 Skill 名称，或使用 --all");
  }
  const unique = new Set<string>();
  for (const raw of names) {
    const valid = assertValidSkillName(raw);
    const skillMdPath = path.join(getSkillsDir(repoRoot), valid, "SKILL.md");
    if (!fs.existsSync(skillMdPath)) {
      throw new Error(`未在 skills/ 中找到 Skill "${valid}"（仅允许管理 skills/ 下的对外产品）`);
    }
    unique.add(valid);
  }
  return [...unique];
}
