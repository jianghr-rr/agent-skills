import fs from "node:fs";
import { listSkillDirNames } from "../core/discovery.js";
import { resolveUniqueTargetDirs } from "../hosts/registry.js";
import { DEFAULT_INSTALL_TARGETS, type InstallScope, type InstallTarget } from "../hosts/types.js";
import { createRepoContext, type RepoContext } from "../lib/paths.js";
import { inspectTargetEntry } from "../lib/symlink.js";
import {
  assertValidSkillName,
  resolveOptionTargets,
  resolveScopeContext,
  type ScopeOptions,
} from "./options.js";

export type UninstallActionStatus =
  | "removed"
  | "would-remove"
  | "removed-stale"
  | "would-remove-stale"
  | "not-installed"
  | "skipped-protected";

export interface UninstallAction {
  skill: string;
  target: InstallTarget;
  sharedTargets: InstallTarget[];
  status: UninstallActionStatus;
  entryPath: string;
  reason?: string;
}

export interface UninstallSkillsOptions extends Partial<RepoContext>, ScopeOptions {
  names?: string[];
  all?: boolean;
  targets?: InstallTarget[];
  allTargets?: boolean;
  dryRun?: boolean;
}

export interface UninstallSkillsResult {
  scope: InstallScope;
  dryRun: boolean;
  actions: UninstallAction[];
  hasConflicts: boolean;
}

function collectStaleManagedNames(targetDir: string, repoRoot: string): string[] {
  if (!fs.existsSync(targetDir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of fs.readdirSync(targetDir)) {
    if (entry.startsWith(".")) continue;
    const inspection = inspectTargetEntry(targetDir, entry, repoRoot);
    if (inspection.state === "stale-managed") {
      results.push(entry);
    }
  }
  return results;
}

export function uninstallSkills(options: UninstallSkillsOptions): UninstallSkillsResult {
  const ctx = createRepoContext(options);
  const targets = resolveOptionTargets(options, DEFAULT_INSTALL_TARGETS);
  const scopeCtx = resolveScopeContext(ctx, {
    scope: options.scope,
    projectDir: options.projectDir,
    allowManagementRepo: false,
  });
  const uniqueTargetDirs = resolveUniqueTargetDirs(targets, scopeCtx);
  const dryRun = options.dryRun ?? false;
  const actions: UninstallAction[] = [];
  let hasConflicts = false;

  let explicitNames: string[] = [];
  if (options.all) {
    const allNames = new Set<string>(listSkillDirNames(ctx.repoRoot));
    for (const resolvedTarget of uniqueTargetDirs) {
      for (const stale of collectStaleManagedNames(resolvedTarget.dir, ctx.repoRoot)) {
        allNames.add(stale);
      }
    }
    explicitNames = [...allNames].sort();
  } else {
    if (!options.names || options.names.length === 0) {
      throw new Error("请指定要卸载的 Skill 名称，或使用 --all");
    }
    explicitNames = [...new Set(options.names.map(assertValidSkillName))];
  }

  for (const skill of explicitNames) {
    for (const resolvedTarget of uniqueTargetDirs) {
      const inspection = inspectTargetEntry(resolvedTarget.dir, skill, ctx.repoRoot);

      if (inspection.state === "missing") {
        actions.push({
          skill,
          target: resolvedTarget.target,
          sharedTargets: resolvedTarget.sharedTargets,
          status: "not-installed",
          entryPath: inspection.entryPath,
        });
        continue;
      }

      if (inspection.state === "linked-managed") {
        if (!dryRun) {
          fs.unlinkSync(inspection.entryPath);
        }
        actions.push({
          skill,
          target: resolvedTarget.target,
          sharedTargets: resolvedTarget.sharedTargets,
          status: dryRun ? "would-remove" : "removed",
          entryPath: inspection.entryPath,
        });
        continue;
      }

      if (inspection.state === "stale-managed") {
        if (!dryRun) {
          fs.unlinkSync(inspection.entryPath);
        }
        actions.push({
          skill,
          target: resolvedTarget.target,
          sharedTargets: resolvedTarget.sharedTargets,
          status: dryRun ? "would-remove-stale" : "removed-stale",
          entryPath: inspection.entryPath,
          reason: "已清理指向本仓已移除 Skill 的失效受管链接",
        });
        continue;
      }

      hasConflicts = true;
      actions.push({
        skill,
        target: resolvedTarget.target,
        sharedTargets: resolvedTarget.sharedTargets,
        status: "skipped-protected",
        entryPath: inspection.entryPath,
        reason:
          inspection.state === "conflict-file"
            ? "目标为非软链接文件/目录，非本仓管理，已跳过保护"
            : inspection.state === "conflict-symlink"
              ? `目标软链接指向外部路径 (${inspection.rawLinkTarget ?? "unknown"})，已跳过保护`
              : `目标为外部失效软链接 (${inspection.rawLinkTarget ?? "unknown"})，已跳过保护`,
      });
    }
  }

  return { scope: scopeCtx.scope, dryRun, actions, hasConflicts };
}
