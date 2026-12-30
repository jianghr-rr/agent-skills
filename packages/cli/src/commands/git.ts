import {
  commitSelectedFiles,
  getGitFileDiff,
  getGitStatus,
  pullLibrary,
  pushLibrary,
  type StudioEngineContext,
} from "@skill-studio/engine";
import { StudioError } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, GlobalCliFlags } from "../runner.js";

export async function handleGitCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): Promise<CliCommandResult> {
  const sub = args[0] ?? "status";

  if (sub === "status") {
    let fetchRemote = false;
    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--fetch") {
        fetchRemote = true;
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `git status 不支持参数: "${token}"`);
    }

    const status = await getGitStatus(ctx, { fetchRemote });
    if (!status.isGitRepo) {
      return {
        command: "git status",
        data: status,
        humanText: `当前资产库位于普通非 Git 目录 (${status.rootPath})，无需初始化 Git 即可正常使用全部核心能力。`,
      };
    }

    const table = formatHumanTable(
      ["CATEGORY", "XY", "PATH"],
      status.changedFiles.map((f) => [f.category, `${f.indexStatus}${f.worktreeStatus}`, f.path]),
    );
    const conflictBanner = status.hasMergeConflict
      ? `\n警告：存在未解决合并冲突 [${status.conflictFiles.join(", ")}]，请使用外部 Git 工具解决。`
      : "";

    return {
      command: "git status",
      data: status,
      humanText: `Git 资产库状态 (${status.branch ?? "detached"} · 领先 ${status.ahead} / 落后 ${status.behind} · 变更 ${status.changedFiles.length} 项)：${conflictBanner}\n${table}`,
    };
  }

  if (sub === "diff") {
    if (args.length > 2 || args[1]?.startsWith("-")) {
      throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio git diff [<file>]");
    }
    const diff = await getGitFileDiff(ctx, args[1] ? { filePath: args[1] } : {});
    return {
      command: "git diff",
      data: diff,
      humanText: !diff.isGitRepo
        ? "当前资产库不是 Git 仓库（无 Git 差异）。"
        : diff.diffText || "（无未提交内容差异）",
    };
  }

  if (sub === "commit") {
    const files: string[] = [];
    let message: string | undefined;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;

      if (token === "-m" || token === "--message") {
        const next = args[++i];
        if (!next) {
          throw new StudioError("INVALID_ARGUMENT", "`-m / --message` 必须指定提交说明");
        }
        message = next;
        continue;
      }
      if (token.startsWith("--message=")) {
        message = token.slice("--message=".length);
        continue;
      }
      if (token === "--files") {
        while (i + 1 < args.length) {
          const candidate = args[i + 1];
          if (!candidate || candidate.startsWith("-")) {
            break;
          }
          i++;
          for (const part of candidate
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)) {
            files.push(part);
          }
        }
        if (files.length === 0) {
          throw new StudioError("INVALID_ARGUMENT", "`--files` 必须至少指定 1 个相对文件路径");
        }
        continue;
      }
      if (token.startsWith("--files=")) {
        for (const part of token
          .slice("--files=".length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          files.push(part);
        }
        continue;
      }
      throw new StudioError(
        "INVALID_ARGUMENT",
        `git commit 不支持参数: "${token}"（用法: skill-studio git commit --files <f...> -m <msg>）`,
      );
    }

    if (files.length === 0 || !message) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio git commit --files <file...> -m <message>",
      );
    }

    const res = await commitSelectedFiles(ctx, { files, message });
    return {
      command: "git commit",
      data: res,
      humanText: flags.dryRun
        ? `Git 提交预览通过（0 实际提交）：将提交 [${res.committedFiles.join(", ")}] — "${res.message}"`
        : `已提交勾选的 ${res.committedFiles.length} 个文件 (${res.commitSha?.slice(0, 12) ?? ""}): "${res.message}"`,
    };
  }

  if (sub === "pull" || sub === "push") {
    let remote = "origin";
    let branch: string | undefined;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--remote") {
        const next = args[++i];
        if (!next || next.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--remote` 必须指定远端名称");
        }
        remote = next;
        continue;
      }
      if (token.startsWith("--remote=")) {
        remote = token.slice("--remote=".length);
        continue;
      }
      if (token === "--branch") {
        const next = args[++i];
        if (!next || next.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--branch` 必须指定分支名称");
        }
        branch = next;
        continue;
      }
      if (token.startsWith("--branch=")) {
        branch = token.slice("--branch=".length);
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `git ${sub} 不支持参数: "${token}"`);
    }

    if (sub === "pull") {
      const res = await pullLibrary(ctx, {
        remote,
        ...(branch ? { branch } : {}),
      });
      return {
        command: "git pull",
        data: res,
        humanText: res.summary,
      };
    }

    const res = await pushLibrary(ctx, {
      remote,
      ...(branch ? { branch } : {}),
    });
    return {
      command: "git push",
      data: res,
      humanText: res.summary,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 git 子命令: "${sub}"（支持 status | diff | commit | pull | push）`,
  );
}
