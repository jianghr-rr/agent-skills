import type { AssetId } from "@skill-studio/shared";
import type { ReactElement } from "react";

export interface FileDiffViewItem {
  readonly path: string;
  readonly status: "added" | "modified" | "deleted";
  readonly beforeContent: string | null;
  readonly afterContent: string | null;
  readonly unifiedPatch: string;
}

export interface AssetDiffViewData {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly currentTreeSha256: string;
  readonly candidateTreeSha256: string;
  readonly localModified: boolean;
  readonly files: FileDiffViewItem[];
  readonly unifiedDiff: string;
}

export interface FileDiffViewerProps {
  readonly diff: AssetDiffViewData;
  readonly onClose: () => void;
}

const STATUS_BADGE: Readonly<
  Record<FileDiffViewItem["status"], { label: string; bg: string; fg: string }>
> = {
  added: { label: "新增文件", bg: "#dcfce7", fg: "#166534" },
  modified: { label: "内容变更", bg: "#dbeafe", fg: "#1e40af" },
  deleted: { label: "删除文件", bg: "#fee2e2", fg: "#991b1b" },
};

export function FileDiffViewer(props: FileDiffViewerProps): ReactElement {
  const { diff, onClose } = props;

  return (
    <section
      aria-label="文件级差异对比视图"
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid #bfdbfe",
        borderRadius: 10,
        padding: 18,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16 }}>
            文件级差异对比：{diff.skillName}（变更文件 {diff.files.length} 个）
          </h3>
          <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
            当前摘要: {diff.currentTreeSha256.slice(0, 12)} → 候选摘要:{" "}
            {diff.candidateTreeSha256.slice(0, 12)}
            {diff.localModified ? " · 检测到本地受管目录存在未授权修改" : ""}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{
            padding: "6px 12px",
            borderRadius: 6,
            border: "1px solid #cbd5e1",
            backgroundColor: "#ffffff",
            cursor: "pointer",
            fontSize: 12,
          }}
        >
          关闭差异视图
        </button>
      </div>

      {diff.files.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>
          当前版本与上游目标子路径内容完全一致，无文件差异。
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {diff.files.map((file) => {
            const badge = STATUS_BADGE[file.status];
            const occurrenceMap = new Map<string, number>();
            const keyedLines = file.unifiedPatch.split("\n").map((line) => {
              const count = (occurrenceMap.get(line) ?? 0) + 1;
              occurrenceMap.set(line, count);
              return { key: `${count}:${line}`, line };
            });
            return (
              <div
                key={file.path}
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#f8fafc",
                    padding: "8px 12px",
                    borderBottom: "1px solid #e2e8f0",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: 13,
                  }}
                >
                  <strong style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                    {file.path}
                  </strong>
                  <span
                    style={{
                      padding: "2px 8px",
                      borderRadius: 999,
                      backgroundColor: badge.bg,
                      color: badge.fg,
                      fontSize: 11,
                      fontWeight: 600,
                    }}
                  >
                    {badge.label}
                  </span>
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: "10px 12px",
                    fontSize: 12,
                    lineHeight: 1.5,
                    overflowX: "auto",
                    backgroundColor: "#0f172a",
                    color: "#e2e8f0",
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                  }}
                >
                  {keyedLines.map(({ key, line }) => {
                    const isAdd = line.startsWith("+") && !line.startsWith("+++");
                    const isDel = line.startsWith("-") && !line.startsWith("---");
                    const color = isAdd ? "#86efac" : isDel ? "#fca5a5" : "#e2e8f0";
                    return (
                      <div key={key} style={{ color }}>
                        {line}
                      </div>
                    );
                  })}
                </pre>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
