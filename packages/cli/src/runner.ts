import path from "node:path";
import { createStudioEngineContext, type StudioEngineContext } from "@skill-studio/engine";
import {
  CLI_EXIT_CODES,
  type CliExitCode,
  type LibraryId,
  StudioError,
  toStudioError,
} from "@skill-studio/shared";
import { type CliOutputSink, emitCliError, emitCliSuccess } from "./formatters/output.js";

export const SKILL_STUDIO_CLI_VERSION = "0.1.0";

export interface GlobalCliFlags {
  readonly libraryDir?: string;
  readonly json: boolean;
  readonly dryRun: boolean;
  readonly help: boolean;
  readonly version: boolean;
}

export interface CliExecutionEnv extends CliOutputSink {
  readonly env?: NodeJS.ProcessEnv;
  readonly cwd?: string;
}

export interface CliCommandResult<T = unknown> {
  readonly command: string;
  readonly data: T;
  readonly humanText: string;
  readonly warnings?: readonly string[];
  readonly activeLibraryId?: LibraryId | null;
}

export type CliSubcommandHandler = (
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
) => Promise<CliCommandResult> | CliCommandResult;

const commandRegistry = new Map<string, CliSubcommandHandler>();

export function registerCliTopCommand(name: string, handler: CliSubcommandHandler): void {
  commandRegistry.set(name, handler);
}

export function extractGlobalCliFlags(
  rawArgv: readonly string[],
  cwd: string,
): {
  flags: GlobalCliFlags;
  remainingArgs: string[];
} {
  let libraryDir: string | undefined;
  let json = false;
  let dryRun = false;
  let help = false;
  let version = false;
  const remainingArgs: string[] = [];

  for (let i = 0; i < rawArgv.length; i++) {
    const token = rawArgv[i];
    if (token === undefined) continue;

    if (token === "--json") {
      json = true;
      continue;
    }
    if (token === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (token === "--help" || token === "-h") {
      help = true;
      continue;
    }
    if (token === "--version" || token === "-v") {
      version = true;
      continue;
    }
    if (token === "--library") {
      const next = rawArgv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", "`--library` 参数必须指定目标资产库目录路径");
      }
      libraryDir = path.resolve(cwd, next);
      i++;
      continue;
    }
    if (token.startsWith("--library=")) {
      const val = token.slice("--library=".length).trim();
      if (!val) {
        throw new StudioError("INVALID_ARGUMENT", "`--library` 参数不能为空");
      }
      libraryDir = path.resolve(cwd, val);
      continue;
    }

    remainingArgs.push(token);
  }

  return {
    flags: {
      ...(libraryDir ? { libraryDir } : {}),
      json,
      dryRun,
      help,
      version,
    },
    remainingArgs,
  };
}

function buildUsageHelpText(topic?: string): string {
  const header = `skill-studio v${SKILL_STUDIO_CLI_VERSION} — 本地优先的个人 Agent Skill 资产管理平台`;
  if (topic === "library") {
    return [
      header,
      "",
      "用法: skill-studio library <init|open|switch|list> [options]",
      "  library init <dir> [--name <str>] [--activate|--no-activate]",
      "  library open <dir> [--activate|--no-activate]",
      "  library switch <library-id|dir>",
      "  library list",
    ].join("\n");
  }
  if (topic === "scan") {
    return [
      header,
      "",
      "用法: skill-studio scan [--target <codex,claude,antigravity,agents> | --all-targets] [--project <dir>...]",
    ].join("\n");
  }
  if (topic === "asset") {
    return [
      header,
      "",
      "用法: skill-studio asset <list|meta|review|archive|unarchive|remove> [options]",
      "  asset list [--kind <kind>] [--search <query>] [--category <cat>] [--include-archived]",
      "  asset meta <asset-id> [--zh-name <str>] [--purpose <str>] [--category <str>] [--tag <t>...] [--notes <str>]",
      "  asset review [--threshold-days <n>] [--mark-reviewed <asset-id>]",
      "  asset archive <asset-id> [--disable]",
      "  asset unarchive <asset-id>",
      "  asset remove <asset-id> [--dry-run]",
    ].join("\n");
  }
  return [
    header,
    "",
    "用法: skill-studio <command> [subcommand] [options]",
    "",
    "全局参数:",
    "  --library <dir>   显式指定本次操作的目标资产库目录",
    "  --json            输出稳定结构化 JSON 信封到 stdout",
    "  --dry-run         零副作用变更预览（0 文件/受管库/数据库写入）",
    "  -h, --help        显示帮助信息",
    "  -v, --version     显示版本号",
    "",
    "核心子命令:",
    "  library init|open|switch|list   创建、关联、切换或列出本地个人资产库",
    "  scan                            只读扫描三端宿主与已登记项目的安装归属",
    "  asset list|meta|review|archive|unarchive|remove   资产检索、中文个人知识、回顾与归档管理",
    "  source add|list|refresh|unfollow                  添加并关注 GitHub/本地来源与发现新增 Skill",
    "  collect <source> --skill <name>                   按需收藏指定 Skill 至资产库与受管存储",
    "  project list|register|unregister                  登记或移除项目级启停目标目录",
    "  enable|disable <asset-id>                         多宿主/项目精细启停与共享目录联动控制",
    "  update check|policy|apply                         单资产子路径更新检查、四级策略与批量安全升级",
    "  rollback <asset-id> --to <sha|snap-id>            单资产精确历史版本回退",
    "  asset create|fork                                 新建自研资产或派生本地改编副本",
    "  snapshot publish|list                             冻结发布或查看自研稳定快照（零自动 Git 提交）",
    "  external inspect|import|adopt                     外部安装来源可信度核验、无损导入与可回滚显式接管",
    "  doctor [--fail-on-issues]                         默认只读的六类环境与依赖健康检查",
    "  backup export|restore                             无凭据离线完整备份导出与完整性校验恢复",
    "  workflow validate|compile|bind|impact             两层组合工作流 DAG 校验、可视化编译、显式绑定与影响树",
    "  git status|diff|commit|pull|push                  可选受控 Git 资产库差异、勾选提交、同步与冲突停机保护",
    "  cutover-plan --from-repo <d> --to-library <d>     存量仓库 skills/* 向独立个人资产库无损迁出只读预演清单",
  ].join("\n");
}

export async function runCli(
  rawArgv: readonly string[],
  customEnv?: Partial<CliExecutionEnv>,
): Promise<CliExitCode> {
  const execEnv: CliExecutionEnv = {
    stdout: customEnv?.stdout ?? ((text) => process.stdout.write(text)),
    stderr: customEnv?.stderr ?? ((text) => process.stderr.write(text)),
    env: customEnv?.env ?? process.env,
    cwd: customEnv?.cwd ?? process.cwd(),
  };

  let flags: GlobalCliFlags = {
    json: rawArgv.includes("--json"),
    dryRun: rawArgv.includes("--dry-run"),
    help: false,
    version: false,
  };
  let commandName = rawArgv.find((arg) => !arg.startsWith("-")) ?? "help";
  let ctx: StudioEngineContext | null = null;

  try {
    const parsed = extractGlobalCliFlags(rawArgv, execEnv.cwd ?? process.cwd());
    flags = parsed.flags;

    if (flags.version) {
      if (flags.json) {
        emitCliSuccess(execEnv, {
          json: true,
          command: "version",
          dryRun: flags.dryRun,
          activeLibraryId: null,
          data: { version: SKILL_STUDIO_CLI_VERSION },
          humanText: SKILL_STUDIO_CLI_VERSION,
        });
      } else {
        execEnv.stdout(`${SKILL_STUDIO_CLI_VERSION}\n`);
      }
      return CLI_EXIT_CODES.SUCCESS;
    }

    const topCmd = parsed.remainingArgs[0];
    if (flags.help || !topCmd) {
      const helpText = buildUsageHelpText(topCmd);
      emitCliSuccess(execEnv, {
        json: flags.json,
        command: topCmd ? `${topCmd} --help` : "help",
        dryRun: flags.dryRun,
        activeLibraryId: null,
        data: { usage: helpText, ...(topCmd ? { topic: topCmd } : {}) },
        humanText: helpText,
      });
      return CLI_EXIT_CODES.SUCCESS;
    }

    commandName = topCmd;
    const handler = commandRegistry.get(topCmd);
    if (!handler) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        `未知命令: "${topCmd}"（运行 --help 查看支持命令）`,
      );
    }

    ctx = createStudioEngineContext({
      env: execEnv.env,
      ...(flags.libraryDir ? { explicitLibraryDir: flags.libraryDir } : {}),
      dryRun: flags.dryRun,
    });

    const result = await handler(ctx, parsed.remainingArgs.slice(1), flags, execEnv);
    const activeLibId =
      result.activeLibraryId !== undefined
        ? result.activeLibraryId
        : (ctx.resolveEffectiveLibrary({ requireActive: false })?.libraryId ?? null);

    emitCliSuccess(execEnv, {
      json: flags.json,
      command: result.command,
      dryRun: flags.dryRun,
      activeLibraryId: activeLibId,
      data: result.data,
      humanText: result.humanText,
      warnings: result.warnings,
    });
    return CLI_EXIT_CODES.SUCCESS;
  } catch (error) {
    const studioErr = toStudioError(error);
    let activeLibId: LibraryId | null = null;
    try {
      activeLibId = ctx?.resolveEffectiveLibrary({ requireActive: false })?.libraryId ?? null;
    } catch {
      activeLibId = null;
    }

    emitCliError(execEnv, {
      json: flags.json,
      command: commandName,
      dryRun: flags.dryRun,
      activeLibraryId: activeLibId,
      error: studioErr.toPayload(),
      ...(studioErr.details ? { data: studioErr.details } : {}),
    });
    return studioErr.exitCode;
  } finally {
    ctx?.close();
  }
}
