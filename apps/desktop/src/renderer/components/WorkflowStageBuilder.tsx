import type { PortableDependencySlot, WorkflowStage } from "@skill-studio/shared";
import { type DragEvent, type ReactElement, useState } from "react";

export interface WorkflowStageBuilderProps {
  readonly stages: readonly WorkflowStage[];
  readonly slots: readonly PortableDependencySlot[];
  readonly onChange: (nextStages: WorkflowStage[]) => void;
}

const inputStyle = {
  padding: "6px 9px",
  borderRadius: 6,
  border: "1px solid #cbd5e1",
  fontSize: 13,
};

const smallBtnStyle = {
  padding: "4px 9px",
  borderRadius: 6,
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
  cursor: "pointer",
  fontSize: 12,
};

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
    <section
      aria-label="可视化阶段拖拽编排器"
      style={{ display: "flex", flexDirection: "column", gap: 12 }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ fontSize: 14 }}>
          工作流阶段编排（支持拖拽卡片或上下移动排序 · 共 {stages.length} 个阶段）
        </strong>
        <button type="button" onClick={handleAddStage} style={smallBtnStyle}>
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
          style={{
            border: dragIndex === index ? "2px dashed #2563eb" : "1px solid #cbd5e1",
            borderRadius: 8,
            padding: 14,
            backgroundColor: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 600, color: "#1e3a8a" }}>
              阶段 #{stage.order}（ID: {stage.stageId} · 按住卡片可拖拽调整顺序）
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                aria-label={`上移阶段 ${stage.stageId}`}
                disabled={index === 0}
                onClick={() => moveStage(index, index - 1)}
                style={smallBtnStyle}
              >
                上移
              </button>
              <button
                type="button"
                aria-label={`下移阶段 ${stage.stageId}`}
                disabled={index === stages.length - 1}
                onClick={() => moveStage(index, index + 1)}
                style={smallBtnStyle}
              >
                下移
              </button>
              <button
                type="button"
                aria-label={`删除阶段 ${stage.stageId}`}
                disabled={stages.length <= 1}
                onClick={() => handleRemoveStage(index)}
                style={smallBtnStyle}
              >
                删除阶段
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
              <span>阶段标题</span>
              <input
                aria-label={`阶段标题 ${stage.stageId}`}
                value={stage.title}
                onChange={(e) => updateStageAt(index, { title: e.target.value })}
                style={inputStyle}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
              <span>关联依赖槽位（可选）</span>
              <select
                aria-label={`阶段关联槽位 ${stage.stageId}`}
                value={stage.dependencySlotKey ?? ""}
                onChange={(e) => updateStageAt(index, { dependencySlotKey: e.target.value })}
                style={{ ...inputStyle, backgroundColor: "#ffffff" }}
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

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
            <span>阶段目标 (Goal)</span>
            <input
              aria-label={`阶段目标 ${stage.stageId}`}
              value={stage.goal}
              onChange={(e) => updateStageAt(index, { goal: e.target.value })}
              style={inputStyle}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
              <span>阶段输入（每行一条）</span>
              <textarea
                aria-label={`阶段输入 ${stage.stageId}`}
                rows={2}
                value={stage.inputs.join("\n")}
                onChange={(e) => updateStageAt(index, { inputs: parseLines(e.target.value) })}
                style={inputStyle}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
              <span>交接输出（每行一条）</span>
              <textarea
                aria-label={`阶段输出 ${stage.stageId}`}
                rows={2}
                value={stage.outputs.join("\n")}
                onChange={(e) => updateStageAt(index, { outputs: parseLines(e.target.value) })}
                style={inputStyle}
              />
            </label>
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
            <span>停止条件（必填，每行一条）</span>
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
              style={inputStyle}
            />
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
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
        </article>
      ))}
    </section>
  );
}
