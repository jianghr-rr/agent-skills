import type { RegisteredLibrary } from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useState } from "react";
import { type SemanticBadgeTone, StatusBadge, StudioIcon } from "./StudioIcons";

export interface GitChangedFileView {
  readonly path: string;
  readonly indexStatus: string;
  readonly worktreeStatus: string;
  readonly category: "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted";
}

export interface GitLibraryStatusView {
  readonly isGitRepo: boolean;
  readonly libraryId: string;
  readonly rootPath: string;
  readonly branch: string | null;
  readonly upstreamBranch: string | null;
  readonly remoteUrl: string | null;
  readonly ahead: number;
  readonly behind: number;
  readonly hasMergeConflict: boolean;
  readonly conflictFiles: string[];
  readonly changedFiles: GitChangedFileView[];
  readonly commitPlanDigest: string | null;
  readonly pushPlanDigest: string | null;
}

interface GitFileDiffView {
  readonly isGitRepo: boolean;
  readonly filePath: string | null;
  readonly diffText: string;
}

interface GitCommitResultView {
  readonly committed: boolean;
  readonly commitSha: string | null;
  readonly committedFiles: string[];
  readonly message: string;
}

export interface GitSyncPanelProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onGitMutated?: () => Promise<void>;
}

const CATEGORY_LABELS: Readonly<Record<GitChangedFileView["category"], string>> = {
  modified: "已修改",
  added: "新增已暂存",
  deleted: "已删除",
  renamed: "已重命名",
  untracked: "未跟踪新文件",
  conflicted: "合并冲突",
};

const CATEGORY_TONES: Readonly<Record<GitChangedFileView["category"], SemanticBadgeTone>> = {
  modified: "primary",
  added: "success",
  deleted: "danger",
  renamed: "accent",
  untracked: "neutral",
  conflicted: "danger",
};

function renderGitDiffLines(diffText: string): ReactElement[] {
  const occurrence = new Map<string, number>();
  return diffText.split("\n").map((line) => {
    const count = (occurrence.get(line) ?? 0) + 1;
    occurrence.set(line, count);
    const key = `${count}:${line}`;
    const isAdd = line.startsWith("+") && !line.startsWith("+++");
    const isDel = line.startsWith("-") && !line.startsWith("---");
    const isHunk = line.startsWith("@@");
    const cls = isAdd
      ? "ag-diff-line ag-diff-line--add"
      : isDel
        ? "ag-diff-line ag-diff-line--del"
        : isHunk
          ? "ag-diff-line ag-diff-line--hunk"
          : "ag-diff-line";
    return (
      <div key={key} className={cls}>
        {line}
      </div>
    );
  });
}

export function GitStatusBarBadge(props: {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onOpenGitSettings: () => void;
}): ReactElement | null {
  const { activeLibrary, onOpenGitSettings } = props;
  const [status, setStatus] = useState<GitLibraryStatusView | null>(null);

  useEffect(() => {
    if (!activeLibrary) {
      setStatus(null);
      return;
    }
    void window.skillStudio.invoke<GitLibraryStatusView>("git:getStatus").then((resp) => {
      if (resp.ok && resp.data) {
        setStatus(resp.data);
      }
    });
  }, [activeLibrary]);

  if (!activeLibrary) {
    return null;
  }

  let label = "本地非 Git 目录";
  let tooltip = "当前为普通本地目录（点击前往「设置」查看备份或关联 Git）";
  if (status?.isGitRepo) {
    if (status.hasMergeConflict) {
      label = `Git 冲突停机 (${status.conflictFiles.length})`;
      tooltip = "检测到 Git 合并冲突，点击前往「设置」处理";
    } else {
      label = `Git ${status.branch ?? "HEAD"} · 变更 ${status.changedFiles.length} · ↑${status.ahead} ↓${status.behind}`;
      tooltip = "点击前往「设置」使用 Git 同步助手提交、拉取或推送";
    }
  }

  const isConflict = Boolean(status?.hasMergeConflict);
  const isGit = Boolean(status?.isGitRepo);
  const toneClass = isConflict
    ? " ag-topbar__git-btn--conflict"
    : isGit
      ? " ag-topbar__git-btn--git"
      : "";

  return (
    <button
      type="button"
      data-testid="status-bar-git-badge"
      aria-label="状态栏 Git 同步状态"
      title={tooltip}
      onClick={onOpenGitSettings}
      className={`ag-topbar__git-btn${toneClass}`}
    >
      <StudioIcon name={isConflict ? "alert" : "git-branch"} size={13} />
      <span className={isGit ? "ag-mono" : undefined}>{label}</span>
    </button>
  );
}

export function GitSyncPanel(props: GitSyncPanelProps): ReactElement {
  const { activeLibrary, onGitMutated } = props;

  const [status, setStatus] = useState<GitLibraryStatusView | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [previewDiffFile, setPreviewDiffFile] = useState<string | null>(null);
  const [previewDiffText, setPreviewDiffText] = useState<string>("");
  const [commitMessage, setCommitMessage] = useState<string>("");

  const [busy, setBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const loadGitStatus = useCallback(async () => {
    if (!activeLibrary) {
      setStatus(null);
      setSelectedFiles([]);
      return;
    }
    const resp = await window.skillStudio.invoke<GitLibraryStatusView>("git:getStatus");
    if (resp.ok && resp.data) {
      const nextStatus = resp.data;
      setStatus(nextStatus);
      const validSet = new Set(nextStatus.changedFiles.map((f) => f.path));
      setSelectedFiles((prev) => prev.filter((p) => validSet.has(p)));
    }
  }, [activeLibrary]);

  useEffect(() => {
    void loadGitStatus();
  }, [loadGitStatus]);

  function toggleFileSelection(filePath: string): void {
    setSelectedFiles((prev) =>
      prev.includes(filePath) ? prev.filter((p) => p !== filePath) : [...prev, filePath],
    );
  }

  async function handleInspectFileDiff(filePath: string): Promise<void> {
    setErrorBanner(null);
    const resp = await window.skillStudio.invoke<GitFileDiffView>("git:getFileDiff", {
      filePath,
    });
    if (!resp.ok || !resp.data) {
      setErrorBanner(resp.error?.message ?? "读取文件差异失败");
      return;
    }
    setPreviewDiffFile(filePath);
    setPreviewDiffText(resp.data.diffText || "（无可见文本差异）");
  }

  async function handleCommitSelected(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!status?.commitPlanDigest || selectedFiles.length === 0 || !commitMessage.trim()) {
      return;
    }
    setErrorBanner(null);
    setStatusBanner(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<GitCommitResultView>("git:commitSelected", {
        files: selectedFiles,
        message: commitMessage.trim(),
        planDigest: status.commitPlanDigest,
      });
      if (!resp.ok || !resp.data) {
        setErrorBanner(resp.error?.message ?? "Git 勾选提交失败");
        await loadGitStatus();
        return;
      }
      setCommitMessage("");
      setSelectedFiles([]);
      setPreviewDiffFile(null);
      setStatusBanner(
        `已主动提交所选的 ${resp.data.committedFiles.length} 个文件（${resp.data.commitSha?.slice(0, 10) ?? ""}）：${resp.data.message}`,
      );
      await loadGitStatus();
      await onGitMutated?.();
    } finally {
      setBusy(false);
    }
  }

  async function handlePull(): Promise<void> {
    setErrorBanner(null);
    setStatusBanner(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<{ summary: string }>("git:pull", {
        remote: "origin",
      });
      await loadGitStatus();
      if (!resp.ok) {
        setErrorBanner(resp.error?.message ?? "Git 拉取失败");
        return;
      }
      setStatusBanner(`已完成远端拉取同步：${resp.data?.summary ?? "最新状态"}`);
      await onGitMutated?.();
    } finally {
      setBusy(false);
    }
  }

  async function handlePush(): Promise<void> {
    if (!status?.pushPlanDigest) return;
    setErrorBanner(null);
    setStatusBanner(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<{ summary: string }>("git:push", {
        remote: "origin",
        ...(status.branch ? { branch: status.branch } : {}),
        planDigest: status.pushPlanDigest,
      });
      await loadGitStatus();
      if (!resp.ok) {
        setErrorBanner(resp.error?.message ?? "Git 推送失败");
        return;
      }
      setStatusBanner("已推送本地提交至远端仓库");
      await onGitMutated?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="可选受控 Git 同步助手" className="ag-card">
      <div className="ag-section-header">
        <div>
          <h2 className="ag-section-title">可选受控 Git 同步助手</h2>
          <p className="ag-section-subtitle">
            更新第三方 Skill 绝不自动提交
            Git；仅针对您主动勾选的文件执行提交，遇复杂合并冲突立即停机保护现场。
          </p>
        </div>
        <button
          type="button"
          disabled={!activeLibrary || busy}
          onClick={() => void loadGitStatus()}
          className="ag-btn ag-btn--sm"
        >
          <StudioIcon name="refresh" size={13} />
          <span>刷新 Git 状态</span>
        </button>
      </div>

      {!activeLibrary ? (
        <div className="ag-muted">尚未激活本地资产库。</div>
      ) : !status?.isGitRepo ? (
        <div
          role="note"
          aria-label="非 Git 普通目录兼容说明"
          className="ag-banner ag-banner--neutral"
        >
          <span>
            当前活动资产库位于普通非 Git 目录（<code>{activeLibrary.rootPath}</code>
            ），无需配置或初始化 Git 即可无感使用全部核心管理与离线备份能力。
          </span>
        </div>
      ) : (
        <>
          {status.hasMergeConflict ? (
            <div
              role="alert"
              aria-label="Git 合并冲突安全停机提示"
              className="ag-banner ag-banner--danger ag-banner--stack"
            >
              <strong>检测到复杂 Git 合并冲突 · 已立即安全停机</strong>
              <div>
                系统已停止一切自动合并、提交与推送操作以保护本地现场，请使用外部专业 Git
                工具（命令行 <code>git</code>、VS Code 等）解决冲突后再点击“刷新 Git 状态”。
              </div>
              {status.conflictFiles.length > 0 ? (
                <div>
                  冲突文件：<code>{status.conflictFiles.join("、")}</code>
                </div>
              ) : null}
            </div>
          ) : null}

          {errorBanner ? (
            <div role="alert" className="ag-banner ag-banner--danger">
              <span>{errorBanner}</span>
            </div>
          ) : null}

          {statusBanner ? (
            <output className="ag-banner ag-banner--success">{statusBanner}</output>
          ) : null}

          <div className="ag-subcard">
            <div className="ag-row-between">
              <div className="ag-secondary">
                当前分支：<code>{status.branch ?? "游离 HEAD"}</code>
                {status.remoteUrl ? (
                  <>
                    {" · 远端："}
                    <code>{status.remoteUrl}</code>
                  </>
                ) : (
                  " · 尚未配置 origin 远端"
                )}
                {" · 待推送提交（领先）："}
                <strong>{status.ahead}</strong>
                {" · 待拉取提交（落后）："}
                <strong>{status.behind}</strong>
              </div>
              <div className="ag-row">
                <button
                  type="button"
                  disabled={busy || status.hasMergeConflict}
                  onClick={() => void handlePull()}
                  className="ag-btn ag-btn--sm"
                >
                  拉取远端更新 (Git Pull)
                </button>
                <button
                  type="button"
                  disabled={busy || status.hasMergeConflict || !status.remoteUrl}
                  onClick={() => void handlePush()}
                  className="ag-btn ag-btn--primary ag-btn--sm"
                >
                  推送本地提交 (Git Push)
                </button>
              </div>
            </div>
          </div>

          <section aria-label="Git 变更文件列表" className="ag-stack-sm">
            <div className="ag-row-between">
              <strong style={{ fontSize: 13.5 }}>
                工作区变更文件（共 {status.changedFiles.length} 项 · 已勾选 {selectedFiles.length}{" "}
                项）
              </strong>
              {status.changedFiles.length > 0 ? (
                <div className="ag-row">
                  <button
                    type="button"
                    onClick={() => setSelectedFiles(status.changedFiles.map((f) => f.path))}
                    className="ag-btn ag-btn--sm"
                  >
                    全选变更
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedFiles([])}
                    className="ag-btn ag-btn--sm"
                  >
                    清空勾选
                  </button>
                </div>
              ) : null}
            </div>

            {status.changedFiles.length === 0 ? (
              <div style={{ fontSize: 13, color: "var(--ag-success)" }}>
                工作区干净，无未提交变更文件。
              </div>
            ) : (
              <div className="ag-stack-sm">
                {status.changedFiles.map((file) => {
                  const checked = selectedFiles.includes(file.path);
                  return (
                    <div
                      key={file.path}
                      className={`ag-subcard${checked ? " ag-subcard--selected" : ""}`}
                    >
                      <div className="ag-row-between">
                        <label className="ag-checkbox-label">
                          <input
                            type="checkbox"
                            aria-label={`勾选提交文件 ${file.path}`}
                            disabled={status.hasMergeConflict}
                            checked={checked}
                            onChange={() => toggleFileSelection(file.path)}
                          />
                          <code>{file.path}</code>
                          <StatusBadge tone={CATEGORY_TONES[file.category]}>
                            {CATEGORY_LABELS[file.category]}
                          </StatusBadge>
                        </label>

                        <button
                          type="button"
                          aria-label={`查看文件差异 ${file.path}`}
                          onClick={() => void handleInspectFileDiff(file.path)}
                          className="ag-btn ag-btn--sm"
                        >
                          查看差异
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {previewDiffFile ? (
            <section aria-label="Git 文件差异预览" className="ag-diff-file">
              <div className="ag-diff-file__header">
                <strong>
                  差异预览：<code>{previewDiffFile}</code>
                </strong>
                <button
                  type="button"
                  onClick={() => setPreviewDiffFile(null)}
                  className="ag-btn ag-btn--sm"
                >
                  关闭差异
                </button>
              </div>
              <pre className="ag-diff-pre" style={{ maxHeight: 220, overflowY: "auto" }}>
                {renderGitDiffLines(previewDiffText)}
              </pre>
            </section>
          ) : null}

          <form onSubmit={(e) => void handleCommitSelected(e)} className="ag-row">
            <input
              aria-label="Git 提交说明"
              placeholder="输入提交说明（如 feat(skills): 更新自研技能）"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              disabled={busy || status.hasMergeConflict}
              className="ag-input"
              style={{ flex: 1, minWidth: 240 }}
            />
            <button
              type="submit"
              disabled={
                busy ||
                status.hasMergeConflict ||
                selectedFiles.length === 0 ||
                commitMessage.trim().length === 0
              }
              className="ag-btn ag-btn--accent"
            >
              提交所选文件 ({selectedFiles.length})
            </button>
          </form>
        </>
      )}
    </section>
  );
}
