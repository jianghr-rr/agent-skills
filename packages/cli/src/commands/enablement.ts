import path from "node:path";
import {
  executeEnablement,
  listRegisteredProjects,
  planEnablement,
  registerProject,
  type StudioEngineContext,
  unregisterProject,
} from "@skill-studio/engine";
import {
  AssetIdSchema,
  HostIdSchema,
  HostScopeSchema,
  STUDIO_HOST_IDS,
  StudioError,
  type StudioHostId,
  type StudioHostScope,
} from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export function handleProjectCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  _flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  const sub = args[0];
  const cwd = execEnv.cwd ?? process.cwd();

  if (!sub || sub === "list") {
    const projects = listRegisteredProjects(ctx);
    const table = formatHumanTable(
      ["PROJECT_ID", "NAME", "ROOT_PATH"],
      projects.map((p) => [p.projectId, p.displayName, p.rootPath]),
    );
    return {
      command: "project list",
      data: { projects },
      humanText: table,
    };
  }

  if (sub === "register") {
    let dir: string | undefined;
    let name: string | undefined;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--name") {
        const next = args[++i];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--name` 缺少项目显示名称");
        name = next;
        continue;
      }
      if (token.startsWith("--name=")) {
        name = token.slice("--name=".length);
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `project register 不支持参数: "${token}"`);
      }
      if (!dir) {
        dir = path.resolve(cwd, token);
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `project register 仅接受单个目录路径: "${token}"`);
    }

    if (!dir) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio project register <dir> [--name <display-name>]",
      );
    }

    const project = registerProject(ctx, {
      dir,
      ...(name ? { name } : {}),
    });

    return {
      command: "project register",
      data: { project },
      humanText: `已登记项目 ${project.projectId}: "${project.displayName}" (${project.rootPath})`,
    };
  }

  if (sub === "unregister") {
    const rawTarget = args[1];
    if (!rawTarget || rawTarget.startsWith("-") || args.length > 2) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio project unregister <project-id|dir>",
      );
    }
    const candidate = rawTarget.startsWith("prj_") ? rawTarget : path.resolve(cwd, rawTarget);
    const removed = unregisterProject(ctx, candidate);
    return {
      command: "project unregister",
      data: { removed },
      humanText: `已移除项目登记: ${rawTarget}`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 project 子命令: "${sub}"（支持 list | register | unregister）`,
  );
}

function runEnableOrDisableCommand(
  action: "enable" | "disable",
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  const cwd = execEnv.cwd ?? process.cwd();
  let rawAssetId: string | undefined;
  const targets: StudioHostId[] = [];
  let allTargets = false;
  let explicitScope: StudioHostScope | undefined;
  let projectDir: string | undefined;
  let mode: "stable" | "dev" = "stable";
  let allowSwitchConflict = false;

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;

    if (token === "--all-targets") {
      allTargets = true;
      continue;
    }
    if (token === "--switch-conflict" && action === "enable") {
      allowSwitchConflict = true;
      continue;
    }
    if (token === "--target") {
      const next = args[++i];
      if (!next || next.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", "`--target` 必须指定宿主列表");
      }
      for (const raw of next
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)) {
        targets.push(HostIdSchema.parse(raw));
      }
      continue;
    }
    if (token.startsWith("--target=")) {
      for (const raw of token
        .slice("--target=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)) {
        targets.push(HostIdSchema.parse(raw));
      }
      continue;
    }
    if (token === "--scope") {
      const next = args[++i];
      if (!next) throw new StudioError("INVALID_ARGUMENT", "`--scope` 必须为 global 或 project");
      explicitScope = HostScopeSchema.parse(next);
      continue;
    }
    if (token.startsWith("--scope=")) {
      explicitScope = HostScopeSchema.parse(token.slice("--scope=".length));
      continue;
    }
    if (token === "--project") {
      const next = args[++i];
      if (!next || next.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", "`--project` 必须指定项目目录路径");
      }
      projectDir = path.resolve(cwd, next);
      continue;
    }
    if (token.startsWith("--project=")) {
      projectDir = path.resolve(cwd, token.slice("--project=".length));
      continue;
    }
    if (token === "--mode" && action === "enable") {
      const next = args[++i];
      if (next !== "stable" && next !== "dev") {
        throw new StudioError("INVALID_ARGUMENT", "`--mode` 仅支持 stable 或 dev");
      }
      mode = next;
      continue;
    }
    if (token.startsWith("--mode=") && action === "enable") {
      const val = token.slice("--mode=".length);
      if (val !== "stable" && val !== "dev") {
        throw new StudioError("INVALID_ARGUMENT", "`--mode` 仅支持 stable 或 dev");
      }
      mode = val;
      continue;
    }
    if (token.startsWith("-")) {
      throw new StudioError("INVALID_ARGUMENT", `${action} 不支持参数: "${token}"`);
    }
    if (!rawAssetId) {
      rawAssetId = token;
      continue;
    }
    throw new StudioError("INVALID_ARGUMENT", `${action} 仅接受单个 <asset-id>: "${token}"`);
  }

  if (!rawAssetId) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `用法: skill-studio ${action} <asset-id> [--target <hosts> | --all-targets] [--scope <global|project>] [--project <dir>]`,
    );
  }

  const assetId = AssetIdSchema.parse(rawAssetId);
  const effectiveTargets: readonly StudioHostId[] = allTargets ? STUDIO_HOST_IDS : targets;
  if (effectiveTargets.length === 0) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `${action} 必须通过 \`--target <hosts>\` 或 \`--all-targets\` 指定目标宿主`,
    );
  }

  if (explicitScope === "global" && projectDir) {
    throw new StudioError("INVALID_ARGUMENT", "`--scope global` 不得同时指定 `--project`");
  }
  const scope: StudioHostScope = explicitScope ?? (projectDir ? "project" : "global");

  const plan = planEnablement(ctx, {
    action,
    assetId,
    targets: effectiveTargets,
    scope,
    ...(projectDir ? { projectDir } : {}),
    mode,
    allowSwitchConflict,
  });

  const result = executeEnablement(ctx, {
    action,
    assetId,
    targets: effectiveTargets,
    scope,
    ...(projectDir ? { projectDir } : {}),
    mode,
    allowSwitchConflict,
    planDigest: plan.planDigest,
  });

  const opText = (op: string): string => {
    if (op === "create-symlink") return "开启使用";
    if (op === "switch-managed-symlink") return "切换为当前版本";
    if (op === "remove-symlink") return "关闭使用";
    if (op === "noop-already-enabled") return "已开启（无需重复设置）";
    if (op === "noop-not-enabled") return "原本未开启（无需操作）";
    return "存在同名占用";
  };

  const table = formatHumanTable(
    ["适用工具", "范围", "动作", "目录位置"],
    plan.items.map((item) => [
      item.sharedHosts.length > 1
        ? `${item.sharedHosts.join("+")}（共用目录）`
        : item.primaryHostId,
      item.scope === "global" ? "全局" : "项目",
      opText(item.operation),
      item.installPath,
    ]),
  );

  return {
    command: action,
    data: result,
    warnings: plan.warnings,
    humanText: flags.dryRun
      ? `${action === "enable" ? "开启" : "关闭"}技能预览（${plan.skillName}）：\n${table}`
      : `已${action === "enable" ? "开启" : "关闭"}技能 "${plan.skillName}"（共更新 ${result.changedInstallPaths.length} 处目录）：\n${table}`,
  };
}

export function handleEnableCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  return runEnableOrDisableCommand("enable", ctx, args, flags, execEnv);
}

export function handleDisableCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  return runEnableOrDisableCommand("disable", ctx, args, flags, execEnv);
}
