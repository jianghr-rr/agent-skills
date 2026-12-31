import { type ReactElement, useState } from "react";
import { StudioIcon } from "../StudioIcons";

export interface WorkflowPreviewTabProps {
  readonly authoringMode: "visual" | "handwritten";
  readonly markdownContent: string;
  readonly hasExternalDrift: boolean;
  readonly canOpenConflictModal: boolean;
  readonly onRefreshPreview: () => Promise<void>;
  readonly onOpenConflictModal: () => void;
}

export function WorkflowPreviewTab(props: WorkflowPreviewTabProps): ReactElement {
  const {
    authoringMode,
    markdownContent,
    hasExternalDrift,
    canOpenConflictModal,
    onRefreshPreview,
    onOpenConflictModal,
  } = props;
  const [copied, setCopied] = useState(false);

  async function handleCopy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(markdownContent);
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
      }, 1600);
    } catch {
      // Clipboard API unavailable in restricted environments; text remains selectable.
    }
  }

  return (
    <section aria-label="标准 SKILL.md 预览" className="ag-card ag-wf-tab-panel">
      <div className="ag-row-between">
        <div>
          <h2 className="ag-section-title" style={{ margin: 0 }}>
            标准 SKILL.md 预览
          </h2>
          <p className="ag-secondary" style={{ margin: "3px 0 0", fontSize: 12.5 }}>
            {authoringMode === "visual"
              ? "以下内容根据当前分步编排实时生成，保存后将写入标准 SKILL.md 文件。"
              : "当前为手写文档模式，以下为磁盘上的 SKILL.md 原文内容（平台不会自动覆盖）。"}
          </p>
        </div>

        <div className="ag-row">
          {authoringMode === "visual" ? (
            <button
              type="button"
              onClick={() => void onRefreshPreview()}
              className="ag-btn ag-btn--sm"
            >
              <StudioIcon name="refresh" size={13} />
              <span>刷新预览</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="ag-btn ag-btn--sm ag-btn--soft"
          >
            <StudioIcon name={copied ? "check" : "copy"} size={13} />
            <span>{copied ? "已复制" : "复制内容"}</span>
          </button>
        </div>
      </div>

      {hasExternalDrift && canOpenConflictModal ? (
        <div role="alert" className="ag-banner ag-banner--warning">
          <span>
            检测到外部编辑器修改了磁盘上的 <code>SKILL.md</code>，系统已暂停自动覆盖。
          </span>
          <button type="button" onClick={onOpenConflictModal} className="ag-btn ag-btn--sm">
            查看差异并裁决冲突
          </button>
        </div>
      ) : null}

      <pre className="ag-code-block" style={{ margin: 0, flex: 1, overflow: "auto" }}>
        {markdownContent}
      </pre>
    </section>
  );
}
