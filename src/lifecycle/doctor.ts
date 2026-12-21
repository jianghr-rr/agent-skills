import fs from "node:fs";
import path from "node:path";
import { resolveUniqueTargetDirs } from "../hosts/registry.js";
import type { InstallScope, InstallTarget } from "../hosts/types.js";
import { createRepoContext, normalizeRealPath, type RepoContext } from "../lib/paths.js";
import { inspectTargetEntry, type TargetEntryState } from "../lib/symlink.js";
import {
  DOCTOR_DEFAULT_TARGETS,
  resolveOptionTargets,
  resolveScopeContext,
  type ScopeOptions,
} from "./options.js";

export interface DoctorEntry {
  target: InstallTarget;
  sharedTargets: InstallTarget[];
  name: string;
  state: TargetEntryState;
  entryPath: string;
  rawLinkTarget?: string;
  resolvedTarget?: string;
}

export type CrossTargetIssueKind =
  "duplicate-copy" | "shape-mismatch" | "shadowed-by-higher-precedence";

export interface CrossTargetIssue {
  name: string;
  kind: CrossTargetIssueKind;
  details: string;
}

export interface DoctorReport {
  scope: InstallScope;
  targets: InstallTarget[];
  entries: DoctorEntry[];
  summary: {
    linkedManaged: number;
    staleManaged: number;
    brokenExternal: number;
    externalSymlinks: number;
    realDirs: number;
  };
  crossTargetIssues: CrossTargetIssue[];
  hasIssues: boolean;
}

export interface DoctorOptions extends Partial<RepoContext>, ScopeOptions {
  targets?: InstallTarget[];
  allTargets?: boolean;
}

function getEffectiveRealPath(entry: DoctorEntry): string {
  return entry.resolvedTarget ?? normalizeRealPath(entry.entryPath);
}

function isBrokenState(state: TargetEntryState): boolean {
  return state === "stale-managed" || state === "broken-external";
}

export function doctorSkills(options: DoctorOptions = {}): DoctorReport {
  const ctx = createRepoContext(options);
  const targets = resolveOptionTargets(options, DOCTOR_DEFAULT_TARGETS);
  const scopeCtx = resolveScopeContext(ctx, {
    scope: options.scope,
    projectDir: options.projectDir,
    allowManagementRepo: true,
  });
  const uniqueTargetDirs = resolveUniqueTargetDirs(targets, scopeCtx);
  const entries: DoctorEntry[] = [];
  const byName = new Map<string, DoctorEntry[]>();

  for (const resolvedTarget of uniqueTargetDirs) {
    if (!fs.existsSync(resolvedTarget.dir)) continue;

    for (const entryName of fs.readdirSync(resolvedTarget.dir).sort()) {
      if (entryName.startsWith(".")) continue;
      const entryPath = path.join(resolvedTarget.dir, entryName);
      const stats = fs.lstatSync(entryPath);
      if (!stats.isSymbolicLink() && !stats.isDirectory()) {
        continue;
      }

      const inspection = inspectTargetEntry(resolvedTarget.dir, entryName, ctx.repoRoot);
      const record: DoctorEntry = {
        target: resolvedTarget.target,
        sharedTargets: resolvedTarget.sharedTargets,
        name: entryName,
        state: inspection.state,
        entryPath: inspection.entryPath,
        ...(inspection.rawLinkTarget ? { rawLinkTarget: inspection.rawLinkTarget } : {}),
        ...(inspection.resolvedTarget ? { resolvedTarget: inspection.resolvedTarget } : {}),
      };
      entries.push(record);
      const bucket = byName.get(entryName) ?? [];
      bucket.push(record);
      byName.set(entryName, bucket);
    }
  }

  const crossTargetIssues: CrossTargetIssue[] = [];
  for (const [name, list] of byName.entries()) {
    if (list.length < 2) continue;

    const realDirs = list.filter((item) => item.state === "conflict-file");
    const symlinks = list.filter((item) => item.state !== "conflict-file");
    if (realDirs.length >= 2) {
      crossTargetIssues.push({
        name,
        kind: "duplicate-copy",
        details: `在多个目标存在独立物理目录: ${realDirs.map((item) => item.target).join(", ")}`,
      });
    } else if (realDirs.length >= 1 && symlinks.length >= 1) {
      crossTargetIssues.push({
        name,
        kind: "shape-mismatch",
        details: `物理目录 (${realDirs.map((item) => item.target).join(",")}) 与软链接 (${symlinks.map((item) => item.target).join(",")}) 混存`,
      });
    }

    // Antigravity precedence shadowing check: ~/.gemini/config/skills/ overrides ~/.agents/skills/
    if (scopeCtx.scope === "global") {
      const agyEntry = list.find(
        (item) => item.target === "antigravity" && !isBrokenState(item.state),
      );
      const agentsEntry = list.find(
        (item) => item.target === "agents" && !isBrokenState(item.state),
      );
      if (agyEntry && agentsEntry) {
        const agyReal = getEffectiveRealPath(agyEntry);
        const agentsReal = getEffectiveRealPath(agentsEntry);
        if (agyReal !== agentsReal) {
          crossTargetIssues.push({
            name,
            kind: "shadowed-by-higher-precedence",
            details:
              "antigravity (~/.gemini/config/skills/) 优先级高于 agents (~/.agents/skills/) 且指向不同来源，后者将被遮蔽",
          });
        }
      }
    }
  }

  crossTargetIssues.sort((a, b) =>
    a.name === b.name ? a.kind.localeCompare(b.kind) : a.name.localeCompare(b.name),
  );

  const summary = {
    linkedManaged: entries.filter((item) => item.state === "linked-managed").length,
    staleManaged: entries.filter((item) => item.state === "stale-managed").length,
    brokenExternal: entries.filter((item) => item.state === "broken-external").length,
    externalSymlinks: entries.filter((item) => item.state === "conflict-symlink").length,
    realDirs: entries.filter((item) => item.state === "conflict-file").length,
  };

  const hasIssues =
    summary.staleManaged > 0 || summary.brokenExternal > 0 || crossTargetIssues.length > 0;

  return {
    scope: scopeCtx.scope,
    targets,
    entries,
    summary,
    crossTargetIssues,
    hasIssues,
  };
}
