export const REPO_NAME = "agent-skills";

export const DEFAULT_INSTALL_TARGETS = ["codex", "claude"] as const;

export const OPTIONAL_INSTALL_TARGETS = ["agents"] as const;

export type InstallTarget =
  (typeof DEFAULT_INSTALL_TARGETS)[number] | (typeof OPTIONAL_INSTALL_TARGETS)[number];
