import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type LibraryId, StudioError } from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { execFileSafe } from "../lib/exec.js";
import { assertSafeRelativePath, isSameOrInsidePath } from "../lib/fs-atomic.js";
import { computePlanDigest } from "../lib/tree-hash.js";

const UNMERGED_STATUS_CODES = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

export type GitFileChangeCategory =
  "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted";

export interface GitChangedFileItem {
  readonly path: string;
  readonly indexStatus: string;
  readonly worktreeStatus: string;
  readonly category: GitFileChangeCategory;
}

export interface GitLibraryStatusReport {
  readonly isGitRepo: boolean;
  readonly libraryId: LibraryId;
  readonly rootPath: string;
  readonly branch: string | null;
  readonly upstreamBranch: string | null;
  readonly remoteUrl: string | null;
  readonly ahead: number;
  readonly behind: number;
  readonly hasMergeConflict: boolean;
  readonly conflictFiles: string[];
  readonly changedFiles: GitChangedFileItem[];
  readonly commitPlanDigest: string | null;
  readonly pushPlanDigest: string | null;
}

export interface GitFileDiffResult {
  readonly isGitRepo: boolean;
  readonly libraryId: LibraryId;
  readonly filePath: string | null;
  readonly diffText: string;
}

export interface GitCommitSelectedResult {
  readonly committed: boolean;
  readonly commitSha: string | null;
  readonly committedFiles: string[];
  readonly message: string;
}

export interface GitPullResult {
  readonly pulled: boolean;
  readonly remote: string;
  readonly branch: string | null;
  readonly summary: string;
  readonly status: GitLibraryStatusReport;
}

export interface GitPushResult {
  readonly pushed: boolean;
  readonly remote: string;
  readonly branch: string;
  readonly summary: string;
  readonly status: GitLibraryStatusReport;
}

/**
 * Strip embedded user/password/token segments from Git remote URLs and command outputs
 * so remote credentials are NEVER echoed in logs, IPC responses, or error messages (`T066`).
 */
export function sanitizeGitCredentials(raw: string): string {
  return raw.replace(/(https?:\/\/)([^/\s:@]+(?::[^/\s@]*)?@)/gi, "$1");
}

function buildGitExecEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    ...baseEnv,
    GIT_TERMINAL_PROMPT: "0",
    LC_ALL: "C",
  };
}

function assertSafeGitRefOrRemote(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("-") || trimmed.includes("\0")) {
    throw new StudioError("INVALID_ARGUMENT", `非法的 Git ${label} 参数: "${value}"`);
  }
  return trimmed;
}

function assertSafeGitRelativeFilePath(rawRelPath: string): string {
  const safe = assertSafeRelativePath(rawRelPath.trim());
  if (safe === ".git" || safe.startsWith(".git/")) {
    throw new StudioError("VALIDATION_FAILED", `禁止直接操作 .git 内部元数据路径: "${rawRelPath}"`);
  }
  return safe;
}

function detectLibraryOwnedGitRootSync(rootPath: string): boolean {
  return fs.existsSync(path.join(path.resolve(rootPath), ".git"));
}

function parseBranchHeader(headerLine: string): {
  branch: string | null;
  upstreamBranch: string | null;
  ahead: number;
  behind: number;
} {
  // Examples:
  // "## main"
  // "## No commits yet on main"
  // "## Initial commit on main"
  // "## main...origin/main [ahead 2, behind 1]"
  // "## HEAD (no branch)"
  const body = headerLine.replace(/^##\s*/, "").trim();

  if (body.startsWith("No commits yet on ")) {
    return {
      branch: body.slice("No commits yet on ".length).trim() || null,
      upstreamBranch: null,
      ahead: 0,
      behind: 0,
    };
  }
  if (body.startsWith("Initial commit on ")) {
    return {
      branch: body.slice("Initial commit on ".length).trim() || null,
      upstreamBranch: null,
      ahead: 0,
      behind: 0,
    };
  }
  if (body.startsWith("HEAD ")) {
    return { branch: null, upstreamBranch: null, ahead: 0, behind: 0 };
  }

  let ahead = 0;
  let behind = 0;
  let branchPart = body;

  const bracketMatch = /^(.*?)\s+\[([^\]]+)\]$/.exec(body);
  if (bracketMatch) {
    branchPart = (bracketMatch[1] ?? "").trim();
    const countsText = bracketMatch[2] ?? "";
    const aheadMatch = /ahead\s+(\d+)/.exec(countsText);
    const behindMatch = /behind\s+(\d+)/.exec(countsText);
    if (aheadMatch?.[1]) ahead = Number(aheadMatch[1]);
    if (behindMatch?.[1]) behind = Number(behindMatch[1]);
  }

  const dotsIdx = branchPart.indexOf("...");
  if (dotsIdx >= 0) {
    const localBranch = branchPart.slice(0, dotsIdx).trim() || null;
    const upstreamBranch = branchPart.slice(dotsIdx + 3).trim() || null;
    return { branch: localBranch, upstreamBranch, ahead, behind };
  }

  return {
    branch: branchPart || null,
    upstreamBranch: null,
    ahead,
    behind,
  };
}

function classifyPorcelainCategory(xy: string): GitFileChangeCategory {
  if (UNMERGED_STATUS_CODES.has(xy)) {
    return "conflicted";
  }
  if (xy === "??") {
    return "untracked";
  }
  const x = xy[0] ?? " ";
  const y = xy[1] ?? " ";
  if (x === "R" || y === "R") {
    return "renamed";
  }
  if (x === "D" || y === "D") {
    return "deleted";
  }
  if (x === "A" || y === "A") {
    return "added";
  }
  return "modified";
}

function hasInProgressConflictSentinel(rootPath: string): boolean {
  const gitDir = path.join(rootPath, ".git");
  return (
    fs.existsSync(path.join(gitDir, "MERGE_HEAD")) ||
    fs.existsSync(path.join(gitDir, "REBASE_HEAD")) ||
    fs.existsSync(path.join(gitDir, "CHERRY_PICK_HEAD"))
  );
}

/**
 * Inspect Git status for the effective library (`AC-26`, `FR-021`, `T066`).
 * Plain non-Git directories return `{ isGitRepo: false }` with 0 errors.
 */
export async function getGitStatus(
  ctx: StudioEngineContext,
  options: { fetchRemote?: boolean } = {},
): Promise<GitLibraryStatusReport> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const gitEnv = buildGitExecEnv(ctx.env);
  const isGit = detectLibraryOwnedGitRootSync(library.rootPath);
  if (!isGit) {
    return {
      isGitRepo: false,
      libraryId: library.libraryId,
      rootPath: library.rootPath,
      branch: null,
      upstreamBranch: null,
      remoteUrl: null,
      ahead: 0,
      behind: 0,
      hasMergeConflict: false,
      conflictFiles: [],
      changedFiles: [],
      commitPlanDigest: null,
      pushPlanDigest: null,
    };
  }

  if (options.fetchRemote && !ctx.dryRun) {
    // Best-effort non-fatal remote fetch when requested explicitly
    await execFileSafe("git", ["-C", library.rootPath, "fetch", "--quiet"], { env: gitEnv });
  }

  const statusRes = await execFileSafe(
    "git",
    ["-C", library.rootPath, "status", "--porcelain=v1", "-z", "-b", "--untracked-files=all"],
    { env: gitEnv },
  );
  if (statusRes.exitCode !== 0) {
    throw new StudioError(
      "INTERNAL_ERROR",
      `读取 Git 状态失败: ${sanitizeGitCredentials(statusRes.stderr.trim() || statusRes.stdout.trim())}`,
    );
  }

  const tokens = statusRes.stdout.split("\0");
  if (tokens[tokens.length - 1] === "") {
    tokens.pop();
  }

  let branch: string | null = null;
  let upstreamBranch: string | null = null;
  let ahead = 0;
  let behind = 0;

  const changedFiles: GitChangedFileItem[] = [];
  const conflictFiles: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) continue;
    if (i === 0 && token.startsWith("## ")) {
      const parsedHeader = parseBranchHeader(token);
      branch = parsedHeader.branch;
      upstreamBranch = parsedHeader.upstreamBranch;
      ahead = parsedHeader.ahead;
      behind = parsedHeader.behind;
      continue;
    }

    const xy = token.slice(0, 2);
    const filePath = token.slice(3);
    const x = xy[0] ?? " ";
    const y = xy[1] ?? " ";
    if (x === "R" || x === "C") {
      // Consume source path record emitted by `-z` for renames/copies
      i++;
    }

    const category = classifyPorcelainCategory(xy);
    if (category === "conflicted") {
      conflictFiles.push(filePath);
    }
    changedFiles.push({
      path: filePath,
      indexStatus: x,
      worktreeStatus: y,
      category,
    });
  }

  let remoteUrl: string | null = null;
  const remoteRes = await execFileSafe(
    "git",
    ["-C", library.rootPath, "remote", "get-url", "origin"],
    { env: gitEnv },
  );
  if (remoteRes.exitCode === 0 && remoteRes.stdout.trim().length > 0) {
    remoteUrl = sanitizeGitCredentials(remoteRes.stdout.trim());
  }

  const headRes = await execFileSafe("git", ["-C", library.rootPath, "rev-parse", "HEAD"], {
    env: gitEnv,
  });
  const headSha = headRes.exitCode === 0 ? headRes.stdout.trim() : "UNBORN_HEAD";

  const hasMergeConflict =
    conflictFiles.length > 0 || hasInProgressConflictSentinel(library.rootPath);

  const commitPlanDigest = computePlanDigest({
    libraryId: library.libraryId,
    headSha,
    hasMergeConflict,
    changedFiles: changedFiles.map((f) => `${f.indexStatus}${f.worktreeStatus}:${f.path}`),
  });

  const pushPlanDigest = computePlanDigest({
    libraryId: library.libraryId,
    headSha,
    branch,
    ahead,
    behind,
    hasMergeConflict,
  });

  return {
    isGitRepo: true,
    libraryId: library.libraryId,
    rootPath: library.rootPath,
    branch,
    upstreamBranch,
    remoteUrl,
    ahead,
    behind,
    hasMergeConflict,
    conflictFiles,
    changedFiles,
    commitPlanDigest,
    pushPlanDigest,
  };
}

function buildUntrackedFileUnifiedDiff(rootPath: string, safeRelPath: string): string {
  const fullPath = path.resolve(rootPath, safeRelPath);
  if (!isSameOrInsidePath(fullPath, rootPath) || !fs.existsSync(fullPath)) {
    return "";
  }
  const stat = fs.lstatSync(fullPath);
  if (!stat.isFile()) {
    return "";
  }
  const rawBuf = fs.readFileSync(fullPath);
  if (rawBuf.subarray(0, 4096).includes(0)) {
    return `Binary files /dev/null and b/${safeRelPath} differ\n`;
  }
  const lines = rawBuf.toString("utf8").split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return [
    `--- /dev/null`,
    `+++ b/${safeRelPath}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((line) => `+${line}`),
  ].join("\n");
}

/**
 * Read working-tree diff for a single file or the entire Git library (`T066`).
 * Non-Git directories gracefully return `{ isGitRepo: false, diffText: "" }`.
 */
export async function getGitFileDiff(
  ctx: StudioEngineContext,
  input: { filePath?: string } = {},
): Promise<GitFileDiffResult> {
  const status = await getGitStatus(ctx);
  const safeFile = input.filePath ? assertSafeGitRelativeFilePath(input.filePath) : null;

  if (!status.isGitRepo) {
    return {
      isGitRepo: false,
      libraryId: status.libraryId,
      filePath: safeFile,
      diffText: "",
    };
  }

  const gitEnv = buildGitExecEnv(ctx.env);

  if (safeFile) {
    const entry = status.changedFiles.find((f) => f.path === safeFile);
    if (entry?.category === "untracked") {
      return {
        isGitRepo: true,
        libraryId: status.libraryId,
        filePath: safeFile,
        diffText: buildUntrackedFileUnifiedDiff(status.rootPath, safeFile),
      };
    }
  }

  const headCheck = await execFileSafe(
    "git",
    ["-C", status.rootPath, "rev-parse", "--verify", "HEAD"],
    {
      env: gitEnv,
    },
  );
  const diffArgs =
    headCheck.exitCode === 0
      ? ["-C", status.rootPath, "diff", "HEAD", "--", ...(safeFile ? [safeFile] : [])]
      : ["-C", status.rootPath, "diff", "--", ...(safeFile ? [safeFile] : [])];

  const diffRes = await execFileSafe("git", diffArgs, { env: gitEnv });
  let diffText = diffRes.stdout;

  if (!safeFile) {
    const untrackedDiffs = status.changedFiles
      .filter((f) => f.category === "untracked")
      .map((f) => buildUntrackedFileUnifiedDiff(status.rootPath, f.path))
      .filter((d) => d.length > 0);
    if (untrackedDiffs.length > 0) {
      diffText = [diffText.trimEnd(), ...untrackedDiffs].filter(Boolean).join("\n\n");
    }
  }

  return {
    isGitRepo: true,
    libraryId: status.libraryId,
    filePath: safeFile,
    diffText,
  };
}

function throwMergeConflictHalt(conflictFiles: readonly string[], actionLabel: string): never {
  const fileSummary = conflictFiles.length > 0 ? ` [${conflictFiles.join(", ")}]` : "";
  throw new StudioError(
    "GIT_MERGE_CONFLICT",
    `检测到未解决的 Git 合并冲突${fileSummary}，已立即停止自动${actionLabel}；请使用外部专业 Git 工具（如命令行 git、VS Code 或 Fork）手工解决冲突后再继续`,
    {
      details: {
        conflictFiles: [...conflictFiles],
        externalToolRequired: true,
      },
    },
  );
}

/**
 * Stage and commit ONLY the explicitly user-selected file paths (`AC-26`, `FR-021`, `T066`).
 * Unselected modified or untracked files remain untouched in the working directory.
 */
export async function commitSelectedFiles(
  ctx: StudioEngineContext,
  input: {
    files: readonly string[];
    message: string;
    planDigest?: string;
    nowIso?: string;
  },
): Promise<GitCommitSelectedResult> {
  const message = input.message.trim();
  if (!message) {
    throw new StudioError("INVALID_ARGUMENT", "Git 提交说明 (message) 不能为空");
  }
  if (!input.files || input.files.length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "必须至少勾选 1 个要提交的文件");
  }

  const safeFiles = [...new Set(input.files.map((f) => assertSafeGitRelativeFilePath(f)))];
  const status = await getGitStatus(ctx);

  if (!status.isGitRepo) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "当前活动资产库不是 Git 仓库，无需执行 Git 提交（核心本地管理与离线备份不受影响）",
    );
  }

  if (status.hasMergeConflict) {
    throwMergeConflictHalt(status.conflictFiles, "提交");
  }

  if (input.planDigest !== undefined && input.planDigest !== status.commitPlanDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "Git 工作区状态已发生变化，请刷新变更文件列表后重新确认提交",
      {
        details: {
          expectedPlanDigest: status.commitPlanDigest,
          receivedPlanDigest: input.planDigest,
        },
      },
    );
  }

  const changedSet = new Set(status.changedFiles.map((f) => f.path));
  const missingSelection = safeFiles.filter((f) => !changedSet.has(f));
  if (missingSelection.length > 0) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `所选文件当前无待提交变更或不存在: ${missingSelection.join(", ")}`,
    );
  }

  if (ctx.dryRun) {
    return {
      committed: false,
      commitSha: null,
      committedFiles: safeFiles,
      message,
    };
  }

  const gitEnv = buildGitExecEnv(ctx.env);
  const nowIso = input.nowIso ?? new Date().toISOString();

  return await ctx.withWriteLock(async () => {
    const headCheck = await execFileSafe(
      "git",
      ["-C", status.rootPath, "rev-parse", "--verify", "HEAD"],
      { env: gitEnv },
    );
    const hasHead = headCheck.exitCode === 0;

    // Collect rename source paths (`R  new\0old`) so selecting a renamed target commits both sides
    const porcelainRes = await execFileSafe(
      "git",
      ["-C", status.rootPath, "status", "--porcelain=v1", "-z", "--untracked-files=all"],
      { env: gitEnv },
    );
    const renameSourceByTarget = new Map<string, string>();
    if (porcelainRes.exitCode === 0) {
      const zTokens = porcelainRes.stdout.split("\0");
      for (let i = 0; i < zTokens.length; i++) {
        const tok = zTokens[i];
        if (!tok) continue;
        const xy = tok.slice(0, 2);
        const filePath = tok.slice(3);
        if (xy[0] === "R") {
          const origPath = zTokens[++i];
          if (origPath) {
            renameSourceByTarget.set(filePath, assertSafeGitRelativeFilePath(origPath));
          }
        } else if (xy[0] === "C") {
          i++;
        }
      }
    }

    const effectiveSpecs = [
      ...new Set(
        safeFiles.flatMap((filePath) => {
          const orig = renameSourceByTarget.get(filePath);
          return orig ? [filePath, orig] : [filePath];
        }),
      ),
    ];

    // Use an isolated temporary GIT_INDEX_FILE seeded from HEAD so pre-staged unselected files
    // (including `git add -p` partial hunks) in `.git/index` are never clobbered!
    const tempIndexDir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-studio-git-idx-"));
    const tempIndexPath = path.join(tempIndexDir, "index");
    const tempIndexEnv: NodeJS.ProcessEnv = {
      ...gitEnv,
      GIT_INDEX_FILE: tempIndexPath,
    };

    try {
      if (hasHead) {
        const readTreeRes = await execFileSafe(
          "git",
          ["-C", status.rootPath, "read-tree", "HEAD"],
          { env: tempIndexEnv },
        );
        if (readTreeRes.exitCode !== 0) {
          throw new StudioError(
            "INTERNAL_ERROR",
            `初始化临时 Git 索引失败: ${sanitizeGitCredentials(readTreeRes.stderr.trim() || readTreeRes.stdout.trim())}`,
          );
        }
      }

      // Stage ONLY the user-checked file list into the isolated temporary index (`shell: false`)
      const addRes = await execFileSafe(
        "git",
        ["-C", status.rootPath, "add", "-A", "--", ...effectiveSpecs],
        { env: tempIndexEnv },
      );
      if (addRes.exitCode !== 0) {
        throw new StudioError(
          "INTERNAL_ERROR",
          `Git 暂存所选文件失败: ${sanitizeGitCredentials(addRes.stderr.trim() || addRes.stdout.trim())}`,
        );
      }

      const diffArgs = hasHead
        ? ["-C", status.rootPath, "diff", "--cached", "--name-only", "HEAD"]
        : ["-C", status.rootPath, "diff", "--cached", "--name-only"];
      const stagedCheck = await execFileSafe("git", diffArgs, { env: tempIndexEnv });
      if (!stagedCheck.stdout.trim()) {
        throw new StudioError("INVALID_ARGUMENT", "所选文件暂存后无实际内容差异，无需提交");
      }

      // Commit directly from the isolated temporary index
      const commitRes = await execFileSafe(
        "git",
        ["-C", status.rootPath, "commit", "-m", message],
        { env: tempIndexEnv },
      );
      if (commitRes.exitCode !== 0) {
        throw new StudioError(
          "INTERNAL_ERROR",
          `Git 提交执行失败: ${sanitizeGitCredentials(commitRes.stderr.trim() || commitRes.stdout.trim())}`,
        );
      }

      // Sync ONLY the committed pathspecs in the real `.git/index` to the new HEAD
      await execFileSafe(
        "git",
        ["-C", status.rootPath, "reset", "--quiet", "HEAD", "--", ...effectiveSpecs],
        { env: gitEnv },
      );
    } finally {
      fs.rmSync(tempIndexDir, { recursive: true, force: true });
    }

    const revRes = await execFileSafe("git", ["-C", status.rootPath, "rev-parse", "HEAD"], {
      env: gitEnv,
    });
    const commitSha = revRes.exitCode === 0 ? revRes.stdout.trim() : null;

    ctx.sqliteStore.appendOperationLog({
      libraryId: status.libraryId,
      operation: "git:commitSelected",
      targetId: commitSha,
      status: "ok",
      summary: `主动提交勾选的 ${safeFiles.length} 个资产库文件: "${message}"`,
      details: { committedFiles: safeFiles, commitSha },
      nowIso,
    });

    return {
      committed: true,
      commitSha,
      committedFiles: safeFiles,
      message,
    };
  });
}

/**
 * Controlled `git pull` with immediate stop on merge conflicts (`exitCode: 4`, `GIT_MERGE_CONFLICT`, `T066`).
 */
export async function pullLibrary(
  ctx: StudioEngineContext,
  input: { remote?: string; branch?: string; nowIso?: string } = {},
): Promise<GitPullResult> {
  const remote = assertSafeGitRefOrRemote(input.remote ?? "origin", "remote");
  const explicitBranch = input.branch
    ? assertSafeGitRefOrRemote(input.branch, "branch")
    : undefined;

  const preStatus = await getGitStatus(ctx);
  if (!preStatus.isGitRepo) {
    throw new StudioError("INVALID_ARGUMENT", "当前活动资产库不是 Git 仓库，无法执行 git pull");
  }

  if (preStatus.hasMergeConflict) {
    throwMergeConflictHalt(preStatus.conflictFiles, "拉取");
  }

  const targetBranch = explicitBranch ?? preStatus.branch ?? undefined;

  if (ctx.dryRun) {
    return {
      pulled: false,
      remote,
      branch: targetBranch ?? null,
      summary: `预览 git pull ${remote}${targetBranch ? ` ${targetBranch}` : ""}（0 实际变更）`,
      status: preStatus,
    };
  }

  const gitEnv = buildGitExecEnv(ctx.env);
  const nowIso = input.nowIso ?? new Date().toISOString();

  return await ctx.withWriteLock(async () => {
    const pullArgs = [
      "-C",
      preStatus.rootPath,
      "pull",
      "--no-rebase",
      "--no-edit",
      remote,
      ...(targetBranch ? [targetBranch] : []),
    ];
    const pullRes = await execFileSafe("git", pullArgs, { env: gitEnv });
    const postStatus = await getGitStatus(ctx);

    if (pullRes.exitCode !== 0) {
      const combinedOut = sanitizeGitCredentials(`${pullRes.stdout}\n${pullRes.stderr}`.trim());
      if (
        postStatus.hasMergeConflict ||
        /\bCONFLICT\b/i.test(combinedOut) ||
        /Automatic merge failed/i.test(combinedOut)
      ) {
        ctx.sqliteStore.appendOperationLog({
          libraryId: preStatus.libraryId,
          operation: "git:pull",
          status: "conflict-halted",
          summary: `git pull 遇到合并冲突已安全停机（冲突文件数: ${postStatus.conflictFiles.length}）`,
          details: { conflictFiles: postStatus.conflictFiles },
          nowIso,
        });
        throwMergeConflictHalt(postStatus.conflictFiles, "拉取合并");
      }

      throw new StudioError(
        "UPSTREAM_UNREACHABLE",
        `Git 拉取远端失败: ${combinedOut || "远端仓库不可达或尚未关联分支"}`,
      );
    }

    const summary = sanitizeGitCredentials(pullRes.stdout.trim() || "已完成远端同步拉取");
    ctx.sqliteStore.appendOperationLog({
      libraryId: preStatus.libraryId,
      operation: "git:pull",
      status: "ok",
      summary: `主动拉取远端 Git 更新 (${remote}${targetBranch ? `/${targetBranch}` : ""})`,
      nowIso,
    });

    return {
      pulled: true,
      remote,
      branch: targetBranch ?? postStatus.branch,
      summary,
      status: postStatus,
    };
  });
}

/**
 * Controlled `git push` reusing system SSH / Git Credential Helper without logging credentials (`T066`).
 */
export async function pushLibrary(
  ctx: StudioEngineContext,
  input: {
    remote?: string;
    branch?: string;
    planDigest?: string;
    nowIso?: string;
  } = {},
): Promise<GitPushResult> {
  const remote = assertSafeGitRefOrRemote(input.remote ?? "origin", "remote");
  const preStatus = await getGitStatus(ctx);

  if (!preStatus.isGitRepo) {
    throw new StudioError("INVALID_ARGUMENT", "当前活动资产库不是 Git 仓库，无法执行 git push");
  }

  if (preStatus.hasMergeConflict) {
    throwMergeConflictHalt(preStatus.conflictFiles, "推送");
  }

  if (input.planDigest !== undefined && input.planDigest !== preStatus.pushPlanDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "Git 分支状态已发生变化，请刷新同步状态后重新确认推送",
      {
        details: {
          expectedPlanDigest: preStatus.pushPlanDigest,
          receivedPlanDigest: input.planDigest,
        },
      },
    );
  }

  const branch = input.branch ? assertSafeGitRefOrRemote(input.branch, "branch") : preStatus.branch;
  if (!branch) {
    throw new StudioError("INVALID_ARGUMENT", "当前处于游离 HEAD 或尚未创建任何分支，无法推送");
  }

  if (ctx.dryRun) {
    return {
      pushed: false,
      remote,
      branch,
      summary: `预览 git push -u ${remote} ${branch}（0 实际远端写入）`,
      status: preStatus,
    };
  }

  const gitEnv = buildGitExecEnv(ctx.env);
  const nowIso = input.nowIso ?? new Date().toISOString();

  return await ctx.withWriteLock(async () => {
    const pushRes = await execFileSafe(
      "git",
      ["-C", preStatus.rootPath, "push", "-u", remote, branch],
      { env: gitEnv },
    );
    if (pushRes.exitCode !== 0) {
      const sanitizedErr = sanitizeGitCredentials(`${pushRes.stderr}\n${pushRes.stdout}`.trim());
      throw new StudioError(
        "UPSTREAM_UNREACHABLE",
        `Git 推送远端失败: ${sanitizedErr || "远端拒绝推送或网络不可达"}`,
      );
    }

    const postStatus = await getGitStatus(ctx);
    const summary = sanitizeGitCredentials(
      `${pushRes.stdout}\n${pushRes.stderr}`.trim() || `已推送至 ${remote}/${branch}`,
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: preStatus.libraryId,
      operation: "git:push",
      status: "ok",
      summary: `主动推送本地提交至远端 ${remote}/${branch}`,
      nowIso,
    });

    return {
      pushed: true,
      remote,
      branch,
      summary,
      status: postStatus,
    };
  });
}
