import path from "node:path";
import { normalizeRealPath } from "../lib/paths.js";
import {
  ALL_INSTALL_TARGETS,
  HOST_GLOBAL_RELATIVE_SEGMENTS,
  HOST_PROJECT_RELATIVE_SEGMENTS,
  type HostAdapter,
  type HostId,
  type ResolvedTargetDirectory,
  type TargetResolutionContext,
} from "./types.js";

function buildSkillsDir(
  segments: {
    globalRelativeSegments: readonly string[];
    projectRelativeSegments: readonly string[];
  },
  ctx: TargetResolutionContext,
): string {
  if (ctx.scope === "project") {
    if (!ctx.projectDir) {
      throw new Error("项目级作用域 (--scope project) 需要有效的 projectDir");
    }
    return path.join(path.resolve(ctx.projectDir), ...segments.projectRelativeSegments);
  }
  return path.join(path.resolve(ctx.homeDir), ...segments.globalRelativeSegments);
}

function createHostAdapter(config: Omit<HostAdapter, "resolveSkillsDir">): HostAdapter {
  return {
    ...config,
    resolveSkillsDir(ctx: TargetResolutionContext): string {
      return buildSkillsDir(config, ctx);
    },
  };
}

export const HOST_ADAPTERS: Readonly<Record<HostId, HostAdapter>> = {
  codex: createHostAdapter({
    id: "codex",
    displayName: "OpenAI Codex",
    isPrimaryHost: true,
    isDefaultTarget: true,
    globalRelativeSegments: HOST_GLOBAL_RELATIVE_SEGMENTS.codex,
    projectRelativeSegments: HOST_PROJECT_RELATIVE_SEGMENTS.codex,
    capabilities: {
      openSpec: true,
      supportsSymlink: true,
      supportsProjectScope: true,
      supportsDisableModelInvocation: false,
      supportsOpenAiYaml: true,
      supportsSkillsJsonManifest: false,
      invocationPrefix: "$",
    },
  }),
  claude: createHostAdapter({
    id: "claude",
    displayName: "Anthropic Claude Code",
    isPrimaryHost: true,
    isDefaultTarget: true,
    globalRelativeSegments: HOST_GLOBAL_RELATIVE_SEGMENTS.claude,
    projectRelativeSegments: HOST_PROJECT_RELATIVE_SEGMENTS.claude,
    capabilities: {
      openSpec: true,
      supportsSymlink: true,
      supportsProjectScope: true,
      supportsDisableModelInvocation: true,
      supportsOpenAiYaml: false,
      supportsSkillsJsonManifest: false,
      invocationPrefix: "/",
    },
  }),
  antigravity: createHostAdapter({
    id: "antigravity",
    displayName: "Google Antigravity",
    isPrimaryHost: true,
    isDefaultTarget: false,
    globalRelativeSegments: HOST_GLOBAL_RELATIVE_SEGMENTS.antigravity,
    projectRelativeSegments: HOST_PROJECT_RELATIVE_SEGMENTS.antigravity,
    capabilities: {
      openSpec: true,
      supportsSymlink: true,
      supportsProjectScope: true,
      supportsDisableModelInvocation: "unverified",
      supportsOpenAiYaml: false,
      supportsSkillsJsonManifest: true,
      invocationPrefix: "/",
    },
  }),
  agents: createHostAdapter({
    id: "agents",
    displayName: "Shared Agents Standard (~/.agents/skills)",
    isPrimaryHost: false,
    isDefaultTarget: false,
    globalRelativeSegments: HOST_GLOBAL_RELATIVE_SEGMENTS.agents,
    projectRelativeSegments: HOST_PROJECT_RELATIVE_SEGMENTS.agents,
    capabilities: {
      openSpec: true,
      supportsSymlink: true,
      supportsProjectScope: true,
      supportsDisableModelInvocation: "unverified",
      supportsOpenAiYaml: false,
      supportsSkillsJsonManifest: false,
      invocationPrefix: "neutral",
    },
  }),
};

export function getHostAdapter(id: HostId): HostAdapter {
  return HOST_ADAPTERS[id];
}

export function listHostAdapters(): HostAdapter[] {
  return ALL_INSTALL_TARGETS.map((id) => HOST_ADAPTERS[id]);
}

export function resolveTargetSkillsDir(target: HostId, ctx: TargetResolutionContext): string {
  return HOST_ADAPTERS[target].resolveSkillsDir(ctx);
}

/**
 * Resolve a list of requested targets into unique physical directories.
 * Prevents duplicate operations when multiple hosts share a directory (e.g. project-scope `.agents/skills`).
 */
export function resolveUniqueTargetDirs(
  targets: readonly HostId[],
  ctx: TargetResolutionContext,
): ResolvedTargetDirectory[] {
  const byNormalizedDir = new Map<string, ResolvedTargetDirectory>();

  for (const target of targets) {
    const dir = resolveTargetSkillsDir(target, ctx);
    const normalizedDir = normalizeRealPath(dir);
    const existing = byNormalizedDir.get(normalizedDir);
    if (existing) {
      if (!existing.sharedTargets.includes(target)) {
        existing.sharedTargets.push(target);
      }
      continue;
    }

    byNormalizedDir.set(normalizedDir, {
      target,
      sharedTargets: [target],
      dir,
      normalizedDir,
    });
  }

  return [...byNormalizedDir.values()];
}
