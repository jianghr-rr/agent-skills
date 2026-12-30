import type { AssetId, AssetKind, AuthoringMode } from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";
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
  readonly onAssetForked: (newAssetId: AssetId, sourceRef: string) => Promise<void> | void;
  readonly onMutated: () => Promise<void> | void;
}

function renderMarkdownPreview(markdown: string): ReactElement[] {
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const lines = body.split(/\r?\n/);
  const occurrence = new Map<string, number>();
  return lines.map((line) => {
    const count = (occurrence.get(line) ?? 0) + 1;
    occurrence.set(line, count);
    const key = `${count}:${line}`;
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]?.length ?? 1;
      const size = Math.max(13, 21 - level * 2);
      return (
        <div
          key={key}
          style={{
            fontSize: size,
            fontWeight: 700,
            margin: "8px 0 3px",
            color: "var(--ag-fg)",
          }}
        >
          {heading[2]}
        </div>
      );
    }
    if (/^\s*[-*]\s+/.test(line)) {
      return (
        <div key={key} style={{ paddingLeft: 14, color: "var(--ag-fg-secondary)" }}>
          • {line.replace(/^\s*[-*]\s+/, "")}
        </div>
      );
    }
    if (line.trim().length === 0) {
      return <div key={key} style={{ height: 6 }} />;
    }
    return <div key={key}>{line}</div>;
  });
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
 * Skill editor panel: IDE three-column file tree, Markdown editor + preview, dev vs stable diff,
 * external editor launch, readonly banner with adapted fork action, and publish snapshot modal.
 */
export function SkillEditorPanel(props: SkillEditorPanelProps): ReactElement {
  const { assetId, skillName, kind, authoringMode, onAssetForked, onMutated } = props;
  const isReadonly = kind === "external" || authoringMode === "readonly";

  const [tree, setTree] = useState<FileTreeResponse | null>(null);
  const [selectedPath, setSelectedPath] = useState("SKILL.md");
  const [content, setContent] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [diff, setDiff] = useState<DevStableDiffResponse | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotListResponse | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishLabel, setPublishLabel] = useState("");
  const [publishNote, setPublishNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTreeAndSnapshots = useCallback(async () => {
    const treeResp = await window.skillStudio.invoke<FileTreeResponse>("editor:readTree", {
      assetId,
    });
    if (treeResp.ok && treeResp.data) {
      setTree(treeResp.data);
    } else {
      setError(treeResp.error?.message ?? "读取资产文件树失败");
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
    setMessage(null);
    setError(null);
    void loadTreeAndSnapshots();
    void loadFile("SKILL.md");
  }, [loadFile, loadTreeAndSnapshots]);

  async function handleSave(): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke("editor:saveFile", {
      assetId,
      relativePath: selectedPath,
      content,
    });
    if (!resp.ok) {
      setError(resp.error?.message ?? "保存文件失败");
      return;
    }
    setIsDirty(false);
    setMessage(`已保存开发源码：${selectedPath}（稳定快照未受影响）`);
    await loadTreeAndSnapshots();
    await onMutated();
  }

  async function handleDiff(): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<DevStableDiffResponse>("editor:diffDevVsStable", {
      assetId,
    });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "生成差异失败");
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
    setMessage("已唤起外部编辑器");
  }

  async function handleFork(): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<{
      asset: { assetId: AssetId; sourceRef: string };
    }>("asset:forkAdapted", { assetId });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "创建本地改编副本失败");
      return;
    }
    await onAssetForked(resp.data.asset.assetId, resp.data.asset.sourceRef);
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
        setError(saveResp.error?.message ?? "保存未落盘修改失败，已中止发布稳定快照");
        return;
      }
      setIsDirty(false);
    }
    const resp = await window.skillStudio.invoke<{
      snapshot: { versionLabel: string; snapshotId: string };
    }>("snapshot:publish", {
      assetId,
      ...(publishLabel.trim() ? { versionLabel: publishLabel.trim() } : {}),
      ...(publishNote.trim() ? { note: publishNote.trim() } : {}),
    });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "发布稳定快照失败");
      return;
    }
    setPublishOpen(false);
    setPublishLabel("");
    setPublishNote("");
    setDiff(null);
    setMessage(`已发布稳定快照 ${resp.data.snapshot.versionLabel}`);
    await loadTreeAndSnapshots();
    await onMutated();
  }

  const activeSnapshot = snapshots?.snapshots.find((s) => s.isActive) ?? null;
  const fileEntries = tree?.entries.filter((e) => e.entryType === "file") ?? [];

  return (
    <section aria-label="资产文档编辑器" className="ag-card">
      <div className="ag-row-between">
        <div className="ag-row">
          <StudioIcon name="file-code" size={16} />
          <h2 className="ag-section-title">文档编辑：{skillName}</h2>
          <code>{selectedPath}</code>
        </div>
        {!isReadonly ? (
          <StatusBadge tone={activeSnapshot ? "success" : "neutral"} mono={Boolean(activeSnapshot)}>
            当前生效稳定快照：
            {activeSnapshot ? activeSnapshot.snapshot.versionLabel : "尚未发布"}
          </StatusBadge>
        ) : null}
      </div>

      {isReadonly ? (
        <div role="note" aria-label="只读原版提示" className="ag-banner ag-banner--warning">
          <span>第三方原版资产（只读）：如需定制请创建拥有独立身份的本地改编副本。</span>
          <button type="button" onClick={() => void handleFork()} className="ag-btn ag-btn--sm">
            创建本地改编副本
          </button>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{error}</span>
        </div>
      ) : null}

      {message ? <output className="ag-banner ag-banner--success">{message}</output> : null}

      <div className="ag-editor-grid">
        <nav aria-label="资产文件树" className="ag-file-tree">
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
          {renderMarkdownPreview(content)}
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
            保存开发源码
          </button>
          <button type="button" onClick={() => void handleDiff()} className="ag-btn">
            对比开发态与稳定快照
          </button>
          <button type="button" onClick={() => void handleOpenExternal()} className="ag-btn">
            在外部编辑器中打开
          </button>
          <button
            type="button"
            onClick={() => setPublishOpen(true)}
            className="ag-btn ag-btn--soft"
          >
            发布稳定快照
          </button>
        </div>
      ) : null}

      {diff ? (
        <section aria-label="开发态与稳定快照差异" className="ag-stack-sm">
          <strong style={{ fontSize: 12.5 }}>
            {diff.hasChanges
              ? `开发源码相对${diff.hasActiveSnapshot ? "当前稳定快照" : "空快照"}存在 ${diff.files.length} 个文件差异`
              : "开发源码与当前稳定快照完全一致"}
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
          <div className="ag-modal ag-modal--sm">
            <h3 className="ag-modal__title">
              发布稳定快照：<code>{skillName}</code>
            </h3>
            <p className="ag-secondary" style={{ margin: 0 }}>
              将冻结当前开发源码为不可变稳定快照，并原子切换稳定模式宿主的生效版本；不会自动执行 Git
              提交或推送。
            </p>
            {isDirty ? (
              <p role="status" className="ag-banner ag-banner--info" style={{ margin: 0 }}>
                检测到当前文件（<code>{selectedPath}</code>
                ）有未保存修改，确认发布时将先自动保存再冻结快照。
              </p>
            ) : null}
            <input
              aria-label="快照版本标签"
              placeholder="例如 v0.2.0"
              value={publishLabel}
              onChange={(e) => setPublishLabel(e.target.value)}
              className="ag-input ag-mono"
            />
            <input
              aria-label="发布说明"
              placeholder="可选发布说明"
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
                onClick={() => void handlePublish()}
                className="ag-btn ag-btn--primary"
              >
                确认发布
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
