import type { AssetId } from "@skill-studio/shared";
import type { ReactElement } from "react";
import { type SemanticBadgeTone, StatusBadge } from "./StudioIcons";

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

const STATUS_META: Readonly<
  Record<FileDiffViewItem["status"], { label: string; tone: SemanticBadgeTone }>
> = {
  added: { label: "新增文件", tone: "success" },
  modified: { label: "内容变更", tone: "primary" },
  deleted: { label: "删除文件", tone: "danger" },
};

export function FileDiffViewer(props: FileDiffViewerProps): ReactElement {
  const { diff, onClose } = props;

  return (
    <section aria-label="文件级差异对比视图" className="ag-card ag-card--accent">
      <div className="ag-section-header">
        <div>
          <h3 className="ag-section-title">
            文件级差异对比：<code>{diff.skillName}</code>（变更文件 {diff.files.length} 个）
          </h3>
          <div className="ag-muted" style={{ marginTop: 3 }}>
            当前摘要: <code>{diff.currentTreeSha256.slice(0, 12)}</code> → 候选摘要:{" "}
            <code>{diff.candidateTreeSha256.slice(0, 12)}</code>
            {diff.localModified ? " · 检测到本地受管目录存在未授权修改" : ""}
          </div>
        </div>
        <button type="button" onClick={onClose} className="ag-btn ag-btn--sm">
          关闭差异视图
        </button>
      </div>

      {diff.files.length === 0 ? (
        <p className="ag-muted" style={{ margin: 0 }}>
          当前版本与上游目标子路径内容完全一致，无文件差异。
        </p>
      ) : (
        <div className="ag-stack-sm">
          {diff.files.map((file) => {
            const meta = STATUS_META[file.status];
            const occurrenceMap = new Map<string, number>();
            const keyedLines = file.unifiedPatch.split("\n").map((line) => {
              const count = (occurrenceMap.get(line) ?? 0) + 1;
              occurrenceMap.set(line, count);
              return { key: `${count}:${line}`, line };
            });
            return (
              <div key={file.path} className="ag-diff-file">
                <div className="ag-diff-file__header">
                  <strong className="ag-mono">{file.path}</strong>
                  <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                </div>
                <pre className="ag-diff-pre">
                  {keyedLines.map(({ key, line }) => {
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
