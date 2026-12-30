import path from "node:path";
import {
  initLibrary,
  listLibraries,
  openLibrary,
  type StudioEngineContext,
  switchActiveLibrary,
} from "@skill-studio/engine";
import { StudioError } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export function handleLibraryCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  _flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  const cwd = execEnv.cwd ?? process.cwd();
  const sub = args[0];

  if (!sub || sub === "list") {
    const libraries = listLibraries(ctx);
    const active = libraries.find((l) => l.isActive) ?? null;
    const table = formatHumanTable(
      ["ACTIVE", "LIBRARY_ID", "NAME", "GIT", "PATH"],
      libraries.map((lib) => [
        lib.isActive ? "*" : "",
        lib.libraryId,
        lib.displayName,
        lib.isGitRepo ? "yes" : "no",
        lib.rootPath,
      ]),
    );
    return {
      command: "library list",
      activeLibraryId: active?.libraryId ?? null,
      data: { libraries },
      humanText: table,
    };
  }

  if (sub === "init") {
    let targetDir: string | undefined;
    let displayName: string | undefined;
    let activate: boolean | undefined;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--activate") {
        activate = true;
        continue;
      }
      if (token === "--no-activate") {
        activate = false;
        continue;
      }
      if (token === "--name") {
        const next = args[i + 1];
        if (!next || next.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--name` 参数必须指定资产库显示名称");
        }
        displayName = next;
        i++;
        continue;
      }
      if (token.startsWith("--name=")) {
        displayName = token.slice("--name=".length);
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `library init 不支持参数: "${token}"`);
      }
      if (!targetDir) {
        targetDir = path.resolve(cwd, token);
      } else {
        throw new StudioError("INVALID_ARGUMENT", `library init 收到多余的位置参数: "${token}"`);
      }
    }

    if (!targetDir) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio library init <dir> [--name <str>] [--activate]",
      );
    }

    const res = initLibrary(ctx, {
      dir: targetDir,
      ...(displayName !== undefined ? { name: displayName } : {}),
      ...(activate !== undefined ? { activate } : {}),
    });

    const activeId = res.library.isActive
      ? res.library.libraryId
      : (ctx.resolveEffectiveLibrary({ requireActive: false })?.libraryId ?? null);

    return {
      command: "library init",
      activeLibraryId: activeId,
      data: res,
      humanText: `已初始化个人资产库 "${res.library.displayName}" (${res.library.libraryId})\n路径: ${res.library.rootPath}\n活动状态: ${res.library.isActive ? "当前活动库" : "已登记非活动库"}`,
    };
  }

  if (sub === "open") {
    let targetDir: string | undefined;
    let activate = true;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--activate") {
        activate = true;
        continue;
      }
      if (token === "--no-activate") {
        activate = false;
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `library open 不支持参数: "${token}"`);
      }
      if (!targetDir) {
        targetDir = path.resolve(cwd, token);
      } else {
        throw new StudioError("INVALID_ARGUMENT", `library open 收到多余的位置参数: "${token}"`);
      }
    }

    if (!targetDir) {
      throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio library open <dir>");
    }

    const library = openLibrary(ctx, { dir: targetDir, activate });
    return {
      command: "library open",
      activeLibraryId: library.isActive
        ? library.libraryId
        : (ctx.resolveEffectiveLibrary({ requireActive: false })?.libraryId ?? null),
      data: { library },
      humanText: `已关联资产库 "${library.displayName}" (${library.libraryId}) -> ${library.rootPath}`,
    };
  }

  if (sub === "switch") {
    const targetArg = args[1];
    if (!targetArg || targetArg.startsWith("-")) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio library switch <library-id|dir>",
      );
    }
    if (args.length > 2) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        `library switch 收到多余的参数: "${args[2] ?? ""}"`,
      );
    }
    const resolvedArg = targetArg.startsWith("lib_") ? targetArg : path.resolve(cwd, targetArg);
    const library = switchActiveLibrary(ctx, resolvedArg);
    return {
      command: "library switch",
      activeLibraryId: library.libraryId,
      data: { library },
      humanText: `已切换当前活动资产库为 "${library.displayName}" (${library.libraryId})`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 library 子命令: "${sub}"（支持 init | open | switch | list）`,
  );
}
