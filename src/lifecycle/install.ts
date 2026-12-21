import fs from "node:fs";
import path from "node:path";
import { resolveUniqueTargetDirs } from "../hosts/registry.js";
import {
  DEFAULT_INSTALL_TARGETS,
  type InstallScope,
  type InstallTarget,
  type ResolvedTargetDirectory,
} from "../hosts/types.js";
import { createRepoContext, getSkillsDir, type RepoContext } from "../lib/paths.js";
import { inspectTargetEntry, type TargetInspection } from "../lib/symlink.js";
import { validateSkillRepository } from "../validators/skill-validator.js";
import {
  getDirectorySymlinkType,
  resolveOptionTargets,
  resolveRequestedSkills,
  resolveScopeContext,
  type ScopeOptions,
} from "./options.js";

export type InstallActionStatus =
  "linked" | "would-link" | "already-linked" | "conflict" | "aborted";

export interface InstallAction {
  skill: string;
  target: InstallTarget;
  sharedTargets: InstallTarget[];
  status: InstallActionStatus;
  entryPath: string;
  sourcePath: string;
  reason?: string;
}

export type SymlinkCreator = (target: string, linkPath: string, type: fs.symlink.Type) => void;

export interface InstallSkillsOptions extends Partial<RepoContext>, ScopeOptions {
  names?: string[];
  all?: boolean;
  targets?: InstallTarget[];
  allTargets?: boolean;
  dryRun?: boolean;
  skipValidate?: boolean;
  allowPartial?: boolean;
  platform?: NodeJS.Platform;
  createSymlink?: SymlinkCreator;
}

export interface InstallSkillsResult {
  scope: InstallScope;
  dryRun: boolean;
  actions: InstallAction[];
  hasConflicts: boolean;
}

interface PreflightPlanItem {
  skill: string;
  sourcePath: string;
  resolvedTarget: ResolvedTargetDirectory;
  inspection: TargetInspection;
}

function describeConflict(inspection: TargetInspection): string {
  if (inspection.state === "conflict-file") {
    return `已存在非软链接${inspection.entryKind === "directory" ? "目录" : "文件"}，禁止覆盖`;
  }
  if (inspection.state === "conflict-symlink") {
    return `已存在指向外部路径的软链接 (${inspection.rawLinkTarget ?? "unknown"})，禁止覆盖`;
  }
  return `已存在失效软链接 (${inspection.rawLinkTarget ?? "unknown"})，请先执行 doctor 排查`;
}

export function installSkills(options: InstallSkillsOptions): InstallSkillsResult {
  const ctx = createRepoContext(options);
  const targets = resolveOptionTargets(options, DEFAULT_INSTALL_TARGETS);
  const scopeCtx = resolveScopeContext(ctx, {
    scope: options.scope,
    projectDir: options.projectDir,
    allowManagementRepo: false,
  });
  const uniqueTargetDirs = resolveUniqueTargetDirs(targets, scopeCtx);
  const dryRun = options.dryRun ?? false;
  const skipValidate = options.skipValidate ?? false;
  const allowPartial = options.allowPartial ?? false;
  const symlinkType = getDirectorySymlinkType(options.platform);
  const createSymlink: SymlinkCreator =
    options.createSymlink ?? ((src, dest, type) => fs.symlinkSync(src, dest, type));

  const skillNames = resolveRequestedSkills(ctx.repoRoot, options.names, options.all);

  // Stage 0: Pre-install static validation (blocks error-level defects before any write)
  if (!skipValidate && skillNames.length > 0) {
    const validation = validateSkillRepository({
      repoRoot: ctx.repoRoot,
      names: skillNames,
    });
    const errors = validation.issues.filter((issue) => issue.severity === "error");
    if (errors.length > 0) {
      const summary = errors
        .slice(0, 3)
        .map((issue) => `${issue.skill} (${issue.rule}): ${issue.message}`)
        .join("; ");
      throw new Error(
        `安装前静态校验未通过（共 ${errors.length} 个错误，已中止且零写入；如需强行跳过请传 --skip-validate）: ${summary}`,
      );
    }
  }

  // Stage 1: Full read-only preflight across all (skill, resolvedTarget) pairs
  const plan: PreflightPlanItem[] = [];
  for (const skill of skillNames) {
    const sourcePath = path.join(getSkillsDir(ctx.repoRoot), skill);
    for (const resolvedTarget of uniqueTargetDirs) {
      const inspection = inspectTargetEntry(resolvedTarget.dir, skill, ctx.repoRoot);
      plan.push({ skill, sourcePath, resolvedTarget, inspection });
    }
  }

  const hasConflicts = plan.some(
    (item) => item.inspection.state !== "missing" && item.inspection.state !== "linked-managed",
  );

  // Default atomic preflight: abort the entire batch with zero writes on any conflict
  if (hasConflicts && !allowPartial) {
    const actions: InstallAction[] = plan.map((item) => {
      if (item.inspection.state === "linked-managed") {
        return {
          skill: item.skill,
          target: item.resolvedTarget.target,
          sharedTargets: item.resolvedTarget.sharedTargets,
          status: "already-linked",
          entryPath: item.inspection.entryPath,
          sourcePath: item.sourcePath,
        };
      }
      if (item.inspection.state === "missing") {
        return {
          skill: item.skill,
          target: item.resolvedTarget.target,
          sharedTargets: item.resolvedTarget.sharedTargets,
          status: "aborted",
          entryPath: item.inspection.entryPath,
          sourcePath: item.sourcePath,
          reason: "同批次存在冲突，已整组中止（零写入；如需仅安装无冲突项请显式传 --partial）",
        };
      }
      return {
        skill: item.skill,
        target: item.resolvedTarget.target,
        sharedTargets: item.resolvedTarget.sharedTargets,
        status: "conflict",
        entryPath: item.inspection.entryPath,
        sourcePath: item.sourcePath,
        reason: describeConflict(item.inspection),
      };
    });

    return { scope: scopeCtx.scope, dryRun, actions, hasConflicts: true };
  }

  // Stage 2: Transactional write with automatic reverse rollback of newly created links only
  const actions: InstallAction[] = [];
  const createdLinks: string[] = [];

  try {
    for (const item of plan) {
      if (item.inspection.state === "linked-managed") {
        actions.push({
          skill: item.skill,
          target: item.resolvedTarget.target,
          sharedTargets: item.resolvedTarget.sharedTargets,
          status: "already-linked",
          entryPath: item.inspection.entryPath,
          sourcePath: item.sourcePath,
        });
        continue;
      }

      if (item.inspection.state !== "missing") {
        actions.push({
          skill: item.skill,
          target: item.resolvedTarget.target,
          sharedTargets: item.resolvedTarget.sharedTargets,
          status: "conflict",
          entryPath: item.inspection.entryPath,
          sourcePath: item.sourcePath,
          reason: describeConflict(item.inspection),
        });
        continue;
      }

      if (!dryRun) {
        fs.mkdirSync(item.resolvedTarget.dir, { recursive: true });
        createSymlink(item.sourcePath, item.inspection.entryPath, symlinkType);
        createdLinks.push(item.inspection.entryPath);
      }

      actions.push({
        skill: item.skill,
        target: item.resolvedTarget.target,
        sharedTargets: item.resolvedTarget.sharedTargets,
        status: dryRun ? "would-link" : "linked",
        entryPath: item.inspection.entryPath,
        sourcePath: item.sourcePath,
      });
    }
  } catch (error) {
    let rolledBack = 0;
    for (const linkPath of [...createdLinks].reverse()) {
      try {
        if (fs.lstatSync(linkPath).isSymbolicLink()) {
          fs.unlinkSync(linkPath);
          rolledBack++;
        }
      } catch {
        // Best-effort cleanup of links newly created in this batch
      }
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `安装写入失败，已自动回滚本批次新建的 ${rolledBack} 条软链接（原有链接与用户文件不受影响）: ${detail}`,
    );
  }

  return { scope: scopeCtx.scope, dryRun, actions, hasConflicts };
}
