import fs from "node:fs";
import path from "node:path";
import { STUDIO_HOST_IDS, StudioError } from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import { isSameOrInsidePath, normalizeRealPath } from "../lib/fs-atomic.js";
import { computeDirectoryTreeSha256, computePlanDigest } from "../lib/tree-hash.js";

export interface CutoverSkillMigrationItem {
  readonly skillName: string;
  readonly recommendedKind: "native" | "adapted";
  readonly version: string | null;
  readonly sourceSkillDir: string;
  readonly targetRelativePath: string;
  readonly targetSkillDir: string;
  readonly treeSha256: string;
  readonly hasUpstreamAttribution: boolean;
  readonly hasEvalsBaseline: boolean;
  readonly sourceEvalsPath: string | null;
}

export interface CutoverSymlinkMappingItem {
  readonly hostId: string;
  readonly scope: string;
  readonly skillName: string;
  readonly installPath: string;
  readonly currentLinkTarget: string;
  readonly currentResolvedRealPath: string;
  readonly proposedManagedTargetHint: string;
  readonly rollbackLinkTarget: string;
}

export interface LegacyRepoCutoverPlan {
  readonly readOnly: true;
  readonly generatedAt: string;
  readonly fromRepoDir: string;
  readonly toLibraryDir: string;
  readonly skillsToMigrate: CutoverSkillMigrationItem[];
  readonly excludedToolSkills: string[];
  readonly symlinkSwitchMappings: CutoverSymlinkMappingItem[];
  readonly targetLibraryFilesPreview: string[];
  readonly rollbackSteps: string[];
  readonly planDigest: string;
}

function readSkillPackageVersionIfPresent(skillDir: string): string | null {
  const pkgPath = path.join(skillDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: unknown };
    return typeof parsed.version === "string" ? parsed.version : null;
  } catch {
    return null;
  }
}

/**
 * Pure read-only cutover & rollback manifest generator for migrating legacy `skills/*`
 * and active legacy host symlinks into an independent personal Skill Studio library (`FR-026`, `T070`).
 * Performs ZERO filesystem writes and keeps `skills/*` 100% untouched prior to explicit user approval.
 */
export function buildLegacyRepoCutoverPlan(
  ctx: StudioEngineContext,
  input: {
    fromRepoDir: string;
    toLibraryDir: string;
    nowIso?: string;
  },
): LegacyRepoCutoverPlan {
  if (!input.fromRepoDir || input.fromRepoDir.trim().length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "`--from-repo` 必须指定存量仓库根目录路径");
  }
  if (!input.toLibraryDir || input.toLibraryDir.trim().length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "`--to-library` 必须指定目标独立个人资产库目录路径");
  }

  const fromRepoDir = normalizeRealPath(input.fromRepoDir.trim());
  const toLibraryDir = normalizeRealPath(input.toLibraryDir.trim());

  if (!fs.existsSync(fromRepoDir) || !fs.statSync(fromRepoDir).isDirectory()) {
    throw new StudioError("NOT_FOUND", `存量仓库目录不存在: "${fromRepoDir}"`);
  }

  if (isSameOrInsidePath(toLibraryDir, fromRepoDir)) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `目标独立个人资产库目录 ("${toLibraryDir}") 不得位于存量软件工程仓库 ("${fromRepoDir}") 内部，以保证软件与资产物理分离 (Constitution I)`,
    );
  }

  const legacySkillsRoot = path.join(fromRepoDir, "skills");
  if (!fs.existsSync(legacySkillsRoot) || !fs.statSync(legacySkillsRoot).isDirectory()) {
    throw new StudioError("NOT_FOUND", `存量仓库缺少 skills/ 目录: "${legacySkillsRoot}"`);
  }

  const skillEntries = fs
    .readdirSync(legacySkillsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name)
    .sort();

  const skillsToMigrate: CutoverSkillMigrationItem[] = [];
  const legacySkillRealPathMap = new Map<string, string>();

  for (const skillName of skillEntries) {
    const sourceSkillDir = path.join(legacySkillsRoot, skillName);
    if (!fs.existsSync(path.join(sourceSkillDir, "SKILL.md"))) {
      continue;
    }
    const realSourceDir = fs.realpathSync(sourceSkillDir);
    legacySkillRealPathMap.set(realSourceDir, skillName);

    const hasUpstreamAttribution = fs.existsSync(
      path.join(sourceSkillDir, "references", "upstream-attribution.md"),
    );
    const recommendedKind: "native" | "adapted" = hasUpstreamAttribution ? "adapted" : "native";
    const version = readSkillPackageVersionIfPresent(sourceSkillDir);
    const treeSha256 = computeDirectoryTreeSha256(sourceSkillDir);

    const candidateEvalsPath = path.join(fromRepoDir, "evals", skillName, "evals.json");
    const hasEvalsBaseline = fs.existsSync(candidateEvalsPath);

    const targetRelativePath = `skills/${skillName}`;
    skillsToMigrate.push({
      skillName,
      recommendedKind,
      version,
      sourceSkillDir: realSourceDir,
      targetRelativePath,
      targetSkillDir: path.join(toLibraryDir, targetRelativePath),
      treeSha256,
      hasUpstreamAttribution,
      hasEvalsBaseline,
      sourceEvalsPath: hasEvalsBaseline ? candidateEvalsPath : null,
    });
  }

  // Catalog repository-internal dev tool skills (`.agents/skills/*`, `.claude/skills/*`) that MUST NEVER be migrated
  const excludedSet = new Set<string>();
  for (const toolRel of [path.join(".agents", "skills"), path.join(".claude", "skills")]) {
    const toolDir = path.join(fromRepoDir, toolRel);
    if (!fs.existsSync(toolDir)) continue;
    for (const entry of fs.readdirSync(toolDir, { withFileTypes: true })) {
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        excludedSet.add(entry.name);
      }
    }
  }
  const excludedToolSkills = [...excludedSet].sort();

  // Read-only scan of current host & registered project symlinks pointing into `<fromRepoDir>/skills/*`
  const scan = scanInstallations(ctx, {
    targets: STUDIO_HOST_IDS,
    allTargets: true,
  });

  const symlinkSwitchMappings: CutoverSymlinkMappingItem[] = [];
  for (const ev of scan.evaluations) {
    if (!ev.resolvedRealPath) continue;
    const matchedSkillName = legacySkillRealPathMap.get(ev.resolvedRealPath);
    if (!matchedSkillName) continue;

    symlinkSwitchMappings.push({
      hostId: ev.hostId,
      scope: ev.scope,
      skillName: matchedSkillName,
      installPath: ev.installPath,
      currentLinkTarget: ev.linkTarget ?? ev.resolvedRealPath,
      currentResolvedRealPath: ev.resolvedRealPath,
      proposedManagedTargetHint: `$SKILL_STUDIO_APPDATA_DIR/managed-store/snapshots/<allocated-ast-id>/current/${matchedSkillName}`,
      rollbackLinkTarget: ev.linkTarget ?? ev.resolvedRealPath,
    });
  }

  const targetLibraryFilesPreview = [
    path.join(toLibraryDir, "skill-studio.library.json"),
    path.join(toLibraryDir, "sources.json"),
    path.join(toLibraryDir, "library-assets.json"),
    path.join(toLibraryDir, "collections.lock.json"),
    ...skillsToMigrate.map((s) => path.join(s.targetSkillDir, "SKILL.md")),
  ];

  const rollbackSteps = [
    `1. 保留原仓库 "${legacySkillsRoot}" 全部源码与 Git 历史不删除，直至新个人资产库完成至少一轮离线完整备份与三端宿主实测验证。`,
    "2. 若切换宿主软链接后发现异常，按 symlinkSwitchMappings 中的 rollbackLinkTarget 逐条执行原子软链切回（ln -sfn <rollbackLinkTarget> <installPath>）或运行原仓库 `pnpm skills:install --all --target ...` 恢复旧受管链接。",
    `3. 在 Skill Studio 中切换活动资产库或移除新建预演目录 "${toLibraryDir}"，原仓库 \`pnpm verify\` 与既有开发工作流保持 0 破坏立即可用。`,
  ];

  const planDigest = computePlanDigest({
    fromRepoDir,
    toLibraryDir,
    skills: skillsToMigrate.map((s) => ({
      skillName: s.skillName,
      recommendedKind: s.recommendedKind,
      treeSha256: s.treeSha256,
    })),
    symlinks: symlinkSwitchMappings.map((m) => ({
      installPath: m.installPath,
      currentResolvedRealPath: m.currentResolvedRealPath,
    })),
  });

  return {
    readOnly: true,
    generatedAt: input.nowIso ?? new Date().toISOString(),
    fromRepoDir,
    toLibraryDir,
    skillsToMigrate,
    excludedToolSkills,
    symlinkSwitchMappings,
    targetLibraryFilesPreview,
    rollbackSteps,
    planDigest,
  };
}
