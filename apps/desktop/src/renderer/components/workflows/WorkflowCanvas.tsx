import type {
  AssetManifestEntry,
  PortableDependencySlot,
  WorkflowStage,
} from "@skill-studio/shared";
import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  type EdgeTypes,
  MarkerType,
  type NodeTypes,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useUpdateNodeInternals,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StudioIcon } from "../StudioIcons";
import {
  type AnyWorkflowFlowNode,
  HandwrittenRootNode,
  HandwrittenSlotNode,
  WorkflowStageNode,
  WorkflowTriggerNode,
} from "./WorkflowCanvasNodes";
import { type InsertableWorkflowFlowEdge, WorkflowInsertableEdge } from "./WorkflowInsertableEdge";
import {
  type PendingSlotBindings,
  resolveSlotVisualState,
  type WorkflowCanvasSelection,
  type WorkflowDagReportView,
} from "./workflow-types";

const FIRST_STAGE_Y = 216;
const STAGE_VERTICAL_GAP = 176;
const HANDWRITTEN_ROW_Y = 224;
const HANDWRITTEN_ROW_GAP_Y = 156;
const HANDWRITTEN_COL_GAP_X = 256;
const HANDWRITTEN_MAX_COLS = 3;

const NODE_TYPES: NodeTypes = {
  workflowTrigger: WorkflowTriggerNode,
  workflowStage: WorkflowStageNode,
  handwrittenRoot: HandwrittenRootNode,
  handwrittenSlot: HandwrittenSlotNode,
};

const EDGE_TYPES: EdgeTypes = {
  insertableEdge: WorkflowInsertableEdge,
};

function useDocumentColorMode(): "dark" | "light" {
  const [mode, setMode] = useState<"dark" | "light">(() => {
    if (typeof document !== "undefined" && document.documentElement.dataset.theme === "light") {
      return "light";
    }
    return "dark";
  });

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const root = document.documentElement;
    const sync = () => {
      setMode(root.dataset.theme === "light" ? "light" : "dark");
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      observer.disconnect();
    };
  }, []);

  return mode;
}

interface FitViewSyncProps {
  readonly fitTriggerKey: string;
}

function FitViewSync(props: FitViewSyncProps): null {
  const { fitTriggerKey } = props;
  const { fitView } = useReactFlow();
  const prevKeyRef = useRef<string>("");

  useEffect(() => {
    if (prevKeyRef.current === fitTriggerKey) {
      return;
    }
    prevKeyRef.current = fitTriggerKey;
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.22, maxZoom: 1, duration: 120 });
    }, 32);
    return () => {
      window.clearTimeout(timer);
    };
  }, [fitTriggerKey, fitView]);

  return null;
}

export interface WorkflowCanvasProps {
  readonly workflowId: string;
  readonly skillName: string;
  readonly authoringMode: "visual" | "handwritten";
  readonly description: string;
  readonly stages: readonly WorkflowStage[];
  readonly slots: readonly PortableDependencySlot[];
  readonly dagReport: WorkflowDagReportView | null;
  readonly pendingBindings: PendingSlotBindings;
  readonly allAssets: readonly AssetManifestEntry[];
  readonly selection: WorkflowCanvasSelection;
  readonly onSelect: (next: WorkflowCanvasSelection) => void;
  readonly onInsertStageAt: (insertIndex: number) => void;
  readonly onReorderStage: (fromIdx: number, toIdx: number) => void;
  readonly onOpenInLibrary?: () => void;
}

function WorkflowCanvasInner(props: WorkflowCanvasProps): ReactElement {
  const {
    workflowId,
    skillName,
    authoringMode,
    description,
    stages,
    slots,
    dagReport,
    pendingBindings,
    allAssets,
    selection,
    onSelect,
    onInsertStageAt,
    onReorderStage,
    onOpenInLibrary,
  } = props;

  const colorMode = useDocumentColorMode();
  const updateNodeInternals = useUpdateNodeInternals();
  const slotMap = useMemo(() => new Map(slots.map((s) => [s.slotKey, s])), [slots]);
  const defaultEdgeColor = colorMode === "light" ? "#64748b" : "#818cf8";

  const derivedGraph = useMemo((): {
    readonly nodes: AnyWorkflowFlowNode[];
    readonly edges: Array<InsertableWorkflowFlowEdge | Edge>;
  } => {
    if (authoringMode === "handwritten") {
      const rootSelected = selection.kind === "handwritten-root";
      const nodes: AnyWorkflowFlowNode[] = [
        {
          id: "handwritten-root",
          type: "handwrittenRoot",
          draggable: false,
          position: { x: 0, y: 0 },
          data: {
            skillName,
            dependencyCount: slots.length,
            isSelected: rootSelected,
            onSelect: () => onSelect({ kind: "handwritten-root" }),
            ...(onOpenInLibrary ? { onOpenInLibrary } : {}),
          },
        },
      ];

      const edges: Edge[] = [];
      for (const [idx, slot] of slots.entries()) {
        const visualState = resolveSlotVisualState({
          slot,
          dagReport,
          pendingBindings,
          allAssets,
        });
        const row = Math.floor(idx / HANDWRITTEN_MAX_COLS);
        const col = idx % HANDWRITTEN_MAX_COLS;
        const itemsInRow = Math.min(
          HANDWRITTEN_MAX_COLS,
          slots.length - row * HANDWRITTEN_MAX_COLS,
        );
        const rowStartX = -((itemsInRow - 1) * HANDWRITTEN_COL_GAP_X) / 2 + 26;
        const x = rowStartX + col * HANDWRITTEN_COL_GAP_X;
        const y = HANDWRITTEN_ROW_Y + row * HANDWRITTEN_ROW_GAP_Y;
        const nodeId = `slot:${slot.slotKey}`;
        const slotSelected =
          selection.kind === "handwritten-slot" && selection.slotKey === slot.slotKey;

        nodes.push({
          id: nodeId,
          type: "handwrittenSlot",
          draggable: false,
          position: { x, y },
          data: {
            slotKey: slot.slotKey,
            skillName: slot.skillName,
            statusLabel: visualState.label,
            traffic: visualState.traffic,
            isSelected: slotSelected,
            onSelect: () => onSelect({ kind: "handwritten-slot", slotKey: slot.slotKey }),
          },
        });

        const strokeColor =
          visualState.traffic === "ready"
            ? colorMode === "light"
              ? "#059669"
              : "#34d399"
            : visualState.traffic === "pending"
              ? colorMode === "light"
                ? "#d97706"
                : "#fbbf24"
              : colorMode === "light"
                ? "#dc2626"
                : "#f87171";

        edges.push({
          id: `edge-hw-${slot.slotKey}`,
          source: "handwritten-root",
          target: nodeId,
          type: "smoothstep",
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: strokeColor,
            width: 16,
            height: 16,
          },
          style: {
            stroke: strokeColor,
            strokeWidth: 1.75,
          },
        });
      }

      return { nodes, edges };
    }

    const triggerSelected = selection.kind === "trigger";
    const nodes: AnyWorkflowFlowNode[] = [
      {
        id: "trigger",
        type: "workflowTrigger",
        draggable: false,
        position: { x: 0, y: 0 },
        data: {
          skillName,
          authoringMode: "visual",
          description,
          dependencyCount: slots.length,
          isSelected: triggerSelected,
          onSelect: () => onSelect({ kind: "trigger" }),
        },
      },
    ];

    const edges: InsertableWorkflowFlowEdge[] = [];

    for (const [idx, stage] of stages.entries()) {
      const linkedSlot = stage.dependencySlotKey
        ? (slotMap.get(stage.dependencySlotKey) ?? null)
        : null;
      const isSelected = selection.kind === "stage" && selection.stageId === stage.stageId;

      nodes.push({
        id: stage.stageId,
        type: "workflowStage",
        draggable: stages.length > 1,
        position: { x: 0, y: FIRST_STAGE_Y + idx * STAGE_VERTICAL_GAP },
        data: {
          stageId: stage.stageId,
          order: stage.order,
          title: stage.title,
          linkedSkillName: linkedSlot?.skillName ?? null,
          requiresHumanConfirmation: stage.requiresHumanConfirmation,
          isSelected,
          isLast: idx === stages.length - 1,
          onSelect: () => onSelect({ kind: "stage", stageId: stage.stageId }),
        },
      });

      const prevId = idx === 0 ? "trigger" : (stages[idx - 1]?.stageId ?? "trigger");
      const ariaLabel = idx === 0 ? "在第 1 步前插入步骤" : `在步骤 ${idx} 后插入步骤`;

      edges.push({
        id: `edge-${prevId}-${stage.stageId}`,
        source: prevId,
        target: stage.stageId,
        type: "insertableEdge",
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: defaultEdgeColor,
          width: 16,
          height: 16,
        },
        style: {
          stroke: defaultEdgeColor,
          strokeWidth: 2,
        },
        data: {
          insertAtIndex: idx,
          ariaLabel,
          onInsertAt: onInsertStageAt,
        },
      });
    }

    return { nodes, edges };
  }, [
    allAssets,
    authoringMode,
    colorMode,
    dagReport,
    defaultEdgeColor,
    description,
    onInsertStageAt,
    onOpenInLibrary,
    onSelect,
    pendingBindings,
    selection,
    skillName,
    slotMap,
    slots,
    stages,
  ]);

  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState<AnyWorkflowFlowNode>(
    derivedGraph.nodes,
  );
  const [flowEdges, setFlowEdges, onEdgesChange] = useEdgesState<InsertableWorkflowFlowEdge | Edge>(
    derivedGraph.edges,
  );

  useEffect(() => {
    setFlowNodes((prevNodes) => {
      const prevById = new Map(prevNodes.map((n) => [n.id, n]));
      return derivedGraph.nodes.map((nextNode) => {
        const prev = prevById.get(nextNode.id);
        return prev?.measured ? { ...nextNode, measured: prev.measured } : nextNode;
      });
    });
    setFlowEdges(derivedGraph.edges);
    const ids = derivedGraph.nodes.map((n) => n.id);
    if (ids.length > 0) {
      const frame = window.requestAnimationFrame(() => {
        updateNodeInternals(ids);
      });
      return () => {
        window.cancelAnimationFrame(frame);
      };
    }
    return undefined;
  }, [derivedGraph, setFlowEdges, setFlowNodes, updateNodeInternals]);

  const handleNodeDragStop = useCallback(
    (_event: unknown, node: AnyWorkflowFlowNode) => {
      if (node.type !== "workflowStage" || stages.length <= 1) {
        return;
      }
      const fromIdx = stages.findIndex((s) => s.stageId === node.id);
      if (fromIdx < 0) {
        return;
      }
      const approxIndex = Math.round((node.position.y - FIRST_STAGE_Y) / STAGE_VERTICAL_GAP);
      const toIdx = Math.max(0, Math.min(stages.length - 1, approxIndex));
      if (toIdx !== fromIdx) {
        onReorderStage(fromIdx, toIdx);
      } else {
        setFlowNodes((prev) =>
          prev.map((item) =>
            item.id === node.id
              ? { ...item, position: { x: 0, y: FIRST_STAGE_Y + fromIdx * STAGE_VERTICAL_GAP } }
              : item,
          ),
        );
      }
    },
    [onReorderStage, setFlowNodes, stages],
  );

  const fitTriggerKey = `${workflowId}:${authoringMode}:${authoringMode === "visual" ? stages.length : slots.length}`;

  return (
    <section data-testid="workflow-canvas" aria-label="工作流画布" className="ag-wf-canvas-shell">
      <div className="ag-wf-canvas-toolbar">
        {authoringMode === "visual" ? (
          <button
            type="button"
            aria-label="+ 添加步骤"
            onClick={() => onInsertStageAt(stages.length)}
            className="ag-btn ag-btn--sm ag-btn--primary"
          >
            <StudioIcon name="plus" size={13} />
            <span>添加步骤</span>
          </button>
        ) : (
          <span className="ag-wf-canvas-hint">
            <StudioIcon name="layers" size={12} />
            <span>只读依赖拓扑图</span>
          </span>
        )}
      </div>

      <ReactFlow
        className={`ag-wf-flow ag-wf-flow--${colorMode}`}
        nodes={flowNodes}
        edges={flowEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        nodesConnectable={false}
        elementsSelectable={false}
        onNodeClick={(_event, node) => {
          if (node.type === "workflowTrigger") {
            onSelect({ kind: "trigger" });
          } else if (node.type === "workflowStage") {
            onSelect({ kind: "stage", stageId: node.id });
          } else if (node.type === "handwrittenRoot") {
            onSelect({ kind: "handwritten-root" });
          } else if (node.type === "handwrittenSlot" && node.id.startsWith("slot:")) {
            onSelect({ kind: "handwritten-slot", slotKey: node.id.slice("slot:".length) });
          }
        }}
        onNodeDragStop={handleNodeDragStop}
        fitView
        fitViewOptions={{ padding: 0.22, maxZoom: 1 }}
        minZoom={0.35}
        maxZoom={1.6}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.3}
          color="var(--ag-border-strong)"
        />
        <Controls showInteractive={false} position="bottom-left" />
        <FitViewSync fitTriggerKey={fitTriggerKey} />
      </ReactFlow>
    </section>
  );
}

export function WorkflowCanvas(props: WorkflowCanvasProps): ReactElement {
  return (
    <ReactFlowProvider>
      <WorkflowCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
