import fs from "node:fs";
import path from "node:path";
import { StudioError } from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { execFileSafe } from "../lib/exec.js";
import { isSameOrInsidePath, normalizeRealPath } from "../lib/fs-atomic.js";
import { computePlanDigest } from "../lib/tree-hash.js";

export type SpecKitRunnerKind = "project-wrapper" | "specify-cli" | "uvx" | "missing";

export interface SpecKitRunnerInfo {
  readonly kind: SpecKitRunnerKind;
  readonly command: string | null;
  readonly prefixArgs: readonly string[];
  readonly label: string;
}

export interface ProjectSpecKitStatus {
  readonly projectDir: string;
  readonly configured: boolean;
  readonly hasSpecifyDir: boolean;
  readonly hasProjectWrapper: boolean;
  readonly codexAntigravitySkillCount: number;
  readonly claudeSkillCount: number;
  readonly runner: SpecKitRunnerInfo;
}

export interface SpecKitPlannedCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly display: string;
  readonly summary: string;
}

export interface ProjectSpecKitSetupPlan {
  readonly projectDir: string;
  readonly includeClaude: boolean;
  readonly alreadyConfigured: boolean;
  readonly canExecute: boolean;
  readonly blockReason: string | null;
  readonly runner: SpecKitRunnerInfo;
  readonly commands: readonly SpecKitPlannedCommand[];
  readonly notes: readonly string[];
  readonly planDigest: string;
}

export interface ProjectSpecKitSetupResult {
  readonly executed: boolean;
  readonly projectDir: string;
  readonly status: ProjectSpecKitStatus;
  readonly executedCommands: readonly string[];
}

export type SpecKitCommandRunner = (
  command: string,
  args: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number },
) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

function countSpeckitSkillsInDir(skillsDir: string): number {
  if (!fs.existsSync(skillsDir)) {
    return 0;
  }
  try {
    const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
    let count = 0;
    for (const entry of entries) {
      if (!entry.name.startsWith("speckit-")) {
        continue;
      }
      const skillMd = path.join(skillsDir, entry.name, "SKILL.md");
      if (fs.existsSync(skillMd)) {
        count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

function findExecutableOnPath(binaryName: string, env: NodeJS.ProcessEnv): string | null {
  const pathEnv = env.PATH ?? process.env.PATH ?? "";
  const extraMacDirs = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    path.join(env.HOME ?? process.env.HOME ?? "", ".local", "bin"),
  ];
  const dirs = [...pathEnv.split(path.delimiter).filter(Boolean), ...extraMacDirs];
  const seen = new Set<string>();
  for (const dir of dirs) {
    if (!dir || seen.has(dir)) {
      continue;
    }
    seen.add(dir);
    const candidate = path.join(dir, binaryName);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        return candidate;
      }
    } catch {
      // Not executable here
    }
  }
  return null;
}

function resolveSpecKitRunner(projectDir: string, env: NodeJS.ProcessEnv): SpecKitRunnerInfo {
  const wrapperPath = path.join(projectDir, "specifyw");
  try {
    fs.accessSync(wrapperPath, fs.constants.X_OK);
    if (fs.statSync(wrapperPath).isFile()) {
      return {
        kind: "project-wrapper",
        command: wrapperPath,
        prefixArgs: [],
        label: "项目内置 ./specifyw",
      };
    }
  } catch {
    // No project wrapper
  }

  const specifyBin = findExecutableOnPath("specify", env);
  if (specifyBin) {
    return {
      kind: "specify-cli",
      command: specifyBin,
      prefixArgs: [],
      label: `本机 specify CLI (${specifyBin})`,
    };
  }

  const uvxBin = findExecutableOnPath("uvx", env);
  if (uvxBin) {
    return {
      kind: "uvx",
      command: uvxBin,
      prefixArgs: ["--from", "git+https://github.com/github/spec-kit.git", "specify"],
      label: `uvx 免安装运行 (${uvxBin})`,
    };
  }

  return {
    kind: "missing",
    command: null,
    prefixArgs: [],
    label: "未检测到 specify 或 uvx",
  };
}

function assertSafeProjectDirForSpecKit(ctx: StudioEngineContext, rawProjectDir: string): string {
  const trimmed = rawProjectDir.trim();
  if (!trimmed) {
    throw new StudioError("INVALID_ARGUMENT", "请指定要配置 Spec Kit 的项目目录");
  }
  const normalized = normalizeRealPath(trimmed);
  if (!fs.existsSync(normalized) || !fs.statSync(normalized).isDirectory()) {
    throw new StudioError("NOT_FOUND", `目标项目目录不存在: "${normalized}"`);
  }

  const normHome = normalizeRealPath(ctx.homeDir);
  if (normalized === path.parse(normalized).root || normalized === normHome) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `安全拦截：禁止在用户主目录或系统根目录初始化 Spec Kit: "${normalized}"`,
    );
  }

  const activeLib = ctx.resolveEffectiveLibrary({ requireActive: false });
  if (activeLib && isSameOrInsidePath(normalized, normalizeRealPath(activeLib.rootPath))) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `安全拦截：禁止在个人技能库目录内初始化 Spec Kit（Spec Kit 仅适用于具体业务项目）: "${normalized}"`,
    );
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  const registeredLibs = store?.listLibraries() ?? [];
  for (const lib of registeredLibs) {
    if (isSameOrInsidePath(normalized, normalizeRealPath(lib.rootPath))) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `安全拦截：目标目录属于已登记个人技能库，禁止初始化 Spec Kit: "${normalized}"`,
      );
    }
  }

  return normalized;
}

/**
 * Pure read-only check of whether a business project has Spec Kit configured
 * (`.specify/`, `.agents/skills/speckit-*`, `.claude/skills/speckit-*`).
 */
export function inspectProjectSpecKit(
  ctx: StudioEngineContext,
  input: { projectDir: string },
): ProjectSpecKitStatus {
  const projectDir = normalizeRealPath(input.projectDir.trim());
  const hasSpecifyDir = fs.existsSync(path.join(projectDir, ".specify"));
  const hasProjectWrapper = fs.existsSync(path.join(projectDir, "specifyw"));
  const codexAntigravitySkillCount = countSpeckitSkillsInDir(
    path.join(projectDir, ".agents", "skills"),
  );
  const claudeSkillCount = countSpeckitSkillsInDir(path.join(projectDir, ".claude", "skills"));
  const runner = resolveSpecKitRunner(projectDir, ctx.env);

  return {
    projectDir,
    configured: hasSpecifyDir && (codexAntigravitySkillCount > 0 || claudeSkillCount > 0),
    hasSpecifyDir,
    hasProjectWrapper,
    codexAntigravitySkillCount,
    claudeSkillCount,
    runner,
  };
}

function formatCommandDisplay(command: string, args: readonly string[]): string {
  const base = path.basename(command);
  return [base, ...args].join(" ");
}

/**
 * Pure read-only setup plan preview for configuring Spec Kit in a business project.
 * Strictly follows ADR-0006 three-host coexistence: uses `codex` integration (shared natively
 * by OpenAI Codex & Google Antigravity via `.agents/skills/speckit-*`) and optional `claude`
 * integration (`.claude/skills/speckit-*`), NEVER `integration install agy --force`.
 */
export function planProjectSpecKitSetup(
  ctx: StudioEngineContext,
  input: { projectDir: string; includeClaude?: boolean },
): ProjectSpecKitSetupPlan {
  const projectDir = assertSafeProjectDirForSpecKit(ctx, input.projectDir);
  const includeClaude = input.includeClaude ?? true;
  const status = inspectProjectSpecKit(ctx, { projectDir });

  const commands: SpecKitPlannedCommand[] = [];
  const notes: string[] = [
    "仅写入当前业务项目目录内的 .specify/ 与项目级技能目录，绝不改动您的全局技能目录或个人技能库。",
    "Google Antigravity 与 OpenAI Codex 原生共享 .agents/skills/speckit-*，无需重复安装第三套副本。",
  ];

  let blockReason: string | null = null;
  if (status.runner.kind === "missing" || !status.runner.command) {
    blockReason =
      "未检测到本机 specify 或 uvx 命令。请先在终端安装 uv（brew install uv）或 specify-cli（uv tool install specify-cli --from git+https://github.com/github/spec-kit.git）后重试。";
  } else {
    const cmd = status.runner.command;
    const prefix = status.runner.prefixArgs;

    if (!status.hasSpecifyDir) {
      const initArgs = [
        ...prefix,
        "init",
        "--here",
        "--force",
        "--non-interactive",
        "--ignore-agent-tools",
        "--script",
        "sh",
        "--integration",
        "codex",
        "--integration-options=--skills",
      ];
      commands.push({
        command: cmd,
        args: initArgs,
        display: formatCommandDisplay(cmd, initArgs),
        summary: "初始化 .specify/ 与 Codex + Antigravity 共享的 .agents/skills/speckit-*",
      });
    } else if (status.codexAntigravitySkillCount === 0) {
      const codexArgs = [
        ...prefix,
        "integration",
        "install",
        "codex",
        "--script",
        "sh",
        "--integration-options=--skills",
      ];
      commands.push({
        command: cmd,
        args: codexArgs,
        display: formatCommandDisplay(cmd, codexArgs),
        summary: "补齐 Codex + Antigravity 共享的 .agents/skills/speckit-*",
      });
    }

    if (includeClaude && status.claudeSkillCount === 0) {
      const claudeArgs = [...prefix, "integration", "install", "claude", "--script", "sh"];
      commands.push({
        command: cmd,
        args: claudeArgs,
        display: formatCommandDisplay(cmd, claudeArgs),
        summary: "安装 Claude Code 专属的 .claude/skills/speckit-*",
      });
    }
  }

  const alreadyConfigured =
    status.hasSpecifyDir &&
    status.codexAntigravitySkillCount > 0 &&
    (!includeClaude || status.claudeSkillCount > 0);

  if (alreadyConfigured && !blockReason) {
    notes.push("该项目已完整配置所需的 Spec Kit 集成，无需重复执行。");
  }

  const canExecute = !blockReason && commands.length > 0;
  const planDigest = computePlanDigest({
    projectDir,
    includeClaude,
    runnerKind: status.runner.kind,
    commands: commands.map((c) => ({ command: c.command, args: c.args })),
  });

  return {
    projectDir,
    includeClaude,
    alreadyConfigured,
    canExecute,
    blockReason,
    runner: status.runner,
    commands,
    notes,
    planDigest,
  };
}

/**
 * Execute a previously previewed Spec Kit project setup plan after verifying `planDigest`.
 */
export async function executeProjectSpecKitSetup(
  ctx: StudioEngineContext,
  input: {
    projectDir: string;
    includeClaude?: boolean;
    planDigest: string;
    commandRunner?: SpecKitCommandRunner;
  },
): Promise<ProjectSpecKitSetupResult> {
  const plan = planProjectSpecKitSetup(ctx, {
    projectDir: input.projectDir,
    ...(input.includeClaude !== undefined ? { includeClaude: input.includeClaude } : {}),
  });

  if (plan.planDigest !== input.planDigest) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      "项目 Spec Kit 配置计划已发生变化，请重新预览后再确认执行",
    );
  }
  if (!plan.canExecute) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      plan.blockReason ?? "该项目无需执行额外的 Spec Kit 配置步骤",
    );
  }

  const runner: SpecKitCommandRunner =
    input.commandRunner ??
    (async (command, args, opts) => {
      return await execFileSafe(command, args, opts);
    });

  const executedCommands: string[] = [];
  for (const step of plan.commands) {
    const res = await runner(step.command, step.args, {
      cwd: plan.projectDir,
      env: { ...ctx.env, HOME: ctx.homeDir },
      timeoutMs: 120_000,
    });
    if (res.exitCode !== 0) {
      const detail = `${res.stderr}\n${res.stdout}`.trim().slice(0, 600);
      throw new StudioError(
        "INTERNAL_ERROR",
        `Spec Kit 配置命令执行失败（${step.display}，退出码 ${res.exitCode}）：${detail || "无错误输出"}`,
      );
    }
    executedCommands.push(step.display);
  }

  const finalStatus = inspectProjectSpecKit(ctx, { projectDir: plan.projectDir });
  const existingStore = ctx.getExistingSqliteStoreOrNull();
  if (existingStore) {
    const activeLib = ctx.resolveEffectiveLibrary({ requireActive: false });
    existingStore.appendOperationLog({
      libraryId: activeLib?.libraryId ?? null,
      operation: "project:executeSpecKitSetup",
      targetId: plan.projectDir,
      status: "ok",
      summary: `为项目 "${plan.projectDir}" 配置 Spec Kit（执行 ${executedCommands.length} 步）`,
      nowIso: new Date().toISOString(),
    });
  }

  return {
    executed: true,
    projectDir: plan.projectDir,
    status: finalStatus,
    executedCommands,
  };
}
