import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
} from "@xyflow/react";
import type { ReactElement } from "react";
import { StudioIcon } from "../StudioIcons";

export type InsertableWorkflowEdgeData = {
  readonly insertAtIndex: number;
  readonly ariaLabel: string;
  readonly onInsertAt: (insertIndex: number) => void;
};

export type InsertableWorkflowFlowEdge = Edge<InsertableWorkflowEdgeData, "insertableEdge">;

export function WorkflowInsertableEdge(props: EdgeProps<InsertableWorkflowFlowEdge>): ReactElement {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    markerEnd,
    style,
    data,
  } = props;

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 12,
  });

  return (
    <>
      <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} style={style} />
      {data ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "all",
            }}
          >
            <button
              type="button"
              aria-label={data.ariaLabel}
              title={data.ariaLabel}
              onClick={(event) => {
                event.stopPropagation();
                data.onInsertAt(data.insertAtIndex);
              }}
              className="ag-wf-edge-insert-btn nodrag nopan"
            >
              <StudioIcon name="plus" size={12} />
            </button>
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
