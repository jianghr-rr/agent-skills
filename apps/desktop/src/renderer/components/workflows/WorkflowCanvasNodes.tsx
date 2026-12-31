import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import type { ReactElement } from "react";
import { StatusBadge, StudioIcon } from "../StudioIcons";
import { AUTHORING_MODE_LABELS, type SlotTrafficTone } from "./workflow-types";

export type TriggerCanvasNodeData = {
  readonly skillName: string;
  readonly authoringMode: "visual" | "handwritten";
  readonly description: string;
  readonly dependencyCount: number;
  readonly isSelected: boolean;
  readonly onSelect: () => void;
};

export type StageCanvasNodeData = {
  readonly stageId: string;
  readonly order: number;
  readonly title: string;
  readonly linkedSkillName: string | null;
  readonly requiresHumanConfirmation: boolean;
  readonly isSelected: boolean;
  readonly isLast: boolean;
  readonly onSelect: () => void;
};

export type HandwrittenRootNodeData = {
  readonly skillName: string;
  readonly dependencyCount: number;
  readonly isSelected: boolean;
  readonly onSelect: () => void;
  readonly onOpenInLibrary?: () => void;
};

export type HandwrittenSlotNodeData = {
  readonly slotKey: string;
  readonly skillName: string;
  readonly statusLabel: string;
  readonly traffic: SlotTrafficTone;
  readonly isSelected: boolean;
  readonly onSelect: () => void;
};

export type WorkflowTriggerFlowNode = Node<TriggerCanvasNodeData, "workflowTrigger">;
export type WorkflowStageFlowNode = Node<StageCanvasNodeData, "workflowStage">;
export type HandwrittenRootFlowNode = Node<HandwrittenRootNodeData, "handwrittenRoot">;
export type HandwrittenSlotFlowNode = Node<HandwrittenSlotNodeData, "handwrittenSlot">;

export type AnyWorkflowFlowNode =
  | WorkflowTriggerFlowNode
  | WorkflowStageFlowNode
  | HandwrittenRootFlowNode
  | HandwrittenSlotFlowNode;

export function WorkflowTriggerNode(props: NodeProps<WorkflowTriggerFlowNode>): ReactElement {
  const { data } = props;
  const cls = ["ag-wf-node", "ag-wf-node--trigger", data.isSelected ? "ag-wf-node--selected" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      data-testid="workflow-node-trigger"
      aria-label={`起点触发器 ${data.skillName}`}
      aria-pressed={data.isSelected}
      onClick={data.onSelect}
      className={cls}
    >
      <div className="ag-wf-node__top">
        <span className="ag-wf-node__icon-pill">
          <StudioIcon name="play" size={11} />
          <span>起点触发器</span>
        </span>
        <StatusBadge tone="primary" dot={false}>
          {AUTHORING_MODE_LABELS[data.authoringMode]}
        </StatusBadge>
      </div>

      <div className="ag-wf-node__title ag-mono" title={data.skillName}>
        {data.skillName}
      </div>

      <p className="ag-wf-node__summary">
        {data.description.trim() || "点击在右侧面板补充该工作流的触发时机与用途说明"}
      </p>

      <div className="ag-wf-node__chips">
        <span className="ag-wf-chip">
          <StudioIcon name="layers" size={12} />
          <span>已引用 {data.dependencyCount} 个子技能</span>
        </span>
      </div>

      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </button>
  );
}

export function WorkflowStageNode(props: NodeProps<WorkflowStageFlowNode>): ReactElement {
  const { data } = props;
  const cls = ["ag-wf-node", data.isSelected ? "ag-wf-node--selected" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      data-testid={`workflow-node-stage-${data.stageId}`}
      aria-label={`步骤 #${data.order} ${data.title}`}
      aria-pressed={data.isSelected}
      onClick={data.onSelect}
      className={cls}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} />

      <div className="ag-wf-node__top">
        <span className="ag-wf-node__order">#{data.order}</span>
        {data.requiresHumanConfirmation ? (
          <span className="ag-wf-chip ag-wf-chip--gate" title="执行完本步后暂停等待人工确认">
            <span>⏸ 人工确认</span>
          </span>
        ) : (
          <span className="ag-wf-chip">自动下一步</span>
        )}
      </div>

      <div className="ag-wf-node__title" title={data.title}>
        {data.title}
      </div>

      <div className="ag-wf-node__chips">
        {data.linkedSkillName ? (
          <span
            className="ag-wf-chip ag-wf-chip--skill"
            title={`调用子技能：${data.linkedSkillName}`}
          >
            <StudioIcon name="sparkles" size={11} />
            <span>{data.linkedSkillName}</span>
          </span>
        ) : (
          <span className="ag-wf-chip">直接执行本步指引</span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        style={data.isLast ? { opacity: 0 } : undefined}
      />
    </button>
  );
}

export function HandwrittenRootNode(props: NodeProps<HandwrittenRootFlowNode>): ReactElement {
  const { data } = props;
  const cls = ["ag-wf-node", "ag-wf-node--trigger", data.isSelected ? "ag-wf-node--selected" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <article
      data-testid="workflow-node-handwritten-root"
      aria-label={`工作流主文档 ${data.skillName}`}
      className={cls}
    >
      <div className="ag-wf-node__top">
        <span className="ag-wf-node__icon-pill">
          <StudioIcon name="file-code" size={12} />
          <span>主文档 SKILL.md</span>
        </span>
        <StatusBadge tone="accent" dot={false}>
          手写文档
        </StatusBadge>
      </div>

      <div className="ag-wf-node__title ag-mono" title={data.skillName}>
        {data.skillName}
      </div>

      <p className="ag-wf-node__summary">
        正文由你直接编写维护，平台仅同步子技能依赖，永不自动覆盖正文。
      </p>

      <div className="ag-wf-node__chips" style={{ justifyContent: "space-between" }}>
        <span className="ag-wf-chip">绑定 {data.dependencyCount} 个子技能</span>
        {data.onOpenInLibrary ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              data.onOpenInLibrary?.();
            }}
            className="ag-btn ag-btn--sm ag-btn--soft nodrag nopan"
            style={{ padding: "2px 8px", fontSize: 11.5 }}
          >
            <StudioIcon name="external-link" size={11} />
            <span>前往技能库编辑正文</span>
          </button>
        ) : null}
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        style={data.dependencyCount === 0 ? { opacity: 0 } : undefined}
      />
    </article>
  );
}

export function HandwrittenSlotNode(props: NodeProps<HandwrittenSlotFlowNode>): ReactElement {
  const { data } = props;
  const cls = [
    "ag-wf-node",
    "ag-wf-node--handwritten-slot",
    `ag-wf-node--traffic-${data.traffic}`,
    data.isSelected ? "ag-wf-node--selected" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      data-testid={`workflow-node-handwritten-slot-${data.slotKey}`}
      aria-label={`子技能节点 ${data.skillName}`}
      aria-pressed={data.isSelected}
      onClick={data.onSelect}
      className={cls}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} />

      <div className="ag-wf-node__top">
        <span className="ag-row" style={{ gap: 6 }}>
          <span
            aria-hidden="true"
            className={`ag-wf-traffic-dot ag-wf-traffic-dot--${data.traffic}`}
          />
          <span style={{ fontSize: 11.5, color: "var(--ag-fg-secondary)" }}>子技能依赖</span>
        </span>
      </div>

      <div className="ag-wf-node__title ag-mono" title={data.skillName}>
        {data.skillName}
      </div>

      <div className="ag-wf-node__chips">
        <span className="ag-wf-chip" title={data.statusLabel}>
          {data.statusLabel}
        </span>
      </div>
    </button>
  );
}
