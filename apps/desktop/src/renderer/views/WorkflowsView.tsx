import type {
  AssetId,
  AssetManifestEntry,
  PortableDependencySlot,
  RegisteredLibrary,
  WorkflowSpec,
  WorkflowStage,
} from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useMemo, useState } from "react";
import { StatusBadge, StudioIcon } from "../components/StudioIcons";
import { StudioSelect } from "../components/ui";
import { WorkflowCanvas } from "../components/workflows/WorkflowCanvas";
import { WorkflowCreateModal } from "../components/workflows/WorkflowCreateModal";
import { WorkflowImpactTab } from "../components/workflows/WorkflowImpactTab";
import { WorkflowInspectorDrawer } from "../components/workflows/WorkflowInspectorDrawer";
import { WorkflowPreviewTab } from "../components/workflows/WorkflowPreviewTab";
import {
  AUTHORING_MODE_LABELS,
  deriveToolbarStatusBadge,
  type EnrichedLibraryAssetItem,
  type ExternalConflictModalState,
  generateUniqueSlotKey,
  insertStageAt,
  moveStage,
  type PendingSlotBindings,
  renumberStages,
  type WorkflowCanvasSelection,
  type WorkflowCompilePreviewView,
  type WorkflowDagReportView,
  type WorkflowDocumentView,
  type WorkflowImpactReportView,
  type WorkflowWorkspaceTab,
} from "../components/workflows/workflow-types";

export interface WorkflowsViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onDataMutated: () => Promise<void>;
  readonly onNavigateToAgents: (assetId?: AssetId) => void;
  readonly onOpenAssetInLibrary?: (assetId: AssetId) => void;
}

function renderColoredDiffLines(diffText: string): ReactElement[] {
  const occurrence = new Map<string, number>();
  return diffText.split("\n").map((line) => {
    const count = (occurrence.get(line) ?? 0) + 1;
    occurrence.set(line, count);
    const key = `${count}:${line}`;
    const isAdd = line.startsWith("+") && !line.startsWith("+++");
    const isDel = line.startsWith("-") && !line.startsWith("---");
    const isHunk = line.startsWith("@@");
    const cls = isAdd
      ? "ag-diff-line ag-diff-line--add"
      : isDel
        ? "ag-diff-line ag-diff-line--del"
        : isHunk
          ? "ag-diff-line ag-diff-line--hunk"
          : "ag-diff-line";
    return (
      <div key={key} className={cls}>
        {line}
      </div>
    );
  });
}

export function WorkflowsView(props: WorkflowsViewProps): ReactElement {
  const { activeLibrary, onDataMutated, onNavigateToAgents, onOpenAssetInLibrary } = props;

  const [allAssets, setAllAssets] = useState<AssetManifestEntry[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<AssetId | null>(null);
  const [activeTab, setActiveTab] = useState<WorkflowWorkspaceTab>("canvas");

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingWorkflow, setCreatingWorkflow] = useState(false);
  const [createModalError, setCreateModalError] = useState<string | null>(null);

  const [doc, setDoc] = useState<WorkflowDocumentView | null>(null);
  const [editDescription, setEditDescription] = useState("");
  const [editSlots, setEditSlots] = useState<PortableDependencySlot[]>([]);
  const [editStages, setEditStages] = useState<WorkflowStage[]>([]);
  const [generatedSha, setGeneratedSha] = useState("");

  const [selection, setSelection] = useState<WorkflowCanvasSelection>({ kind: "trigger" });
  const [pendingBindings, setPendingBindings] = useState<PendingSlotBindings>({});
  const [selectedCandidateBySlot, setSelectedCandidateBySlot] = useState<Record<string, AssetId>>(
    {},
  );

  const [dagReport, setDagReport] = useState<WorkflowDagReportView | null>(null);
  const [preview, setPreview] = useState<WorkflowCompilePreviewView | null>(null);
  const [conflictModal, setConflictModal] = useState<ExternalConflictModalState | null>(null);

  const [impactTargetId, setImpactTargetId] = useState<AssetId | "">("");
  const [impactReport, setImpactReport] = useState<WorkflowImpactReportView | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const compositeWorkflows = useMemo(
    () => allAssets.filter((asset) => asset.kind === "composite"),
    [allAssets],
  );

  const loadAssets = useCallback(async () => {
    if (!activeLibrary) {
      setAllAssets([]);
      return;
    }
    const resp = await window.skillStudio.invoke<EnrichedLibraryAssetItem[]>("asset:list", {
      includeArchived: false,
    });
    if (resp.ok && resp.data) {
      const entries = resp.data.map((item) => item.asset);
      setAllAssets(entries);
      const composites = entries.filter((asset) => asset.kind === "composite");
      setSelectedWorkflowId((prev) => {
        if (prev && composites.some((wf) => wf.assetId === prev)) {
          return prev;
        }
        return composites[0]?.assetId ?? null;
      });
    }
  }, [activeLibrary]);

  const loadSelectedWorkflow = useCallback(
    async (workflowId: AssetId, options?: { readonly preserveSelection?: boolean }) => {
      const [docResp, dagResp, prevResp] = await Promise.all([
        window.skillStudio.invoke<WorkflowDocumentView>("workflow:getSpec", {
          assetId: workflowId,
        }),
        window.skillStudio.invoke<WorkflowDagReportView>("workflow:getDependencyGraph", {
          assetId: workflowId,
        }),
        window.skillStudio.invoke<WorkflowCompilePreviewView>("workflow:previewCompiled", {
          assetId: workflowId,
        }),
      ]);

      if (docResp.ok && docResp.data) {
        const loadedDoc = docResp.data;
        setDoc(loadedDoc);
        setEditSlots(loadedDoc.portableDependencies);
        if (loadedDoc.visualSpec) {
          setEditDescription(loadedDoc.visualSpec.description);
          setEditStages(loadedDoc.visualSpec.stages);
          setGeneratedSha(loadedDoc.visualSpec.generatedSkillMdSha256);
        } else {
          setEditDescription("");
          setEditStages([]);
          setGeneratedSha(loadedDoc.diskSkillMdSha256);
        }
        if (!options?.preserveSelection) {
          setSelection(
            loadedDoc.authoringMode === "handwritten"
              ? { kind: "handwritten-root" }
              : { kind: "trigger" },
          );
        }
      }
      if (dagResp.ok && dagResp.data) {
        setDagReport(dagResp.data);
        const defaults: Record<string, AssetId> = {};
        for (const slot of dagResp.data.slotResolutions) {
          if (slot.boundTargetAssetId) {
            defaults[slot.slotKey] = slot.boundTargetAssetId;
          } else if (slot.candidates[0]) {
            defaults[slot.slotKey] = slot.candidates[0].assetId;
          }
        }
        setSelectedCandidateBySlot(defaults);
      }
      if (prevResp.ok && prevResp.data) {
        setPreview(prevResp.data);
      }
    },
    [],
  );

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    setPendingBindings({});
    setConflictModal(null);
    if (selectedWorkflowId) {
      void loadSelectedWorkflow(selectedWorkflowId);
    } else {
      setDoc(null);
      setDagReport(null);
      setPreview(null);
    }
  }, [selectedWorkflowId, loadSelectedWorkflow]);

  useEffect(() => {
    if (!impactTargetId) {
      setImpactReport(null);
      return;
    }
    void window.skillStudio
      .invoke<WorkflowImpactReportView>("workflow:getImpact", {
        assetId: impactTargetId,
      })
      .then((resp) => {
        if (resp.ok && resp.data) {
          setImpactReport(resp.data);
        }
      });
  }, [impactTargetId]);

  const buildDraftVisualSpec = useCallback((): WorkflowSpec | null => {
    if (doc?.authoringMode !== "visual") {
      return null;
    }
    return {
      schemaVersion: "1.0",
      skillName: doc.asset.skillName,
      description:
        editDescription.trim() ||
        `多步骤组合工作流（${doc.asset.skillName}），按顺序串联子技能并完成阶段交付。`,
      portableDependencies: editSlots,
      stages: editStages,
      generatedSkillMdSha256: generatedSha,
    };
  }, [doc, editDescription, editSlots, editStages, generatedSha]);

  const syncPreviewFromDraft = useCallback(
    async (options: { readonly openConflictModal: boolean }): Promise<void> => {
      if (!selectedWorkflowId || !doc) {
        return;
      }
      const draftSpec = buildDraftVisualSpec();
      const resp = await window.skillStudio.invoke<WorkflowCompilePreviewView>(
        "workflow:previewCompiled",
        {
          assetId: selectedWorkflowId,
          ...(draftSpec ? { spec: draftSpec } : {}),
        },
      );
      if (resp.ok && resp.data) {
        setPreview(resp.data);
        if (
          options.openConflictModal &&
          resp.data.hasExternalConflict &&
          resp.data.conflictPlanDigest
        ) {
          setConflictModal({
            assetId: selectedWorkflowId,
            diffText: resp.data.diffText,
            planDigest: resp.data.conflictPlanDigest,
          });
        }
      } else if (options.openConflictModal) {
        setErrorMessage(resp.error?.message ?? "刷新预览失败");
      }
    },
    [buildDraftVisualSpec, doc, selectedWorkflowId],
  );

  async function handleSwitchTab(nextTab: WorkflowWorkspaceTab): Promise<void> {
    setActiveTab(nextTab);
    if (nextTab === "preview" && doc?.authoringMode === "visual") {
      await syncPreviewFromDraft({ openConflictModal: false });
    }
  }

  async function handleCreateWorkflow(input: {
    readonly skillName: string;
    readonly authoringMode: "visual" | "handwritten";
    readonly description: string;
  }): Promise<void> {
    setCreateModalError(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setCreatingWorkflow(true);
    try {
      const resp = await window.skillStudio.invoke<{ asset: AssetManifestEntry }>(
        "asset:createNative",
        {
          skillName: input.skillName,
          kind: "composite",
          authoringMode: input.authoringMode,
          ...(input.description ? { description: input.description } : {}),
        },
      );
      if (!resp.ok || !resp.data) {
        setCreateModalError(resp.error?.message ?? "新建组合工作流失败");
        return;
      }
      const createdId = resp.data.asset.assetId;
      setCreateModalOpen(false);
      setActiveTab("canvas");
      setStatusMessage(`已创建组合工作流 "${resp.data.asset.skillName}"`);
      await loadAssets();
      setSelectedWorkflowId(createdId);
      await onDataMutated();
    } finally {
      setCreatingWorkflow(false);
    }
  }

  function handleQuickAddLibraryAsset(asset: AssetManifestEntry): string {
    setErrorMessage(null);
    const existingBoundSlot = editSlots.find((slot) => {
      if (pendingBindings[slot.slotKey] === asset.assetId) {
        return true;
      }
      const persisted = dagReport?.slotResolutions.find((r) => r.slotKey === slot.slotKey);
      return persisted?.resolvedAssetId === asset.assetId;
    });
    if (existingBoundSlot) {
      return existingBoundSlot.slotKey;
    }

    const slotKey = generateUniqueSlotKey(asset.skillName, editSlots);
    setEditSlots((prev) => [...prev, { slotKey, skillName: asset.skillName }]);
    setPendingBindings((prev) => ({
      ...prev,
      [slotKey]: asset.assetId,
    }));
    setSelectedCandidateBySlot((prev) => ({
      ...prev,
      [slotKey]: asset.assetId,
    }));
    return slotKey;
  }

  function handleManualAddUncollectedSkill(input: {
    readonly skillName: string;
    readonly sourceHint?: string;
  }): boolean {
    const normalizedName = input.skillName.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalizedName) || normalizedName.length > 64) {
      setErrorMessage("技能英文名称仅支持 1–64 位小写字母、数字和单短横线（如 code-reviewer）");
      return false;
    }
    setErrorMessage(null);
    const slotKey = generateUniqueSlotKey(normalizedName, editSlots);
    setEditSlots((prev) => [
      ...prev,
      {
        slotKey,
        skillName: normalizedName,
        ...(input.sourceHint ? { sourceHint: input.sourceHint } : {}),
      },
    ]);
    return true;
  }

  function handleRemoveSlot(slotKey: string): void {
    setEditSlots((prev) => prev.filter((slot) => slot.slotKey !== slotKey));
    setEditStages((prev) =>
      prev.map((stage) => {
        if (stage.dependencySlotKey !== slotKey) {
          return stage;
        }
        const { dependencySlotKey: _removed, ...rest } = stage;
        return rest;
      }),
    );
    setPendingBindings((prev) => {
      if (!(slotKey in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[slotKey];
      return next;
    });
    if (selection.kind === "handwritten-slot" && selection.slotKey === slotKey) {
      setSelection({ kind: "handwritten-root" });
    }
  }

  const handleInsertStageAt = useCallback((insertIndex: number) => {
    setEditStages((prev) => {
      const { stages: nextStages, insertedStage } = insertStageAt(prev, insertIndex);
      setSelection({ kind: "stage", stageId: insertedStage.stageId });
      return nextStages;
    });
  }, []);

  const handleReorderStage = useCallback((fromIdx: number, toIdx: number) => {
    setEditStages((prev) => moveStage(prev, fromIdx, toIdx));
  }, []);

  function handleUpdateStageAt(stageIndex: number, patch: Partial<WorkflowStage>): void {
    setEditStages((prev) => {
      const next = prev.map((stage, idx) => {
        if (idx !== stageIndex) {
          return stage;
        }
        return {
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
      });
      return renumberStages(next);
    });
  }

  function handleQuickPickAssetForStage(stageIndex: number, asset: AssetManifestEntry): void {
    const slotKey = handleQuickAddLibraryAsset(asset);
    handleUpdateStageAt(stageIndex, { dependencySlotKey: slotKey });
  }

  function handleDeleteStage(stageIndex: number): void {
    if (editStages.length <= 1) {
      return;
    }
    const next = renumberStages(editStages.filter((_, idx) => idx !== stageIndex));
    setEditStages(next);
    const fallbackStage = next[Math.min(stageIndex, next.length - 1)];
    setSelection(
      fallbackStage ? { kind: "stage", stageId: fallbackStage.stageId } : { kind: "trigger" },
    );
  }

  async function handleSaveWorkflow(): Promise<void> {
    if (!selectedWorkflowId || !doc) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);

    const draftSpec = buildDraftVisualSpec();
    const payload =
      doc.authoringMode === "visual" && draftSpec
        ? { assetId: selectedWorkflowId, spec: draftSpec, compileSkillMd: true }
        : {
            assetId: selectedWorkflowId,
            handwrittenManifest: {
              schemaVersion: "1.0" as const,
              portableDependencies: editSlots,
            },
            compileSkillMd: false,
          };

    const saveResp = await window.skillStudio.invoke("workflow:saveSpec", payload);
    if (!saveResp.ok) {
      const details = saveResp.error?.details;
      if (
        details?.reason === "EXTERNAL_SKILL_MD_MODIFIED" &&
        typeof details.diffText === "string" &&
        typeof details.planDigest === "string"
      ) {
        setConflictModal({
          assetId: selectedWorkflowId,
          diffText: details.diffText,
          planDigest: details.planDigest,
        });
        setErrorMessage(saveResp.error?.message ?? "检测到外部手改冲突，已暂停覆盖");
        return;
      }
      setErrorMessage(saveResp.error?.message ?? "保存工作流失败");
      return;
    }

    // Automatically chain explicit bindings chosen from the Skill Library picker
    const activeSlotKeys = new Set(editSlots.map((slot) => slot.slotKey));
    let bindError: string | null = null;
    for (const [slotKey, targetAssetId] of Object.entries(pendingBindings)) {
      if (!activeSlotKeys.has(slotKey)) {
        continue;
      }
      const bindResp = await window.skillStudio.invoke("workflow:bindDependency", {
        workflowAssetId: selectedWorkflowId,
        slotKey,
        targetAssetId,
      });
      if (!bindResp.ok && !bindError) {
        bindError = bindResp.error?.message ?? "自动关联已选子技能版本失败";
      }
    }

    setPendingBindings({});
    await loadSelectedWorkflow(selectedWorkflowId, { preserveSelection: true });
    await onDataMutated();

    if (impactTargetId) {
      const imp = await window.skillStudio.invoke<WorkflowImpactReportView>("workflow:getImpact", {
        assetId: impactTargetId,
      });
      if (imp.ok && imp.data) {
        setImpactReport(imp.data);
      }
    }

    if (bindError) {
      setErrorMessage(bindError);
      return;
    }

    setStatusMessage(
      doc.authoringMode === "visual"
        ? `已保存分步编排并编译标准 SKILL.md：${doc.asset.skillName}`
        : `已保存依赖配置（SKILL.md 原文保持不变）：${doc.asset.skillName}`,
    );
  }

  async function handleConfirmBindSlot(slotKey: string): Promise<void> {
    if (!selectedWorkflowId) {
      return;
    }
    const targetAssetId = selectedCandidateBySlot[slotKey];
    if (!targetAssetId) {
      setErrorMessage("请先在下拉列表中选择要使用的技能版本");
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke("workflow:bindDependency", {
      workflowAssetId: selectedWorkflowId,
      slotKey,
      targetAssetId,
    });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "绑定所选技能版本失败");
      return;
    }
    setStatusMessage("已确认并绑定所选子技能版本");
    await loadSelectedWorkflow(selectedWorkflowId, { preserveSelection: true });
    if (impactTargetId) {
      const imp = await window.skillStudio.invoke<WorkflowImpactReportView>("workflow:getImpact", {
        assetId: impactTargetId,
      });
      if (imp.ok && imp.data) {
        setImpactReport(imp.data);
      }
    }
  }

  async function handleResolveConflict(
    resolution: "adopt-external-handwritten" | "regenerate-from-spec",
  ): Promise<void> {
    if (!conflictModal) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const draftSpec = buildDraftVisualSpec();
    const resp = await window.skillStudio.invoke("workflow:resolveExternalConflict", {
      assetId: conflictModal.assetId,
      resolution,
      planDigest: conflictModal.planDigest,
      ...(resolution === "regenerate-from-spec" && draftSpec ? { spec: draftSpec } : {}),
    });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "裁决外部修改冲突失败");
      return;
    }
    const resolvedAssetId = conflictModal.assetId;
    setConflictModal(null);
    setStatusMessage(
      resolution === "regenerate-from-spec"
        ? "已确认按分步编排重新生成 SKILL.md 并同步摘要"
        : "已采纳外部编辑器修改并切换为手写文档模式",
    );
    await loadAssets();
    await loadSelectedWorkflow(resolvedAssetId);
    await onDataMutated();
  }

  if (!activeLibrary) {
    return (
      <div className="ag-card">
        <p className="ag-secondary" style={{ margin: 0 }}>
          尚未打开本地个人技能库，请先在「概览」页创建或关联技能库后再编排组合工作流。
        </p>
      </div>
    );
  }

  const toolbarBadge = deriveToolbarStatusBadge({
    doc,
    dagReport,
    editSlots,
    pendingBindings,
    allAssets,
  });

  return (
    <div className="ag-wf-workspace">
      {errorMessage ? (
        <div role="alert" className="ag-banner ag-banner--danger" style={{ flexShrink: 0 }}>
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {statusMessage ? (
        <output className="ag-banner ag-banner--success" style={{ flexShrink: 0 }}>
          {statusMessage}
        </output>
      ) : null}

      {/* Top Slim Toolbar */}
      <section aria-label="工作流工具栏" className="ag-wf-toolbar">
        <div className="ag-wf-toolbar__group">
          {compositeWorkflows.length > 0 ? (
            <div className="ag-wf-switcher-wrap">
              <StudioSelect
                aria-label="选择当前工作流"
                mono
                value={selectedWorkflowId ?? ""}
                onValueChange={(next) => setSelectedWorkflowId(next as AssetId)}
                options={compositeWorkflows.map((wf) => ({
                  value: wf.assetId,
                  label: `${wf.skillName}（${wf.authoringMode === "handwritten" ? AUTHORING_MODE_LABELS.handwritten : AUTHORING_MODE_LABELS.visual}）`,
                }))}
              />
            </div>
          ) : null}

          <button
            type="button"
            aria-label="+ 新建工作流"
            onClick={() => {
              setCreateModalError(null);
              setCreateModalOpen(true);
            }}
            className="ag-btn ag-btn--soft"
          >
            <StudioIcon name="plus" size={14} />
            <span>新建工作流</span>
          </button>

          {toolbarBadge ? (
            <StatusBadge tone={toolbarBadge.tone}>{toolbarBadge.label}</StatusBadge>
          ) : null}
        </div>

        <div className="ag-wf-toolbar__group">
          {doc ? (
            <>
              <button
                type="button"
                onClick={() => onNavigateToAgents(doc.asset.assetId)}
                className="ag-btn"
              >
                <StudioIcon name="agents" size={14} />
                <span>前往应用工具开启</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveWorkflow()}
                className="ag-btn ag-btn--primary"
              >
                <span>{doc.authoringMode === "visual" ? "保存并编译工作流" : "保存依赖配置"}</span>
              </button>
            </>
          ) : null}
        </div>
      </section>

      {/* Top Mode Switch Tabs */}
      <div className="ag-wf-tabbar">
        <div role="tablist" aria-label="工作流视图切换" className="ag-tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "canvas"}
            onClick={() => void handleSwitchTab("canvas")}
            className={`ag-tab${activeTab === "canvas" ? " ag-tab--active" : ""}`}
          >
            画布编排
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "preview"}
            disabled={!doc}
            onClick={() => void handleSwitchTab("preview")}
            className={`ag-tab${activeTab === "preview" ? " ag-tab--active" : ""}`}
          >
            SKILL.md 预览
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "impact"}
            onClick={() => void handleSwitchTab("impact")}
            className={`ag-tab${activeTab === "impact" ? " ag-tab--active" : ""}`}
          >
            引用影响
          </button>
        </div>

        {doc?.hasExternalSkillMdDrift && preview?.conflictPlanDigest ? (
          <div className="ag-row" style={{ gap: 8 }}>
            <span style={{ fontSize: 12, color: "var(--ag-warning)" }}>
              磁盘上的 <code>SKILL.md</code> 已被外部修改
            </span>
            <button
              type="button"
              onClick={() => {
                if (!preview.conflictPlanDigest) {
                  return;
                }
                setConflictModal({
                  assetId: doc.asset.assetId,
                  diffText: preview.diffText,
                  planDigest: preview.conflictPlanDigest,
                });
              }}
              className="ag-btn ag-btn--sm"
            >
              查看差异并裁决冲突
            </button>
          </div>
        ) : null}
      </div>

      {/* Main Content Area by Active Tab */}
      {activeTab === "impact" ? (
        <WorkflowImpactTab
          allAssets={allAssets}
          impactTargetId={impactTargetId}
          impactReport={impactReport}
          onChangeTargetId={setImpactTargetId}
        />
      ) : !doc ? (
        <div className="ag-wf-empty-stage">
          <div className="ag-wf-empty-stage__inner">
            <StudioIcon name="workflows" size={28} />
            <h2 className="ag-section-title" style={{ margin: 0 }}>
              还没有组合工作流
            </h2>
            <p className="ag-secondary" style={{ margin: 0 }}>
              将多个常用技能按步骤串联为一套标准协作流程，在节点画布中直观编排并一键整套开启。
            </p>
            <button
              type="button"
              aria-label="+ 新建第一个工作流"
              onClick={() => {
                setCreateModalError(null);
                setCreateModalOpen(true);
              }}
              className="ag-btn ag-btn--primary"
            >
              <StudioIcon name="plus" size={14} />
              <span>新建第一个工作流</span>
            </button>
          </div>
        </div>
      ) : activeTab === "preview" ? (
        <WorkflowPreviewTab
          authoringMode={doc.authoringMode}
          markdownContent={preview?.compiledMarkdown ?? doc.skillMdContent}
          hasExternalDrift={doc.hasExternalSkillMdDrift}
          canOpenConflictModal={Boolean(preview?.conflictPlanDigest)}
          onRefreshPreview={() => syncPreviewFromDraft({ openConflictModal: true })}
          onOpenConflictModal={() => {
            if (!preview?.conflictPlanDigest) {
              return;
            }
            setConflictModal({
              assetId: doc.asset.assetId,
              diffText: preview.diffText,
              planDigest: preview.conflictPlanDigest,
            });
          }}
        />
      ) : (
        <div className="ag-wf-split">
          <WorkflowCanvas
            key={`${doc.asset.assetId}:${doc.authoringMode}`}
            workflowId={doc.asset.assetId}
            skillName={doc.asset.skillName}
            authoringMode={doc.authoringMode}
            description={editDescription}
            stages={editStages}
            slots={editSlots}
            dagReport={dagReport}
            pendingBindings={pendingBindings}
            allAssets={allAssets}
            selection={selection}
            onSelect={setSelection}
            onInsertStageAt={handleInsertStageAt}
            onReorderStage={handleReorderStage}
            {...(onOpenAssetInLibrary
              ? { onOpenInLibrary: () => onOpenAssetInLibrary(doc.asset.assetId) }
              : {})}
          />

          <WorkflowInspectorDrawer
            doc={doc}
            dagReport={dagReport}
            allAssets={allAssets}
            selection={selection}
            editDescription={editDescription}
            editSlots={editSlots}
            editStages={editStages}
            pendingBindings={pendingBindings}
            selectedCandidateBySlot={selectedCandidateBySlot}
            onChangeDescription={setEditDescription}
            onQuickAddLibraryAsset={(asset) => {
              handleQuickAddLibraryAsset(asset);
            }}
            onManualAddUncollectedSkill={handleManualAddUncollectedSkill}
            onRemoveSlot={handleRemoveSlot}
            onSelectCandidateForSlot={(slotKey, targetAssetId) =>
              setSelectedCandidateBySlot((prev) => ({
                ...prev,
                [slotKey]: targetAssetId,
              }))
            }
            onConfirmBindSlot={handleConfirmBindSlot}
            onUpdateStageAt={handleUpdateStageAt}
            onQuickPickAssetForStage={handleQuickPickAssetForStage}
            onMoveStage={handleReorderStage}
            onDeleteStage={handleDeleteStage}
            {...(onOpenAssetInLibrary
              ? { onOpenInLibrary: () => onOpenAssetInLibrary(doc.asset.assetId) }
              : {})}
          />
        </div>
      )}

      <WorkflowCreateModal
        open={createModalOpen}
        submitting={creatingWorkflow}
        errorMessage={createModalError}
        onClose={() => setCreateModalOpen(false)}
        onCreate={handleCreateWorkflow}
      />

      {conflictModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="外部编辑器修改冲突裁决"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal ag-modal--lg">
            <h3 className="ag-modal__title">检测到外部编辑器修改了 SKILL.md（已暂停自动覆盖）</h3>
            <p className="ag-secondary" style={{ margin: 0 }}>
              磁盘上的 <code>SKILL.md</code>{" "}
              与上次分步编排生成记录不一致。请对比下方差异并选择处理方式：
            </p>
            <div className="ag-diff-file">
              <pre className="ag-diff-pre" style={{ maxHeight: 280, overflowY: "auto" }}>
                {renderColoredDiffLines(conflictModal.diffText)}
              </pre>
            </div>
            <div className="ag-modal__footer">
              <button type="button" onClick={() => setConflictModal(null)} className="ag-btn">
                暂不覆盖（保留现场）
              </button>
              <button
                type="button"
                onClick={() => void handleResolveConflict("adopt-external-handwritten")}
                className="ag-btn"
              >
                采纳外部手改并转为手写模式
              </button>
              <button
                type="button"
                onClick={() => void handleResolveConflict("regenerate-from-spec")}
                className="ag-btn ag-btn--warning"
              >
                按分步编排重新生成覆盖
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
