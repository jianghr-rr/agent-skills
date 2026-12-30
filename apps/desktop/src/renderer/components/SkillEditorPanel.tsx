import type { AssetId, AssetKind, AuthoringMode } from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";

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
      const size = Math.max(13, 22 - level * 2);
      return (
        <div key={key} style={{ fontSize: size, fontWeight: 700, margin: "6px 0 2px" }}>
          {heading[2]}
        </div>
      );
    }
    if (/^\s*[-*]\s+/.test(line)) {
      return (
        <div key={key} style={{ paddingLeft: 14 }}>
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

const buttonStyle = {
  padding: "6px 10px",
  borderRadius: 6,
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
  cursor: "pointer",
  fontSize: 13,
} as const;

/**
 * Skill editor panel (T044): file tree, Markdown editor + preview, dev vs stable diff,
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
    <section
      aria-label="资产文档编辑器"
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: 10,
        padding: 16,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>文档编辑：{skillName}</h2>
        {!isReadonly ? (
          <span style={{ fontSize: 12, color: "#475569" }}>
            当前生效稳定快照：
            {activeSnapshot ? activeSnapshot.snapshot.versionLabel : "尚未发布"}
          </span>
        ) : null}
      </div>

      {isReadonly ? (
        <div
          role="note"
          aria-label="只读原版提示"
          style={{
            padding: 10,
            borderRadius: 8,
            backgroundColor: "#fffbeb",
            border: "1px solid #fde68a",
            color: "#92400e",
            fontSize: 13,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span>第三方原版资产（只读）：如需定制请创建拥有独立身份的本地改编副本。</span>
          <button type="button" onClick={() => void handleFork()} style={buttonStyle}>
            创建本地改编副本
          </button>
        </div>
      ) : null}

      {error ? (
        <div role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>
          {error}
        </div>
      ) : null}
      {message ? (
        <output style={{ display: "block", color: "#15803d", fontSize: 13 }}>{message}</output>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "200px 1fr 1fr", gap: 12 }}>
        <nav aria-label="资产文件树" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {fileEntries.map((entry) => (
            <button
              key={entry.relativePath}
              type="button"
              onClick={() => {
                setSelectedPath(entry.relativePath);
                void loadFile(entry.relativePath);
              }}
              style={{
                ...buttonStyle,
                textAlign: "left",
                fontFamily: "ui-monospace, Menlo, monospace",
                fontSize: 12,
                backgroundColor: entry.relativePath === selectedPath ? "#eff6ff" : "#ffffff",
              }}
            >
              {entry.relativePath}
            </button>
          ))}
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
          style={{
            fontFamily: "ui-monospace, Menlo, monospace",
            fontSize: 12,
            padding: 8,
            borderRadius: 6,
            border: "1px solid #cbd5e1",
            backgroundColor: isReadonly ? "#f8fafc" : "#ffffff",
          }}
        />

        <section
          aria-label="Markdown 实时预览"
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: 6,
            padding: 10,
            fontSize: 13,
            overflow: "auto",
            maxHeight: 360,
          }}
        >
          {renderMarkdownPreview(content)}
        </section>
      </div>

      {!isReadonly ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            disabled={!isDirty}
            onClick={() => void handleSave()}
            style={{
              ...buttonStyle,
              backgroundColor: isDirty ? "#1d4ed8" : "#e2e8f0",
              color: isDirty ? "#ffffff" : "#64748b",
            }}
          >
            保存开发源码
          </button>
          <button type="button" onClick={() => void handleDiff()} style={buttonStyle}>
            对比开发态与稳定快照
          </button>
          <button type="button" onClick={() => void handleOpenExternal()} style={buttonStyle}>
            在外部编辑器中打开
          </button>
          <button type="button" onClick={() => setPublishOpen(true)} style={buttonStyle}>
            发布稳定快照
          </button>
        </div>
      ) : null}

      {diff ? (
        <section aria-label="开发态与稳定快照差异" style={{ fontSize: 12 }}>
          <strong>
            {diff.hasChanges
              ? `开发源码相对${diff.hasActiveSnapshot ? "当前稳定快照" : "空快照"}存在 ${diff.files.length} 个文件差异`
              : "开发源码与当前稳定快照完全一致"}
          </strong>
          {diff.files.map((f) => (
            <pre
              key={f.path}
              style={{
                margin: "6px 0 0",
                padding: 8,
                backgroundColor: "#0f172a",
                color: "#e2e8f0",
                borderRadius: 6,
                overflowX: "auto",
              }}
            >
              {f.unifiedPatch}
            </pre>
          ))}
        </section>
      ) : null}

      {publishOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="发布稳定快照"
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 10,
              padding: 20,
              width: 440,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 16 }}>发布稳定快照：{skillName}</h3>
            <p style={{ margin: 0, fontSize: 12, color: "#475569" }}>
              将冻结当前开发源码为不可变稳定快照，并原子切换稳定模式宿主的生效版本；不会自动执行 Git
              提交或推送。
            </p>
            {isDirty ? (
              <p
                role="status"
                style={{
                  margin: 0,
                  padding: "6px 8px",
                  borderRadius: 6,
                  backgroundColor: "#eff6ff",
                  color: "#1e40af",
                  fontSize: 12,
                }}
              >
                检测到当前文件（{selectedPath}）有未保存修改，确认发布时将先自动保存再冻结快照。
              </p>
            ) : null}
            <input
              aria-label="快照版本标签"
              placeholder="例如 v0.2.0"
              value={publishLabel}
              onChange={(e) => setPublishLabel(e.target.value)}
              style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
            />
            <input
              aria-label="发布说明"
              placeholder="可选发布说明"
              value={publishNote}
              onChange={(e) => setPublishNote(e.target.value)}
              style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setPublishOpen(false)} style={buttonStyle}>
                取消
              </button>
              <button
                type="button"
                onClick={() => void handlePublish()}
                style={{ ...buttonStyle, backgroundColor: "#1d4ed8", color: "#ffffff" }}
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
