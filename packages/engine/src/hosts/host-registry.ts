import fs from "node:fs";
import path from "node:path";
import {
  STUDIO_HOST_IDS,
  StudioError,
  type StudioHostId,
  type StudioHostScope,
} from "@skill-studio/shared";
import { normalizeRealPath } from "../lib/fs-atomic.js";

/**
 * Three first-class Agent hosts + shared `.agents/skills` directory registry.
 * NOTE (Constitution III & ADR-0005): Google Antigravity (`~/.gemini/config/skills`)
 * MUST NEVER be conflated with Gemini CLI.
 */
export interface StudioHostDescriptor {
  readonly id: StudioHostId;
  readonly displayName: string;
  readonly isPrimaryHost: boolean;
  readonly globalRelativeSegments: readonly string[];
  readonly projectRelativeSegments: readonly string[];
}

export interface DetectedStudioHostDescriptor extends StudioHostDescriptor {
  readonly detectedOnMachine: boolean;
  readonly statusHint: string | null;
}

export interface HostPathResolutionContext {
  readonly homeDir: string;
  readonly scope: StudioHostScope;
  readonly projectId?: string | null;
  readonly projectDir?: string | null;
}

export interface DeduplicatedHostDirectory {
  readonly primaryHostId: StudioHostId;
  readonly requestedHosts: StudioHostId[];
  readonly sharedHosts: StudioHostId[];
  readonly scope: StudioHostScope;
  readonly projectId: string | null;
  readonly projectPath: string | null;
  readonly targetDir: string;
  readonly normalizedTargetDir: string;
}

export const STUDIO_HOST_REGISTRY: Readonly<Record<StudioHostId, StudioHostDescriptor>> = {
  codex: {
    id: "codex",
    displayName: "OpenAI Codex",
    isPrimaryHost: true,
    globalRelativeSegments: [".codex", "skills"],
    projectRelativeSegments: [".agents", "skills"],
  },
  claude: {
    id: "claude",
    displayName: "Anthropic Claude Code",
    isPrimaryHost: true,
    globalRelativeSegments: [".claude", "skills"],
    projectRelativeSegments: [".claude", "skills"],
  },
  antigravity: {
    id: "antigravity",
    displayName: "Google Antigravity",
    isPrimaryHost: true,
    globalRelativeSegments: [".gemini", "config", "skills"],
    projectRelativeSegments: [".agents", "skills"],
  },
  agents: {
    id: "agents",
    displayName: "Shared Agents (~/.agents/skills)",
    isPrimaryHost: false,
    globalRelativeSegments: [".agents", "skills"],
    projectRelativeSegments: [".agents", "skills"],
  },
};

export function listStudioHosts(): StudioHostDescriptor[] {
  return STUDIO_HOST_IDS.map((id) => STUDIO_HOST_REGISTRY[id]);
}

/**
 * Non-intrusive read-only check for whether each supported AI host's config home exists on disk (`FR-011`).
 * Never disables configuration when undetected; surfaces a gentle plain-Chinese hint instead.
 */
export function detectInstalledStudioHosts(homeDir: string): DetectedStudioHostDescriptor[] {
  const resolvedHome = path.resolve(homeDir);
  return STUDIO_HOST_IDS.map((id) => {
    const desc = STUDIO_HOST_REGISTRY[id];
    if (!desc.isPrimaryHost) {
      return {
        ...desc,
        detectedOnMachine: true,
        statusHint: null,
      };
    }
    const topSegment = desc.globalRelativeSegments[0] ?? "";
    const hostHomePath = topSegment ? path.join(resolvedHome, topSegment) : resolvedHome;
    const detected = fs.existsSync(hostHomePath);
    return {
      ...desc,
      detectedOnMachine: detected,
      statusHint: detected ? null : "暂未检测到此工具（仍可提前配置）",
    };
  });
}

export function getStudioHostDescriptor(hostId: StudioHostId): StudioHostDescriptor {
  return STUDIO_HOST_REGISTRY[hostId];
}

export function resolveHostSkillsDir(hostId: StudioHostId, ctx: HostPathResolutionContext): string {
  const descriptor = STUDIO_HOST_REGISTRY[hostId];
  if (ctx.scope === "project") {
    if (!ctx.projectDir || ctx.projectDir.trim().length === 0) {
      throw new StudioError("INVALID_ARGUMENT", "项目级作用域 (project) 必须提供有效的 projectDir");
    }
    return path.join(path.resolve(ctx.projectDir), ...descriptor.projectRelativeSegments);
  }
  if (!ctx.homeDir || ctx.homeDir.trim().length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "全局作用域 (global) 必须提供有效的 homeDir");
  }
  return path.join(path.resolve(ctx.homeDir), ...descriptor.globalRelativeSegments);
}

/**
 * Compute all registered hosts that map to the exact same physical directory under `ctx`.
 */
export function getAllHostsSharingPhysicalDir(
  normalizedTargetDir: string,
  ctx: HostPathResolutionContext,
): StudioHostId[] {
  const sharing: StudioHostId[] = [];
  for (const hostId of STUDIO_HOST_IDS) {
    const candidateNormalized = normalizeRealPath(resolveHostSkillsDir(hostId, ctx));
    if (candidateNormalized === normalizedTargetDir) {
      sharing.push(hostId);
    }
  }
  return sharing;
}

/**
 * Deduplicate requested hosts by physical directory so shared paths (e.g. `<project>/.agents/skills`
 * shared by `codex`, `antigravity`, and `agents`) are written/scanned once while reporting all
 * `sharedHosts` affected.
 */
export function resolveDeduplicatedHostDirs(
  requestedHosts: readonly StudioHostId[],
  ctx: HostPathResolutionContext,
): DeduplicatedHostDirectory[] {
  const byNormalized = new Map<string, DeduplicatedHostDirectory>();
  const normalizedProjectPath =
    ctx.scope === "project" && ctx.projectDir ? normalizeRealPath(ctx.projectDir) : null;

  for (const hostId of requestedHosts) {
    const targetDir = resolveHostSkillsDir(hostId, ctx);
    const normalizedTargetDir = normalizeRealPath(targetDir);
    const existing = byNormalized.get(normalizedTargetDir);
    if (existing) {
      if (!existing.requestedHosts.includes(hostId)) {
        existing.requestedHosts.push(hostId);
      }
      continue;
    }

    const sharedHosts = getAllHostsSharingPhysicalDir(normalizedTargetDir, ctx);
    byNormalized.set(normalizedTargetDir, {
      primaryHostId: hostId,
      requestedHosts: [hostId],
      sharedHosts,
      scope: ctx.scope,
      projectId: ctx.projectId ?? null,
      projectPath: normalizedProjectPath,
      targetDir,
      normalizedTargetDir,
    });
  }

  return [...byNormalized.values()];
}

/**
 * Known global precedence shadowing rule (ADR-0005 / Constitution III):
 * Google Antigravity loads `~/.gemini/config/skills/<skillName>` at higher priority than
 * `~/.agents/skills/<skillName>`, shadowing same-name entries in `agents` global directory.
 */
export function evaluateGlobalHostShadowing(
  hostId: StudioHostId,
  scope: StudioHostScope,
  skillName: string,
  globalInstalledSkillsByHost: ReadonlyMap<StudioHostId, ReadonlySet<string>>,
): { shadowed: boolean; shadowedByHostId: StudioHostId | null } {
  if (scope === "global" && hostId === "agents") {
    const antigravitySkills = globalInstalledSkillsByHost.get("antigravity");
    if (antigravitySkills?.has(skillName)) {
      return { shadowed: true, shadowedByHostId: "antigravity" };
    }
  }
  return { shadowed: false, shadowedByHostId: null };
}
