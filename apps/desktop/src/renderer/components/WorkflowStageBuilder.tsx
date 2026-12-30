import type { PortableDependencySlot, WorkflowStage } from "@skill-studio/shared";
import { type DragEvent, type ReactElement, useState } from "react";
import { StatusBadge, StudioIcon } from "./StudioIcons";

export interface WorkflowStageBuilderProps {
  readonly stages: readonly WorkflowStage[];
  readonly slots: readonly PortableDependencySlot[];
  readonly onChange: (nextStages: WorkflowStage[]) => void;
}

function renumberStages(stages: readonly WorkflowStage[]): WorkflowStage[] {
  return stages.map((stg, idx) => ({
    ...stg,
    order: idx + 1,
  }));
}

function parseLines(raw: string, fallbackIfEmpty?: string): string[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0 && fallbackIfEmpty) {
    return [fallbackIfEmpty];
  }
  return lines;
}

export function WorkflowStageBuilder(props: WorkflowStageBuilderProps): ReactElement {
  const { stages, slots, onChange } = props;
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  function moveStage(fromIdx: number, toIdx: number): void {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    if (fromIdx >= stages.length || toIdx >= stages.length) return;
    const copy = [...stages];
    const [moved] = copy.splice(fromIdx, 1);
    if (!moved) return;
    copy.splice(toIdx, 0, moved);
    onChange(renumberStages(copy));
  }

  function handleDragStart(e: DragEvent<HTMLElement>, index: number): void {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(index));
  }

  function handleDrop(e: DragEvent<HTMLElement>, targetIndex: number): void {
    e.preventDefault();
    const rawFrom = e.dataTransfer.getData("text/plain");
    const fromIdx = dragIndex ?? (rawFrom ? Number(rawFrom) : -1);
    setDragIndex(null);
    if (Number.isInteger(fromIdx) && fromIdx >= 0) {
      moveStage(fromIdx, targetIndex);
    }
  }

  function handleAddStage(): void {
    const nextOrder = stages.length + 1;
    const existingIds = new Set(stages.map((s) => s.stageId));
    let candidateNum = nextOrder;
    while (existingIds.has(`stage-${candidateNum}`)) {
      candidateNum++;
    }
    const newStage: WorkflowStage = {
      stageId: `stage-${candidateNum}`,
      order: nextOrder,
      title: `Stage ${nextOrder}`,
      goal: "Describe the concrete decision or verification goal for this stage.",
      inputs: ["Previous stage outputs"],
      outputs: ["Verified stage deliverable"],
      requiresHumanConfirmation: true,
      stopConditions: ["Stop and wait if required user confirmation has not been granted."],
    };
    onChange(renumberStages([...stages, newStage]));
  }

  function handleRemoveStage(index: number): void {
    if (stages.length <= 1) return;
    const next = stages.filter((_, idx) => idx !== index);
    onChange(renumberStages(next));
  }

  function updateStageAt(index: number, patch: Partial<WorkflowStage>): void {
    const next = stages.map((stage, idx) => {
      if (idx !== index) return stage;
      const merged: WorkflowStage = {
        stageId: patch.stageId ?? stage.stageId,
        order: stage.order,
        title: patch.title ?? stage.title,
        ...(patch.dependencySlotKey !== undefined
          ? patch.dependencySlotKey
            ? { dependencySlotKey: patch.dependencySlotKey }
            : {}
          : stage.dependencySlotKey
            ? { dependencySlotKey: stage.dependencySlotKey }
            : {}),
        goal: patch.goal ?? stage.goal,
        inputs: patch.inputs ?? stage.inputs,
        outputs: patch.outputs ?? stage.outputs,
        requiresHumanConfirmation:
          patch.requiresHumanConfirmation ?? stage.requiresHumanConfirmation,
        stopConditions: patch.stopConditions ?? stage.stopConditions,
      };
      return merged;
    });
    onChange(renumberStages(next));
  }

  return (
    <section aria-label="可视化阶段拖拽编排器" className="ag-stack-sm">
      <div className="ag-row-between">
        <div className="ag-row">
          <StudioIcon name="layers" size={15} />
          <strong style={{ fontSize: 13.5 }}>
            工作流阶段编排（支持拖拽卡片或上下移动排序 · 共 {stages.length} 个阶段）
          </strong>
        </div>
        <button type="button" onClick={handleAddStage} className="ag-btn ag-btn--sm ag-btn--soft">
          + 添加工作流阶段
        </button>
      </div>

      {stages.map((stage, index) => (
        <article
          key={stage.stageId}
          data-testid={`workflow-stage-card-${stage.stageId}`}
          aria-label={`工作流阶段 ${stage.order} ${stage.title}`}
          draggable
          onDragStart={(e) => handleDragStart(e, index)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => handleDrop(e, index)}
          onDragEnd={() => setDragIndex(null)}
          className={`ag-subcard${dragIndex === index ? " ag-subcard--dashed" : ""}`}
        >
          <div className="ag-row-between">
            <div className="ag-row">
              <StatusBadge tone="primary" mono>
                阶段 #{stage.order}
              </StatusBadge>
              <code style={{ fontSize: 12 }}>{stage.stageId}</code>
              <span className="ag-muted">按住卡片可拖拽调整顺序</span>
            </div>
            <div className="ag-row">
              <button
                type="button"
                aria-label={`上移阶段 ${stage.stageId}`}
                disabled={index === 0}
                onClick={() => moveStage(index, index - 1)}
                className="ag-btn ag-btn--sm"
              >
                上移
              </button>
              <button
                type="button"
                aria-label={`下移阶段 ${stage.stageId}`}
                disabled={index === stages.length - 1}
                onClick={() => moveStage(index, index + 1)}
                className="ag-btn ag-btn--sm"
              >
                下移
              </button>
              <button
                type="button"
                aria-label={`删除阶段 ${stage.stageId}`}
                disabled={stages.length <= 1}
                onClick={() => handleRemoveStage(index)}
                className="ag-btn ag-btn--sm ag-btn--danger-outline"
              >
                删除阶段
              </button>
            </div>
          </div>

          <div className="ag-grid-2">
            <label className="ag-field">
              <span className="ag-field__label">阶段标题</span>
              <input
                aria-label={`阶段标题 ${stage.stageId}`}
                value={stage.title}
                onChange={(e) => updateStageAt(index, { title: e.target.value })}
                className="ag-input"
              />
            </label>

            <label className="ag-field">
              <span className="ag-field__label">关联依赖槽位（可选）</span>
              <select
                aria-label={`阶段关联槽位 ${stage.stageId}`}
                value={stage.dependencySlotKey ?? ""}
                onChange={(e) => updateStageAt(index, { dependencySlotKey: e.target.value })}
                className="ag-select"
              >
                <option value="">（不调用外部子 Skill 槽位）</option>
                {slots.map((slot) => (
                  <option key={slot.slotKey} value={slot.slotKey}>
                    {slot.slotKey} → {slot.skillName}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="ag-field">
            <span className="ag-field__label">阶段目标 (Goal)</span>
            <input
              aria-label={`阶段目标 ${stage.stageId}`}
              value={stage.goal}
              onChange={(e) => updateStageAt(index, { goal: e.target.value })}
              className="ag-input"
            />
          </label>

          <div className="ag-grid-2">
            <label className="ag-field">
              <span className="ag-field__label">阶段输入（每行一条）</span>
              <textarea
                aria-label={`阶段输入 ${stage.stageId}`}
                rows={2}
                value={stage.inputs.join("\n")}
                onChange={(e) => updateStageAt(index, { inputs: parseLines(e.target.value) })}
                className="ag-textarea"
              />
            </label>

            <label className="ag-field">
              <span className="ag-field__label">交接输出（每行一条）</span>
              <textarea
                aria-label={`阶段输出 ${stage.stageId}`}
                rows={2}
                value={stage.outputs.join("\n")}
                onChange={(e) => updateStageAt(index, { outputs: parseLines(e.target.value) })}
                className="ag-textarea"
              />
            </label>
          </div>

          <label className="ag-field">
            <span className="ag-field__label">停止条件（必填，每行一条）</span>
            <textarea
              aria-label={`停止条件 ${stage.stageId}`}
              rows={2}
              value={stage.stopConditions.join("\n")}
              onChange={(e) =>
                updateStageAt(index, {
                  stopConditions: parseLines(
                    e.target.value,
                    "Stop and wait for explicit user direction.",
                  ),
                })
              }
              className="ag-textarea"
            />
          </label>

          <div className="ag-row-between">
            <label className="ag-checkbox-label">
              <input
                type="checkbox"
                aria-label={`需要人工确认 ${stage.stageId}`}
                checked={stage.requiresHumanConfirmation}
                onChange={(e) =>
                  updateStageAt(index, { requiresHumanConfirmation: e.target.checked })
                }
              />
              <span>该阶段结束后必须暂停并获得人工确认门禁（Human Confirmation Gate）</span>
            </label>
            <StatusBadge tone={stage.requiresHumanConfirmation ? "warning" : "neutral"}>
              {stage.requiresHumanConfirmation ? "人工确认门禁开启" : "自动衔接下一阶段"}
            </StatusBadge>
          </div>
        </article>
      ))}
    </section>
  );
}
