import type { AssetId, AssetKind, AuthoringMode, SkillAuditReport } from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useState } from "react";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { StatusBadge, StudioIcon } from "./StudioIcons";

interface FileTreeNode {
  readonly relativePath: string;
  readonly name: string;
  readonly entryType: "file" | "directory";
  readonly sizeBytes: number;
}

interface FileTreeResponse {
  readonly writable: boolean;
  readonly activeStableSnapshotId: string | null;
  readonly entries: FileTreeNode[];
}

interface TextFileResponse {
  readonly relativePath: string;
  readonly content: string;
  readonly writable: boolean;
  readonly isMarkdown: boolean;
}

interface DevStableDiffResponse {
  readonly hasActiveSnapshot: boolean;
  readonly hasChanges: boolean;
  readonly files: Array<{ path: string; status: string; unifiedPatch: string }>;
}

interface SnapshotListResponse {
  readonly activeStableSnapshotId: string | null;
  readonly snapshots: Array<{
    snapshot: { snapshotId: string; versionLabel: string; publishedAt: string; note?: string };
    isActive: boolean;
  }>;
}

export interface SkillEditorPanelProps {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly authoringMode: AuthoringMode;
  readonly externalSelectedFile?: string | null;
  readonly onAssetForked: (newAssetId: AssetId, sourceRef: string) => Promise<void> | void;
  readonly onMutated: () => Promise<void> | void;
}

function renderPatchLines(unifiedPatch: string): ReactElement[] {
  const occurrence = new Map<string, number>();
  return unifiedPatch.split("\n").map((line) => {
    const count = (occurrence.get(line) ?? 0) + 1;
    occurrence.set(line, count);
    const key = `${count}:${line}`;
    const isAdd = line.startsWith("+") && !line.startsWith("+++");
    const isDel = line.startsWith("-") && !line.startsWith("---");
    const isHunk = line.startsWith("@@");
    const lineClass = isAdd
      ? "ag-diff-line ag-diff-line--add"
      : isDel
        ? "ag-diff-line ag-diff-line--del"
        : isHunk
          ? "ag-diff-line ag-diff-line--hunk"
          : "ag-diff-line";
    return (
      <div key={key} className={lineClass}>
        {line}
      </div>
    );
  });
}

/**
 * Skill editor panel: IDE three-column file tree with draft file/folder CRUD, rich Markdown preview,
 * draft vs formal version diff, external editor launch, readonly fork banner, and pre-audited publish modal.
 */
export function SkillEditorPanel(props: SkillEditorPanelProps): ReactElement {
  const {
    assetId,
    skillName,
    kind,
    authoringMode,
    externalSelectedFile,
    onAssetForked,
    onMutated,
  } = props;
  const isReadonly = kind === "external" || authoringMode === "readonly";

  const [tree, setTree] = useState<FileTreeResponse | null>(null);
  const [selectedPath, setSelectedPath] = useState("SKILL.md");
  const [content, setContent] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [diff, setDiff] = useState<DevStableDiffResponse | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotListResponse | null>(null);

  // Draft file-tree CRUD state
  const [entryActionMode, setEntryActionMode] = useState<
    "create-file" | "create-dir" | "rename" | null
  >(null);
  const [entryPathInput, setEntryPathInput] = useState("");

  // Publish formal snapshot modal & pre-publish audit state
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishLabel, setPublishLabel] = useState("");
  const [publishNote, setPublishNote] = useState("");
  const [publishAudit, setPublishAudit] = useState<SkillAuditReport | null>(null);
  const [allowCompatWarnings, setAllowCompatWarnings] = useState(false);

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTreeAndSnapshots = useCallback(async () => {
    const treeResp = await window.skillStudio.invoke<FileTreeResponse>("editor:readTree", {
      assetId,
    });
    if (treeResp.ok && treeResp.data) {
      setTree(treeResp.data);
    } else {
      setError(treeResp.error?.message ?? "读取技能文件列表失败");
    }
    if (!isReadonly) {
      const snapResp = await window.skillStudio.invoke<SnapshotListResponse>("snapshot:list", {
        assetId,
      });
      if (snapResp.ok && snapResp.data) {
        setSnapshots(snapResp.data);
      }
    }
  }, [assetId, isReadonly]);

  const loadFile = useCallback(
    async (relativePath: string) => {
      const resp = await window.skillStudio.invoke<TextFileResponse>("editor:readFile", {
        assetId,
        relativePath,
      });
      if (resp.ok && resp.data) {
        setContent(resp.data.content);
        setIsDirty(false);
      } else {
        setError(resp.error?.message ?? "读取文件失败");
      }
    },
    [assetId],
  );

  useEffect(() => {
    setSelectedPath("SKILL.md");
    setDiff(null);
    setEntryActionMode(null);
    setMessage(null);
    setError(null);
    void loadTreeAndSnapshots();
    void loadFile("SKILL.md");
  }, [loadFile, loadTreeAndSnapshots]);

  useEffect(() => {
    if (externalSelectedFile && externalSelectedFile !== selectedPath) {
      setSelectedPath(externalSelectedFile);
      void loadFile(externalSelectedFile);
    }
  }, [externalSelectedFile, loadFile, selectedPath]);

  async function handleSave(): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke("editor:saveFile", {
      assetId,
      relativePath: selectedPath,
      content,
    });
    if (!resp.ok) {
      setError(resp.error?.message ?? "保存草稿失败");
      return;
    }
    setIsDirty(false);
    setMessage(`已保存草稿文件：${selectedPath}（当前生效的正式版不受影响）`);
    await loadTreeAndSnapshots();
    await onMutated();
  }

  async function handleEntryFormSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const targetPath = entryPathInput.trim();
    if (!entryActionMode || !targetPath) return;
    setError(null);
    setMessage(null);

    if (entryActionMode === "create-file" || entryActionMode === "create-dir") {
      const entryType = entryActionMode === "create-dir" ? "directory" : "file";
      const resp = await window.skillStudio.invoke("editor:createEntry", {
        assetId,
        relativePath: targetPath,
        entryType,
      });
      if (!resp.ok) {
        setError(resp.error?.message ?? "新建草稿文件或文件夹失败");
        return;
      }
      setEntryActionMode(null);
      setEntryPathInput("");
      await loadTreeAndSnapshots();
      if (entryType === "file") {
        setSelectedPath(targetPath);
        await loadFile(targetPath);
      }
      setMessage(
        entryType === "file" ? `已新建草稿文件：${targetPath}` : `已新建草稿文件夹：${targetPath}`,
      );
      await onMutated();
      return;
    }

    if (entryActionMode === "rename") {
      const resp = await window.skillStudio.invoke("editor:renameEntry", {
        assetId,
        fromRelativePath: selectedPath,
        toRelativePath: targetPath,
      });
      if (!resp.ok) {
        setError(resp.error?.message ?? "重命名草稿文件失败");
        return;
      }
      setEntryActionMode(null);
      setEntryPathInput("");
      await loadTreeAndSnapshots();
      setSelectedPath(targetPath);
      await loadFile(targetPath);
      setMessage(`已将 ${selectedPath} 重命名为 ${targetPath}`);
      await onMutated();
    }
  }

  async function handleDeleteCurrentFile(): Promise<void> {
    if (selectedPath === "SKILL.md") {
      setError("主说明文件 SKILL.md 不能删除");
      return;
    }
    setError(null);
    const deletedPath = selectedPath;
    const resp = await window.skillStudio.invoke("editor:deleteEntry", {
      assetId,
      relativePath: deletedPath,
    });
    if (!resp.ok) {
      setError(resp.error?.message ?? "删除草稿文件失败");
      return;
    }
    setSelectedPath("SKILL.md");
    await loadTreeAndSnapshots();
    await loadFile("SKILL.md");
    setMessage(`已从草稿中删除：${deletedPath}（已生效的正式版不受影响）`);
    await onMutated();
  }

  async function handleDiff(): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<DevStableDiffResponse>("editor:diffDevVsStable", {
      assetId,
    });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "生成差异对比失败");
      return;
    }
    setDiff(resp.data);
  }

  async function handleOpenExternal(): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke("editor:openExternal", {
      assetId,
      relativePath: selectedPath,
    });
    if (!resp.ok) {
      setError(resp.error?.message ?? "唤起外部编辑器失败");
      return;
    }
    setMessage("已在外部编辑器中打开该文件");
  }

  async function handleFork(): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<{
      asset: { assetId: AssetId; sourceRef: string };
    }>("asset:forkAdapted", { assetId });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "创建我的修改版失败");
      return;
    }
    await onAssetForked(resp.data.asset.assetId, resp.data.asset.sourceRef);
  }

  async function handleOpenPublishModal(): Promise<void> {
    setError(null);
    setAllowCompatWarnings(false);
    setPublishOpen(true);
    const auditResp = await window.skillStudio.invoke<SkillAuditReport>("audit:run", {
      assetId,
    });
    if (auditResp.ok && auditResp.data) {
      setPublishAudit(auditResp.data);
    } else {
      setPublishAudit(null);
    }
  }

  async function handlePublish(): Promise<void> {
    setError(null);
    if (isDirty) {
      const saveResp = await window.skillStudio.invoke("editor:saveFile", {
        assetId,
        relativePath: selectedPath,
        content,
      });
      if (!saveResp.ok) {
        setError(saveResp.error?.message ?? "保存未落盘草稿失败，已停止保存正式版");
        return;
      }
      setIsDirty(false);
    }
    const resp = await window.skillStudio.invoke<{
      snapshot: { versionLabel: string; snapshotId: string };
    }>("snapshot:publish", {
      assetId,
      allowCompatWarnings,
      ...(publishLabel.trim() ? { versionLabel: publishLabel.trim() } : {}),
      ...(publishNote.trim() ? { note: publishNote.trim() } : {}),
    });
    if (!resp.ok || !resp.data) {
      const auditFromErr = resp.error?.details?.audit as SkillAuditReport | undefined;
      if (auditFromErr) {
        setPublishAudit(auditFromErr);
      }
      setError(resp.error?.message ?? "保存为正式版失败");
      return;
    }
    setPublishOpen(false);
    setPublishLabel("");
    setPublishNote("");
    setPublishAudit(null);
    setDiff(null);
    setMessage(`已保存为正式版 ${resp.data.snapshot.versionLabel}`);
    await loadTreeAndSnapshots();
    await onMutated();
  }

  const activeSnapshot = snapshots?.snapshots.find((s) => s.isActive) ?? null;
  const allEntries = tree?.entries ?? [];
  const fileEntries = allEntries.filter((e) => e.entryType === "file");
  const dirEntries = allEntries.filter((e) => e.entryType === "directory");

  const hasPublishBlocker =
    !isDirty &&
    publishAudit !== null &&
    (publishAudit.highestLevel === "fatal" ||
      publishAudit.highestLevel === "security" ||
      publishAudit.issues.some((i) => i.tier === "compat" && i.severity === "error"));

  const hasPureCompatWarnings =
    !hasPublishBlocker &&
    publishAudit !== null &&
    publishAudit.issues.some((i) => i.tier === "compat" && i.severity === "warning");

  return (
    <section aria-label="资产文档编辑器" className="ag-card">
      <div className="ag-row-between">
        <div className="ag-row">
          <StudioIcon name="file-code" size={16} />
          <h2 className="ag-section-title">文档阅读与编辑：{skillName}</h2>
          <code>{selectedPath}</code>
        </div>
        {!isReadonly ? (
          <StatusBadge tone={activeSnapshot ? "success" : "neutral"} mono={Boolean(activeSnapshot)}>
            当前生效正式版：{activeSnapshot ? activeSnapshot.snapshot.versionLabel : "尚未保存"}
          </StatusBadge>
        ) : null}
      </div>

      {isReadonly ? (
        <div role="note" aria-label="只读原版提示" className="ag-banner ag-banner--warning">
          <span>
            这是收藏的第三方原版技能（只读保护）：如需按自己习惯修改，可一键创建“我的修改版”。
          </span>
          <button type="button" onClick={() => void handleFork()} className="ag-btn ag-btn--sm">
            创建我的修改版
          </button>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{error}</span>
        </div>
      ) : null}

      {message ? <output className="ag-banner ag-banner--success">{message}</output> : null}

      {!isReadonly ? (
        <div className="ag-row-between">
          <div className="ag-row" style={{ gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                setEntryActionMode("create-file");
                setEntryPathInput("references/guide.md");
              }}
              className="ag-btn ag-btn--sm"
            >
              + 新建文件
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryActionMode("create-dir");
                setEntryPathInput("references");
              }}
              className="ag-btn ag-btn--sm"
            >
              + 新建文件夹
            </button>
            {selectedPath !== "SKILL.md" ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEntryActionMode("rename");
                    setEntryPathInput(selectedPath);
                  }}
                  className="ag-btn ag-btn--sm"
                >
                  重命名当前文件
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteCurrentFile()}
                  className="ag-btn ag-btn--sm ag-btn--danger-outline"
                >
                  删除当前文件
                </button>
              </>
            ) : null}
          </div>
          <span className="ag-muted">
            修改草稿不会影响正在使用的正式版，测试满意后再点“保存为正式版”
          </span>
        </div>
      ) : null}

      {entryActionMode ? (
        <form onSubmit={(e) => void handleEntryFormSubmit(e)} className="ag-subcard">
          <div className="ag-row">
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>
              {entryActionMode === "create-file"
                ? "新建文本文件（相对路径）："
                : entryActionMode === "create-dir"
                  ? "新建子文件夹（相对路径）："
                  : `重命名 ${selectedPath} 为：`}
            </span>
            <input
              aria-label="草稿文件相对路径"
              value={entryPathInput}
              onChange={(e) => setEntryPathInput(e.target.value)}
              placeholder="例如 references/checklist.md 或 scripts/check.mjs"
              className="ag-input ag-mono"
              style={{ flex: 1 }}
            />
            <button
              type="submit"
              disabled={entryPathInput.trim().length === 0}
              className="ag-btn ag-btn--primary ag-btn--sm"
            >
              确认
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryActionMode(null);
                setEntryPathInput("");
              }}
              className="ag-btn ag-btn--sm"
            >
              取消
            </button>
          </div>
        </form>
      ) : null}

      <div className="ag-editor-grid">
        <nav aria-label="资产文件树" className="ag-file-tree">
          {dirEntries.map((dir) => (
            <div
              key={`dir:${dir.relativePath}`}
              className="ag-muted ag-mono"
              style={{ padding: "3px 8px", fontSize: 11 }}
            >
              📁 {dir.relativePath}/
            </div>
          ))}
          {fileEntries.map((entry) => {
            const active = entry.relativePath === selectedPath;
            return (
              <button
                key={entry.relativePath}
                type="button"
                onClick={() => {
                  setSelectedPath(entry.relativePath);
                  void loadFile(entry.relativePath);
                }}
                className={`ag-file-tree__btn${active ? " ag-file-tree__btn--active" : ""}`}
              >
                {entry.relativePath}
              </button>
            );
          })}
        </nav>

        <textarea
          aria-label="Markdown 源码编辑器"
          value={content}
          readOnly={isReadonly}
          onChange={(e) => {
            setContent(e.target.value);
            setIsDirty(true);
          }}
          rows={18}
          className="ag-textarea ag-code-editor"
        />

        <section aria-label="Markdown 实时预览" className="ag-md-preview">
          <MarkdownRenderer markdown={content} />
        </section>
      </div>

      {!isReadonly ? (
        <div className="ag-row">
          <button
            type="button"
            disabled={!isDirty}
            onClick={() => void handleSave()}
            className="ag-btn ag-btn--primary"
          >
            保存草稿
          </button>
          <button type="button" onClick={() => void handleDiff()} className="ag-btn">
            对比草稿与正式版
          </button>
          <button type="button" onClick={() => void handleOpenExternal()} className="ag-btn">
            在外部编辑器中打开
          </button>
          <button
            type="button"
            onClick={() => void handleOpenPublishModal()}
            className="ag-btn ag-btn--soft"
          >
            保存为正式版
          </button>
        </div>
      ) : null}

      {diff ? (
        <section aria-label="开发态与稳定快照差异" className="ag-stack-sm">
          <strong style={{ fontSize: 12.5 }}>
            {diff.hasChanges
              ? `当前草稿相对${diff.hasActiveSnapshot ? "已生效正式版" : "初始空白状态"}有 ${diff.files.length} 个文件改动`
              : "当前草稿与已生效正式版内容完全一致"}
          </strong>
          {diff.files.map((f) => (
            <div key={f.path} className="ag-diff-file">
              <div className="ag-diff-file__header">
                <strong className="ag-mono">{f.path}</strong>
                <StatusBadge tone="primary">{f.status}</StatusBadge>
              </div>
              <pre className="ag-diff-pre">{renderPatchLines(f.unifiedPatch)}</pre>
            </div>
          ))}
        </section>
      ) : null}

      {publishOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="发布稳定快照"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal">
            <h3 className="ag-modal__title">
              保存为正式版：<code>{skillName}</code>
            </h3>
            <p className="ag-secondary" style={{ margin: 0 }}>
              将把当前草稿保存为一个随时可回退的正式版，并自动更新正在使用此技能的工具；不会自动执行
              Git 提交或推送。
            </p>
            {isDirty ? (
              <p role="status" className="ag-banner ag-banner--info" style={{ margin: 0 }}>
                检测到当前文件（<code>{selectedPath}</code>
                ）有未保存的草稿改动，确认时将先自动保存草稿再生成正式版。
              </p>
            ) : null}

            {publishAudit && !isDirty ? (
              publishAudit.issues.length === 0 ? (
                <div className="ag-banner ag-banner--success">
                  <span>安全与质量体检通过（无安全隐患、无跨工具兼容性问题）。</span>
                </div>
              ) : (
                <div
                  className={
                    hasPublishBlocker
                      ? "ag-banner ag-banner--danger ag-banner--stack"
                      : "ag-banner ag-banner--warning ag-banner--stack"
                  }
                >
                  <strong>
                    {hasPublishBlocker
                      ? "发现必须先修复的问题，暂不能保存为正式版："
                      : "发现跨工具兼容性小提醒："}
                  </strong>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                    {publishAudit.issues.map((issue) => (
                      <li key={`${issue.ruleId}:${issue.file}:${issue.line ?? 0}:${issue.message}`}>
                        <strong>{issue.title}</strong>（<code>{issue.file}</code>
                        {issue.line ? ` 第 ${issue.line} 行` : ""}）：{issue.message}{" "}
                        <span className="ag-muted">建议：{issue.remediation}</span>
                      </li>
                    ))}
                  </ul>
                  {hasPureCompatWarnings ? (
                    <label className="ag-checkbox-label" style={{ color: "var(--ag-fg)" }}>
                      <input
                        type="checkbox"
                        checked={allowCompatWarnings}
                        onChange={(e) => setAllowCompatWarnings(e.target.checked)}
                      />
                      <span>我已了解上述兼容小提醒，仍继续保存为正式版</span>
                    </label>
                  ) : null}
                </div>
              )
            ) : null}

            <input
              aria-label="快照版本标签"
              placeholder="版本号，例如 v0.2.0"
              value={publishLabel}
              onChange={(e) => setPublishLabel(e.target.value)}
              className="ag-input ag-mono"
            />
            <input
              aria-label="发布说明"
              placeholder="一句话记录这次改了什么（可选）"
              value={publishNote}
              onChange={(e) => setPublishNote(e.target.value)}
              className="ag-input"
            />
            <div className="ag-modal__footer">
              <button type="button" onClick={() => setPublishOpen(false)} className="ag-btn">
                取消
              </button>
              <button
                type="button"
                disabled={hasPublishBlocker || (hasPureCompatWarnings && !allowCompatWarnings)}
                onClick={() => void handlePublish()}
                className="ag-btn ag-btn--primary"
              >
                确认保存正式版
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
