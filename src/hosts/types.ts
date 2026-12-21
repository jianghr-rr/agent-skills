export const DEFAULT_INSTALL_TARGETS = ["codex", "claude"] as const;

export const PRIMARY_HOST_TARGETS = ["codex", "claude", "antigravity"] as const;

export const OPTIONAL_INSTALL_TARGETS = ["antigravity", "agents"] as const;

export const ALL_INSTALL_TARGETS = ["codex", "claude", "antigravity", "agents"] as const;

export type HostId = (typeof ALL_INSTALL_TARGETS)[number];

export type InstallTarget = HostId;

export const INSTALL_SCOPES = ["global", "project"] as const;

export type InstallScope = (typeof INSTALL_SCOPES)[number];

export const HOST_GLOBAL_RELATIVE_SEGMENTS: Readonly<Record<HostId, readonly string[]>> = {
  codex: [".codex", "skills"],
  claude: [".claude", "skills"],
  antigravity: [".gemini", "config", "skills"],
  agents: [".agents", "skills"],
};

export const HOST_PROJECT_RELATIVE_SEGMENTS: Readonly<Record<HostId, readonly string[]>> = {
  codex: [".agents", "skills"],
  claude: [".claude", "skills"],
  antigravity: [".agents", "skills"],
  agents: [".agents", "skills"],
};

export interface HostCapabilities {
  readonly openSpec: true;
  readonly supportsSymlink: boolean | "unverified";
  readonly supportsProjectScope: boolean;
  readonly supportsDisableModelInvocation: boolean | "unverified";
  readonly supportsOpenAiYaml: boolean;
  readonly supportsSkillsJsonManifest: boolean;
  readonly invocationPrefix: "$" | "/" | "neutral";
}

export interface TargetResolutionContext {
  homeDir: string;
  scope: InstallScope;
  projectDir?: string;
}

export interface HostAdapter {
  readonly id: HostId;
  readonly displayName: string;
  readonly isPrimaryHost: boolean;
  readonly isDefaultTarget: boolean;
  readonly globalRelativeSegments: readonly string[];
  readonly projectRelativeSegments: readonly string[];
  readonly capabilities: HostCapabilities;
  resolveSkillsDir(ctx: TargetResolutionContext): string;
}

export interface ResolvedTargetDirectory {
  target: HostId;
  sharedTargets: HostId[];
  dir: string;
  normalizedDir: string;
}
