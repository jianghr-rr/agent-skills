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
  const header = `skill-studio v${SKILL_STUDIO_CLI_VERSION} — 本地优先的个人 AI 技能管理平台`;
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
      "用法: skill-studio asset <list|meta|review|archive|unarchive|remove|create|fork> [options]",
      "  asset list [--kind <kind>] [--search <query>] [--category <cat>] [--include-archived]",
      "  asset create <skill-name> [--template <guidance|scaffold|automation>] [--description <str>]",
      "  asset fork <asset-id> [--name <skill-name>]",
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
    "  --library <dir>   指定本次操作的个人技能库文件夹",
    "  --json            输出结构化 JSON 结果（供脚本或技能管家调用）",
    "  --dry-run         只预览将要发生的变化，不修改任何文件",
    "  -h, --help        显示帮助说明",
    "  -v, --version     显示当前版本号",
    "",
    "常用管理命令:",
    "  library init|open|switch|list   创建、打开、切换或查看我的技能库",
    "  scan                            只读查看各 AI 工具与项目的技能开启情况",
    "  audit [<asset-id>] [--dir <d>]  运行三档安全与质量体检（检查损坏、密钥与兼容提示）",
    "  asset list|create|fork|meta|review|archive|remove   管理个人技能、中文模板、备注与归档",
    "  source add|list|refresh|unfollow                    关注 GitHub 或本地来源并发现新技能",
    "  collect <source> --skill <name>                     将选中的技能收藏进我的技能库",
    "  project list|register|unregister                    添加或移除常用业务项目目录",
    "  enable|disable <asset-id>                           在指定 AI 工具或项目中开启/关闭技能",
    "  preset list|save|delete|enable|disable              管理“常用组合”并一键给项目补齐或关闭整组技能",
    "  share export|import                                 导出干净无隐私 .zip 分享包，或安全导入 .zip / skills-lock.json",
    "  assistant install                                   将内置“技能管家助手”一键添加到当前技能库",
    "  snapshot publish|list                               将个人技能草稿保存为正式版或查看历史版本",
    "  update check|policy|apply                           检查外部技能更新并按策略安全升级",
    "  rollback <asset-id> --to <sha|snap-id>              将单个技能回退到之前的历史版本",
    "  external inspect|import|adopt                       查看电脑原有外部技能、导入副本或纳管",
    "  doctor [--fail-on-issues]                           运行只读环境与内容健康检查",
    "  backup export|restore                               导出无凭据离线完整备份包或换机恢复",
    "  workflow validate|compile|bind|impact               编排与检查多步工作流技能",
    "  git status|diff|commit|pull|push                    可选的技能库 Git 勾选提交与同步助手",
    "  cutover-plan --from-repo <d> --to-library <d>       生成存量仓库技能迁出只读预演清单",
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
