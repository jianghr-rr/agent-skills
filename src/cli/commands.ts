import fs from "node:fs";
import path from "node:path";
import { listSkillDirNames } from "../core/discovery.js";
import { resolveTargetSkillsDir, resolveUniqueTargetDirs } from "../hosts/registry.js";
import {
  ALL_INSTALL_TARGETS,
  DEFAULT_INSTALL_TARGETS,
  type InstallScope,
  type InstallTarget,
  PRIMARY_HOST_TARGETS,
  type TargetResolutionContext,
} from "../hosts/types.js";
import { formatFrontmatter, parseFrontmatter } from "../lib/frontmatter.js";
import {
  createRepoContext,
  getEvalsDir,
  getSkillsDir,
  isSameOrInsidePath,
  type RepoContext,
} from "../lib/paths.js";
import { inspectTargetEntry, type TargetEntryState } from "../lib/symlink.js";
import {
  installScopeSchema,
  installTargetSchema,
  skillFrontmatterSchema,
  skillNameSchema,
} from "../schemas/skill.js";
import {
  type ValidateResult,
  type ValidationIssue,
  validateSkillRepository,
} from "../validators/skill-validator.js";

export const DOCTOR_DEFAULT_TARGETS: readonly InstallTarget[] = [...ALL_INSTALL_TARGETS];

export function parseTargets(rawTargets?: string[]): InstallTarget[] {
  if (!rawTargets || rawTargets.length === 0) {
    return [...DEFAULT_INSTALL_TARGETS];
  }
  const unique = new Set<InstallTarget>();
  for (const raw of rawTargets) {
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const parsed = installTargetSchema.safeParse(trimmed);
      if (!parsed.success) {
        throw new Error(
          `不支持的安装目标: "${trimmed}"（可选值：${ALL_INSTALL_TARGETS.join(", ")}）`,
        );
      }
      unique.add(parsed.data);
    }
  }
  if (unique.size === 0) {
    throw new Error(`至少需要指定一个安装目标（${ALL_INSTALL_TARGETS.join(", ")}）`);
  }
  return [...unique];
}

export function parseScope(rawScope?: string): InstallScope {
  if (rawScope === undefined) {
    return "global";
  }
  const parsed = installScopeSchema.safeParse(rawScope.trim());
  if (!parsed.success) {
    throw new Error(`不支持的作用域: "${rawScope}"（可选值：global, project）`);
  }
  return parsed.data;
}

export interface ResolveTargetsOptions {
  rawTargets?: string[];
  allTargets?: boolean;
  defaultTargets?: readonly InstallTarget[];
}

export function resolveCommandTargets(options: ResolveTargetsOptions = {}): InstallTarget[] {
  const hasExplicitTargets = Boolean(options.rawTargets && options.rawTargets.length > 0);
  if (options.allTargets && hasExplicitTargets) {
    throw new Error("不能同时指定 --target 与 --all-targets");
  }
  if (options.allTargets) {
    return [...PRIMARY_HOST_TARGETS];
  }
  if (hasExplicitTargets) {
    return parseTargets(options.rawTargets);
  }
  return [...(options.defaultTargets ?? DEFAULT_INSTALL_TARGETS)];
}

export interface ScopeOptions {
  scope?: InstallScope;
  projectDir?: string;
}

function resolveScopeContext(
  ctx: RepoContext,
  options: ScopeOptions & { allowManagementRepo: boolean },
): TargetResolutionContext {
  const scope = options.scope ?? "global";
  const explicitProjectDir = options.projectDir ?? ctx.projectDir;

  if (scope === "global") {
    if (explicitProjectDir !== undefined) {
      throw new Error("--project 仅适用于 --scope project，不能与 --scope global 同时使用");
    }
    return { homeDir: ctx.homeDir, scope: "global" };
  }

  const effectiveProjectDir = path.resolve(explicitProjectDir ?? process.cwd());
  if (!fs.existsSync(effectiveProjectDir) || !fs.statSync(effectiveProjectDir).isDirectory()) {
    throw new Error(`项目目录不存在或不是有效目录: "${effectiveProjectDir}"`);
  }

  if (!options.allowManagementRepo && isSameOrInsidePath(effectiveProjectDir, ctx.repoRoot)) {
    throw new Error(
      `禁止对管理仓库自身执行项目级安装/卸载，以免污染开发专用 .agents/skills/ 目录: "${effectiveProjectDir}"`,
    );
  }

  return {
    homeDir: ctx.homeDir,
    scope: "project",
    projectDir: effectiveProjectDir,
  };
}

function resolveOptionTargets(
  options: { targets?: InstallTarget[]; allTargets?: boolean },
  defaultTargets: readonly InstallTarget[],
): InstallTarget[] {
  if (options.allTargets && options.targets && options.targets.length > 0) {
    throw new Error("不能同时指定 targets 与 allTargets");
  }
  if (options.allTargets) {
    return [...PRIMARY_HOST_TARGETS];
  }
  return options.targets ?? [...defaultTargets];
}

function assertValidSkillName(name: string): string {
  const parsed = skillNameSchema.safeParse(name);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.message ?? "非法 Skill 名称";
    throw new Error(`${issue}: "${name}"`);
  }
  return parsed.data;
}

export interface CreateSkillOptions extends Partial<RepoContext> {
  name: string;
  description?: string;
  userInvoked?: boolean;
  dryRun?: boolean;
}

export interface CreateSkillResult {
  name: string;
  dryRun: boolean;
  userInvoked: boolean;
  plannedPaths: string[];
}

export function createSkill(options: CreateSkillOptions): CreateSkillResult {
  const ctx = createRepoContext(options);
  const name = assertValidSkillName(options.name);
  const userInvoked = options.userInvoked ?? false;
  const dryRun = options.dryRun ?? false;
  const description =
    options.description?.trim() ||
    (userInvoked
      ? `Execute the ${name} workflow manually.`
      : `Handles ${name} tasks. Use when the user asks for ${name}.`);

  const skillDir = path.join(getSkillsDir(ctx.repoRoot), name);
  const evalDir = path.join(getEvalsDir(ctx.repoRoot), name);

  if (fs.existsSync(skillDir)) {
    throw new Error(`Skill "${name}" 已存在于 ${path.relative(ctx.repoRoot, skillDir)}，拒绝覆盖`);
  }

  const frontmatter: Record<string, unknown> = {
    name,
    description,
    license: "MIT",
    ...(userInvoked ? { "disable-model-invocation": true } : {}),
    metadata: {
      version: "0.1.0",
      status: "draft",
    },
  };

  const skillMdContent = formatFrontmatter(
    frontmatter,
    `# ${name}

## 目标与适用边界

TODO：简述该 Skill 解决什么通用问题，以及明确不处理哪些场景。

## 工作流

1. 收集并校验输入参数。
2. 确定性操作优先调用 \`scripts/\` 下的自包含 ESM \`.mjs\` 脚本。
3. 需要深入规范时再按需读取 \`references/\` 下文档。
`,
  );

  const packageJsonContent = `${JSON.stringify(
    {
      name: `@local-skill/${name}`,
      version: "0.1.0",
      private: true,
      description,
    },
    null,
    2,
  )}\n`;

  const openAiYamlContent = userInvoked
    ? `interface:\n  display_name: "${name}"\n  short_description: "${description.replaceAll('"', '\\"')}"\npolicy:\n  allow_implicit_invocation: false\n`
    : `interface:\n  display_name: "${name}"\n  short_description: "${description.replaceAll('"', '\\"')}"\n`;

  const evalsJsonContent = `${JSON.stringify(
    {
      skill: name,
      version: "0.1.0",
      cases: [
        {
          id: "should-trigger-basic",
          type: "positive",
          prompt: `请使用 ${name} 完成相关任务`,
          expectedTrigger: true,
        },
        {
          id: "should-not-trigger-unrelated",
          type: "negative",
          prompt: "帮我解释一下 HTTP 状态码 404 的含义",
          expectedTrigger: false,
        },
      ],
    },
    null,
    2,
  )}\n`;

  const plannedPaths = [
    path.join("skills", name, "SKILL.md"),
    path.join("skills", name, "package.json"),
    path.join("skills", name, "agents", "openai.yaml"),
    path.join("skills", name, "references", ".gitkeep"),
    path.join("skills", name, "scripts", ".gitkeep"),
    path.join("skills", name, "assets", ".gitkeep"),
    path.join("evals", name, "evals.json"),
  ];

  if (!dryRun) {
    fs.mkdirSync(path.join(skillDir, "agents"), { recursive: true });
    fs.mkdirSync(path.join(skillDir, "references"), { recursive: true });
    fs.mkdirSync(path.join(skillDir, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(skillDir, "assets"), { recursive: true });
    fs.mkdirSync(evalDir, { recursive: true });

    fs.writeFileSync(path.join(skillDir, "SKILL.md"), skillMdContent, "utf8");
    fs.writeFileSync(path.join(skillDir, "package.json"), packageJsonContent, "utf8");
    fs.writeFileSync(path.join(skillDir, "agents", "openai.yaml"), openAiYamlContent, "utf8");
    fs.writeFileSync(path.join(skillDir, "references", ".gitkeep"), "", "utf8");
    fs.writeFileSync(path.join(skillDir, "scripts", ".gitkeep"), "", "utf8");
    fs.writeFileSync(path.join(skillDir, "assets", ".gitkeep"), "", "utf8");
    if (!fs.existsSync(path.join(evalDir, "evals.json"))) {
      fs.writeFileSync(path.join(evalDir, "evals.json"), evalsJsonContent, "utf8");
    }
  }

  return { name, dryRun, userInvoked, plannedPaths };
}

export interface ListSkillItem {
  name: string;
  version: string;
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
      invocation,
      targets: targetStatuses,
      ...(parseError ? { parseError } : {}),
    };
  });
}

export type InstallActionStatus = "linked" | "would-link" | "already-linked" | "conflict";

export interface InstallAction {
  skill: string;
  target: InstallTarget;
  sharedTargets: InstallTarget[];
  status: InstallActionStatus;
  entryPath: string;
  sourcePath: string;
  reason?: string;
}

export interface InstallSkillsOptions extends Partial<RepoContext>, ScopeOptions {
  names?: string[];
  all?: boolean;
  targets?: InstallTarget[];
  allTargets?: boolean;
  dryRun?: boolean;
}

export interface InstallSkillsResult {
  scope: InstallScope;
  dryRun: boolean;
  actions: InstallAction[];
  hasConflicts: boolean;
}

function resolveRequestedSkills(
  repoRoot: string,
  names: string[] | undefined,
  all: boolean | undefined,
): string[] {
  const available = listSkillDirNames(repoRoot);
  if (all) {
    return available;
  }
  if (!names || names.length === 0) {
    throw new Error("请指定要操作的 Skill 名称，或使用 --all");
  }
  const unique = new Set<string>();
  for (const raw of names) {
    const valid = assertValidSkillName(raw);
    const skillMdPath = path.join(getSkillsDir(repoRoot), valid, "SKILL.md");
    if (!fs.existsSync(skillMdPath)) {
      throw new Error(`未在 skills/ 中找到 Skill "${valid}"（仅允许管理 skills/ 下的对外产品）`);
    }
    unique.add(valid);
  }
  return [...unique];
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
  const skillNames = resolveRequestedSkills(ctx.repoRoot, options.names, options.all);
  const actions: InstallAction[] = [];
  let hasConflicts = false;

  for (const skill of skillNames) {
    const sourcePath = path.join(getSkillsDir(ctx.repoRoot), skill);
    for (const resolvedTarget of uniqueTargetDirs) {
      const inspection = inspectTargetEntry(resolvedTarget.dir, skill, ctx.repoRoot);

      if (inspection.state === "linked-managed") {
        actions.push({
          skill,
          target: resolvedTarget.target,
          sharedTargets: resolvedTarget.sharedTargets,
          status: "already-linked",
          entryPath: inspection.entryPath,
          sourcePath,
        });
        continue;
      }

      if (inspection.state !== "missing") {
        hasConflicts = true;
        actions.push({
          skill,
          target: resolvedTarget.target,
          sharedTargets: resolvedTarget.sharedTargets,
          status: "conflict",
          entryPath: inspection.entryPath,
          sourcePath,
          reason:
            inspection.state === "conflict-file"
              ? `已存在非软链接${inspection.entryKind === "directory" ? "目录" : "文件"}，禁止覆盖`
              : inspection.state === "conflict-symlink"
                ? `已存在指向外部路径的软链接 (${inspection.rawLinkTarget ?? "unknown"})，禁止覆盖`
                : `已存在失效软链接 (${inspection.rawLinkTarget ?? "unknown"})，请先执行 doctor 排查`,
        });
        continue;
      }

      if (!dryRun) {
        fs.mkdirSync(resolvedTarget.dir, { recursive: true });
        fs.symlinkSync(sourcePath, inspection.entryPath, "dir");
      }

      actions.push({
        skill,
        target: resolvedTarget.target,
        sharedTargets: resolvedTarget.sharedTargets,
        status: dryRun ? "would-link" : "linked",
        entryPath: inspection.entryPath,
        sourcePath,
      });
    }
  }

  return { scope: scopeCtx.scope, dryRun, actions, hasConflicts };
}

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

export type { ValidationIssue };

export interface ValidateSkillsOptions extends Partial<RepoContext> {
  names?: string[];
}

export type ValidateSkillsResult = ValidateResult;

export function validateSkills(options: ValidateSkillsOptions = {}): ValidateSkillsResult {
  const ctx = createRepoContext(options);
  return validateSkillRepository({
    repoRoot: ctx.repoRoot,
    names: options.names,
  });
}

export interface DoctorEntry {
  target: InstallTarget;
  sharedTargets: InstallTarget[];
  name: string;
  state: TargetEntryState;
  entryPath: string;
  rawLinkTarget?: string;
}

export interface CrossTargetIssue {
  name: string;
  kind: "duplicate-copy" | "shape-mismatch";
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
}

export interface DoctorOptions extends Partial<RepoContext>, ScopeOptions {
  targets?: InstallTarget[];
  allTargets?: boolean;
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
  }

  crossTargetIssues.sort((a, b) => a.name.localeCompare(b.name));

  return {
    scope: scopeCtx.scope,
    targets,
    entries,
    summary: {
      linkedManaged: entries.filter((item) => item.state === "linked-managed").length,
      staleManaged: entries.filter((item) => item.state === "stale-managed").length,
      brokenExternal: entries.filter((item) => item.state === "broken-external").length,
      externalSymlinks: entries.filter((item) => item.state === "conflict-symlink").length,
      realDirs: entries.filter((item) => item.state === "conflict-file").length,
    },
    crossTargetIssues,
  };
}
