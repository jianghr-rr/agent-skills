export const REPO_NAME = "agent-skills";

export {
  getHostAdapter,
  HOST_ADAPTERS,
  listHostAdapters,
  resolveTargetSkillsDir,
  resolveUniqueTargetDirs,
} from "./hosts/registry.js";
export {
  ALL_INSTALL_TARGETS,
  DEFAULT_INSTALL_TARGETS,
  type HostAdapter,
  type HostCapabilities,
  type HostId,
  INSTALL_SCOPES,
  type InstallScope,
  type InstallTarget,
  OPTIONAL_INSTALL_TARGETS,
  PRIMARY_HOST_TARGETS,
  type ResolvedTargetDirectory,
  type TargetResolutionContext,
} from "./hosts/types.js";
export { SKILL_KINDS, type SkillKind } from "./schemas/skill.js";
