import fs from "node:fs";
import path from "node:path";
import { listSkillDirNames } from "../core/discovery.js";
import { resolveTargetSkillsDir } from "../hosts/registry.js";
import { DEFAULT_INSTALL_TARGETS, type InstallTarget } from "../hosts/types.js";
import { parseFrontmatter } from "../lib/frontmatter.js";
import { createRepoContext, getSkillsDir, type RepoContext } from "../lib/paths.js";
import { inspectTargetEntry, type TargetEntryState } from "../lib/symlink.js";
import { type SkillKind, skillFrontmatterSchema, skillKindSchema } from "../schemas/skill.js";
import { resolveOptionTargets, resolveScopeContext, type ScopeOptions } from "./options.js";

export interface ListSkillItem {
  name: string;
  version: string;
  kind: SkillKind;
  invocation: "model-invoked" | "user-invoked" | "unknown";
  targets: Record<string, TargetEntryState>;
  parseError?: string;
}

export interface ListSkillsOptions extends Partial<RepoContext>, ScopeOptions {
  targets?: InstallTarget[];
  allTargets?: boolean;
}

export function listSkills(options: ListSkillsOptions = {}): ListSkillItem[] {
  const ctx = createRepoContext(options);
  const targets = resolveOptionTargets(options, DEFAULT_INSTALL_TARGETS);
  const scopeCtx = resolveScopeContext(ctx, {
    scope: options.scope,
    projectDir: options.projectDir,
    allowManagementRepo: true,
  });
  const skillsDir = getSkillsDir(ctx.repoRoot);

  return listSkillDirNames(ctx.repoRoot).map((name) => {
    const skillDir = path.join(skillsDir, name);
    let version = "unknown";
    let kind: SkillKind = "guidance";
    let invocation: ListSkillItem["invocation"] = "unknown";
    let parseError: string | undefined;

    try {
      const skillMd = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8");
      const { data } = parseFrontmatter(skillMd);
      const parsed = skillFrontmatterSchema.safeParse(data);
      if (parsed.success) {
        invocation = parsed.data["disable-model-invocation"] ? "user-invoked" : "model-invoked";
        const metaVersion = parsed.data.metadata?.version;
        if (typeof metaVersion === "string") {
          version = metaVersion;
        }
        const parsedKind = skillKindSchema.safeParse(parsed.data.metadata?.kind);
        if (parsedKind.success) {
          kind = parsedKind.data;
        }
      } else {
        parseError = parsed.error.issues[0]?.message;
      }
    } catch (error) {
      parseError = error instanceof Error ? error.message : String(error);
    }

    const pkgPath = path.join(skillDir, "package.json");
    if (version === "unknown" && fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: unknown };
        if (typeof pkg.version === "string") {
          version = pkg.version;
        }
      } catch {
        // Keep unknown when package.json is invalid
      }
    }

    const targetStatuses: Record<string, TargetEntryState> = {};
    for (const target of targets) {
      targetStatuses[target] = inspectTargetEntry(
        resolveTargetSkillsDir(target, scopeCtx),
        name,
        ctx.repoRoot,
      ).state;
    }

    return {
      name,
      version,
      kind,
      invocation,
      targets: targetStatuses,
      ...(parseError ? { parseError } : {}),
    };
  });
}
