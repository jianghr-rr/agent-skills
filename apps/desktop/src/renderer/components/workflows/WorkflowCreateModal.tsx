import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { StudioIcon } from "../StudioIcons";
import { StudioSelect } from "../ui";

export interface WorkflowCreateModalProps {
  readonly open: boolean;
  readonly submitting: boolean;
  readonly errorMessage: string | null;
  readonly onClose: () => void;
  readonly onCreate: (input: {
    readonly skillName: string;
    readonly authoringMode: "visual" | "handwritten";
    readonly description: string;
  }) => Promise<void>;
}

export function WorkflowCreateModal(props: WorkflowCreateModalProps): ReactElement | null {
  const { open, submitting, errorMessage, onClose, onCreate } = props;
  const [skillName, setSkillName] = useState("");
  const [authoringMode, setAuthoringMode] = useState<"visual" | "handwritten">("visual");
  const [description, setDescription] = useState("");

  useEffect(() => {
    if (!open) {
      setSkillName("");
      setAuthoringMode("visual");
      setDescription("");
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, submitting, onClose]);

  if (!open) {
    return null;
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!skillName.trim() || submitting) {
      return;
    }
    await onCreate({
      skillName: skillName.trim(),
      authoringMode,
      description: description.trim(),
    });
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="新建组合工作流" className="ag-modal-backdrop">
      <div className="ag-modal">
        <div className="ag-row-between">
          <h3 className="ag-modal__title" style={{ margin: 0 }}>
            新建组合工作流
          </h3>
        </div>
        <p className="ag-secondary" style={{ margin: 0 }}>
          将多个技能串联成有序协作流程，支持在画布中可视化分步编排或自行编写主文档。
        </p>

        {errorMessage ? (
          <div role="alert" className="ag-banner ag-banner--danger">
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <form onSubmit={(event) => void handleSubmit(event)} className="ag-stack-sm">
          <label className="ag-field">
            <span className="ag-field__label">工作流英文标识名称</span>
            <input
              aria-label="新工作流名称"
              placeholder="小写字母、数字与短横线（如 feature-review-flow）"
              value={skillName}
              onChange={(event) => setSkillName(event.target.value)}
              className="ag-input ag-mono"
            />
          </label>

          <div className="ag-field">
            <span className="ag-field__label">工作流创作模式</span>
            <StudioSelect<"visual" | "handwritten">
              aria-label="工作流创作模式"
              value={authoringMode}
              onValueChange={setAuthoringMode}
              options={[
                {
                  value: "visual",
                  label: "分步编排（推荐）",
                  description: "在节点画布中按步骤串联子技能，保存时自动生成标准 SKILL.md",
                },
                {
                  value: "handwritten",
                  label: "手写文档",
                  description: "自行编写 SKILL.md 正文，仅在此处声明与管理所依赖的子技能",
                },
              ]}
            />
          </div>

          <label className="ag-field">
            <span className="ag-field__label">触发时机与用途说明</span>
            <textarea
              aria-label="新工作流描述"
              rows={3}
              placeholder="描述什么时候应该调用这个工作流、它主要完成什么任务（建议 20 字以上）"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="ag-textarea"
            />
          </label>

          <div className="ag-modal__footer">
            <button type="button" disabled={submitting} onClick={onClose} className="ag-btn">
              取消
            </button>
            <button
              type="submit"
              disabled={!skillName.trim() || submitting}
              className="ag-btn ag-btn--primary"
            >
              <StudioIcon name="plus" size={14} />
              <span>{submitting ? "正在创建..." : "创建工作流"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
