import type { RegisteredLibrary } from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useState } from "react";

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

const cardStyle = {
  backgroundColor: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: 10,
  padding: 18,
  display: "flex",
  flexDirection: "column" as const,
  gap: 12,
};

const inputStyle = {
  padding: "7px 10px",
  borderRadius: 6,
  border: "1px solid #cbd5e1",
  fontSize: 13,
};

const btnStyle = {
  padding: "7px 12px",
  borderRadius: 6,
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
  cursor: "pointer",
  fontSize: 13,
};

const CATEGORY_LABELS: Readonly<Record<GitChangedFileView["category"], string>> = {
  modified: "已修改",
  added: "新增已暂存",
  deleted: "已删除",
  renamed: "已重命名",
  untracked: "未跟踪新文件",
  conflicted: "合并冲突",
};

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
  if (status?.isGitRepo) {
    label = status.hasMergeConflict
      ? `Git 冲突停机 (${status.conflictFiles.length})`
      : `Git ${status.branch ?? "HEAD"} · 变更 ${status.changedFiles.length} · ↑${status.ahead} ↓${status.behind}`;
  }

  return (
    <button
      type="button"
      data-testid="status-bar-git-badge"
      aria-label="状态栏 Git 同步状态"
      onClick={onOpenGitSettings}
      style={{
        padding: "5px 10px",
        borderRadius: 999,
        border: status?.hasMergeConflict ? "1px solid #fca5a5" : "1px solid #cbd5e1",
        backgroundColor: status?.hasMergeConflict ? "#fef2f2" : "#f8fafc",
        color: status?.hasMergeConflict ? "#b91c1c" : "#334155",
        fontSize: 12,
        cursor: "pointer",
      }}
    >
      {label}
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
      setStatusBanner(`已推送本地提交至远端仓库`);
      await onGitMutated?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="可选受控 Git 同步助手" style={cardStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>可选受控 Git 同步助手</h2>
          <p style={{ margin: 0, fontSize: 13, color: "#475569" }}>
            更新第三方 Skill 绝不自动提交
            Git；仅针对您主动勾选的文件执行提交，遇复杂合并冲突立即停机保护现场。
          </p>
        </div>
        <button
          type="button"
          disabled={!activeLibrary || busy}
          onClick={() => void loadGitStatus()}
          style={btnStyle}
        >
          刷新 Git 状态
        </button>
      </div>

      {!activeLibrary ? (
        <div style={{ fontSize: 13, color: "#64748b" }}>尚未激活本地资产库。</div>
      ) : !status?.isGitRepo ? (
        <div
          role="note"
          aria-label="非 Git 普通目录兼容说明"
          style={{
            padding: "10px 12px",
            borderRadius: 8,
            backgroundColor: "#f8fafc",
            border: "1px solid #e2e8f0",
            fontSize: 13,
            color: "#334155",
          }}
        >
          当前活动资产库位于普通非 Git 目录（{activeLibrary.rootPath}），无需配置或初始化 Git
          即可无感使用全部核心管理与离线备份能力。
        </div>
      ) : (
        <>
          {status.hasMergeConflict ? (
            <div
              role="alert"
              aria-label="Git 合并冲突安全停机提示"
              style={{
                padding: 14,
                borderRadius: 8,
                backgroundColor: "#fef2f2",
                border: "1px solid #fca5a5",
                color: "#991b1b",
                fontSize: 13,
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <strong>检测到复杂 Git 合并冲突 · 已立即安全停机</strong>
              <div>
                系统已停止一切自动合并、提交与推送操作以保护本地现场，请使用外部专业 Git
                工具（命令行 <code>git</code>、VS Code 等）解决冲突后再点击“刷新 Git 状态”。
              </div>
              {status.conflictFiles.length > 0 ? (
                <div>冲突文件：{status.conflictFiles.join("、")}</div>
              ) : null}
            </div>
          ) : null}

          {errorBanner ? (
            <div
              role="alert"
              style={{
                padding: "10px 12px",
                borderRadius: 8,
                backgroundColor: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#b91c1c",
                fontSize: 13,
              }}
            >
              {errorBanner}
            </div>
          ) : null}

          {statusBanner ? (
            <output
              style={{
                display: "block",
                padding: "10px 12px",
                borderRadius: 8,
                backgroundColor: "#f0fdf4",
                border: "1px solid #bbf7d0",
                color: "#15803d",
                fontSize: 13,
              }}
            >
              {statusBanner}
            </output>
          ) : null}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
              padding: "10px 12px",
              borderRadius: 8,
              backgroundColor: "#f8fafc",
              border: "1px solid #e2e8f0",
              fontSize: 13,
            }}
          >
            <div>
              当前分支：<strong>{status.branch ?? "游离 HEAD"}</strong>
              {status.remoteUrl ? ` · 远端：${status.remoteUrl}` : " · 尚未配置 origin 远端"} ·
              待推送提交（领先）：<strong>{status.ahead}</strong> · 待拉取提交（落后）：
              <strong>{status.behind}</strong>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                disabled={busy || status.hasMergeConflict}
                onClick={() => void handlePull()}
                style={btnStyle}
              >
                拉取远端更新 (Git Pull)
              </button>
              <button
                type="button"
                disabled={busy || status.hasMergeConflict || !status.remoteUrl}
                onClick={() => void handlePush()}
                style={{
                  ...btnStyle,
                  backgroundColor: "#1d4ed8",
                  color: "#ffffff",
                  border: "none",
                }}
              >
                推送本地提交 (Git Push)
              </button>
            </div>
          </div>

          {/* Changed Files Checklist */}
          <section
            aria-label="Git 变更文件列表"
            style={{ display: "flex", flexDirection: "column", gap: 8 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 14 }}>
                工作区变更文件（共 {status.changedFiles.length} 项 · 已勾选 {selectedFiles.length}{" "}
                项）
              </strong>
              {status.changedFiles.length > 0 ? (
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => setSelectedFiles(status.changedFiles.map((f) => f.path))}
                    style={{ ...btnStyle, padding: "4px 9px", fontSize: 12 }}
                  >
                    全选变更
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedFiles([])}
                    style={{ ...btnStyle, padding: "4px 9px", fontSize: 12 }}
                  >
                    清空勾选
                  </button>
                </div>
              ) : null}
            </div>

            {status.changedFiles.length === 0 ? (
              <div style={{ fontSize: 13, color: "#15803d" }}>工作区干净，无未提交变更文件。</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {status.changedFiles.map((file) => {
                  const checked = selectedFiles.includes(file.path);
                  return (
                    <div
                      key={file.path}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "8px 10px",
                        borderRadius: 6,
                        border: "1px solid #e2e8f0",
                        backgroundColor: checked ? "#eff6ff" : "#ffffff",
                        fontSize: 13,
                      }}
                    >
                      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <input
                          type="checkbox"
                          aria-label={`勾选提交文件 ${file.path}`}
                          disabled={status.hasMergeConflict}
                          checked={checked}
                          onChange={() => toggleFileSelection(file.path)}
                        />
                        <code>{file.path}</code>
                        <span style={{ fontSize: 12, color: "#64748b" }}>
                          ({CATEGORY_LABELS[file.category]})
                        </span>
                      </label>

                      <button
                        type="button"
                        aria-label={`查看文件差异 ${file.path}`}
                        onClick={() => void handleInspectFileDiff(file.path)}
                        style={{ ...btnStyle, padding: "4px 10px", fontSize: 12 }}
                      >
                        查看差异
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {previewDiffFile ? (
            <section
              aria-label="Git 文件差异预览"
              style={{ display: "flex", flexDirection: "column", gap: 6 }}
            >
              <div
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
              >
                <strong style={{ fontSize: 13 }}>差异预览：{previewDiffFile}</strong>
                <button
                  type="button"
                  onClick={() => setPreviewDiffFile(null)}
                  style={{ ...btnStyle, padding: "3px 8px", fontSize: 12 }}
                >
                  关闭差异
                </button>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: 12,
                  borderRadius: 8,
                  backgroundColor: "#0f172a",
                  color: "#f8fafc",
                  fontSize: 12,
                  maxHeight: 220,
                  overflowY: "auto",
                  whiteSpace: "pre-wrap",
                }}
              >
                {previewDiffText}
              </pre>
            </section>
          ) : null}

          <form
            onSubmit={(e) => void handleCommitSelected(e)}
            style={{ display: "flex", gap: 8, alignItems: "center" }}
          >
            <input
              aria-label="Git 提交说明"
              placeholder="输入提交说明（如 feat(skills): 更新自研技能）"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              disabled={busy || status.hasMergeConflict}
              style={{ ...inputStyle, flex: 1 }}
            />
            <button
              type="submit"
              disabled={
                busy ||
                status.hasMergeConflict ||
                selectedFiles.length === 0 ||
                commitMessage.trim().length === 0
              }
              style={{
                ...btnStyle,
                backgroundColor: "#0f766e",
                color: "#ffffff",
                border: "none",
              }}
            >
              提交所选文件 ({selectedFiles.length})
            </button>
          </form>
        </>
      )}
    </section>
  );
}
