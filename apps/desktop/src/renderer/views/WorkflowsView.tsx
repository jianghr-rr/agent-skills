import type {
  AssetId,
  AssetKind,
  AssetManifestEntry,
  PortableDependencySlot,
  RegisteredLibrary,
  SKILL_STUDIO_SCHEMA_VERSION,
  WorkflowBinding,
  WorkflowSpec,
  WorkflowStage,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useState } from "react";
import { type SemanticBadgeTone, StatusBadge, StudioIcon } from "../components/StudioIcons";
import { TechnicalDetailsDisclosure } from "../components/TechnicalDetailsDisclosure";
import { WorkflowStageBuilder } from "../components/WorkflowStageBuilder";

interface EnrichedLibraryAssetItem {
  readonly asset: AssetManifestEntry;
}

interface WorkflowDocumentView {
  readonly asset: AssetManifestEntry;
  readonly authoringMode: "visual" | "handwritten";
  readonly sourceDir: string;
  readonly visualSpec: WorkflowSpec | null;
  readonly handwrittenManifest: {
    readonly schemaVersion: typeof SKILL_STUDIO_SCHEMA_VERSION;
    readonly portableDependencies: PortableDependencySlot[];
  } | null;
  readonly portableDependencies: PortableDependencySlot[];
  readonly bindings: WorkflowBinding[];
  readonly skillMdContent: string;
  readonly diskSkillMdSha256: string;
  readonly hasExternalSkillMdDrift: boolean;
}

interface WorkflowSlotResolutionView {
  readonly slotKey: string;
  readonly expectedSkillName: string;
  readonly sourceHint?: string;
  readonly status:
    | "RESOLVED_BOUND"
    | "RESOLVED_SINGLE_CANDIDATE"
    | "UNBOUND_AMBIGUOUS"
    | "MISSING_DEPENDENCY"
    | "BROKEN_BINDING";
  readonly boundTargetAssetId: AssetId | null;
  readonly resolvedAssetId: AssetId | null;
  readonly candidates: Array<{
    readonly assetId: AssetId;
    readonly skillName: string;
    readonly kind: AssetKind;
    readonly sourceRef: string;
  }>;
}

interface WorkflowDagReportView {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly compositeLayer: number;
  readonly valid: boolean;
  readonly slotResolutions: WorkflowSlotResolutionView[];
  readonly expandedDependencies: Array<{
    readonly assetId: AssetId;
    readonly skillName: string;
    readonly kind: AssetKind;
    readonly compositeLayer: number;
    readonly depth: number;
  }>;
  readonly issues: Array<{
    readonly code: string;
    readonly message: string;
    readonly slotKey?: string;
  }>;
}

interface WorkflowCompilePreviewView {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly authoringMode: "visual" | "handwritten";
  readonly compiledMarkdown: string;
  readonly compiledSha256: string;
  readonly diskSkillMdContent: string;
  readonly diskSkillMdSha256: string;
  readonly expectedGeneratedSha256: string | null;
  readonly hasExternalConflict: boolean;
  readonly diffText: string;
  readonly conflictPlanDigest: string | null;
}

interface WorkflowImpactReportView {
  readonly targetAssetId: AssetId;
  readonly targetSkillName: string;
  readonly targetKind: AssetKind;
  readonly directReferrers: Array<{
    readonly workflowAssetId: AssetId;
    readonly workflowSkillName: string;
    readonly slotKey: string;
  }>;
  readonly indirectReferrers: Array<{
    readonly workflowAssetId: AssetId;
    readonly workflowSkillName: string;
    readonly slotKey: string;
    readonly viaWorkflowSkillName: string | null;
  }>;
}

interface ExternalConflictModalState {
  readonly assetId: AssetId;
  readonly diffText: string;
  readonly planDigest: string;
}

export interface WorkflowsViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onDataMutated: () => Promise<void>;
  readonly onNavigateToAgents: (assetId?: AssetId) => void;
}

const SLOT_STATUS_LABELS: Readonly<Record<WorkflowSlotResolutionView["status"], string>> = {
  RESOLVED_BOUND: "已显式绑定本机资产",
  RESOLVED_SINGLE_CANDIDATE: "唯一匹配候选就绪",
  UNBOUND_AMBIGUOUS: "多同名候选待显式绑定 (UNBOUND_AMBIGUOUS · 禁止静默猜测)",
  MISSING_DEPENDENCY: "依赖尚未加入资产库",
  BROKEN_BINDING: "绑定目标已失效",
};

const SLOT_STATUS_TONES: Readonly<Record<WorkflowSlotResolutionView["status"], SemanticBadgeTone>> =
  {
    RESOLVED_BOUND: "primary",
    RESOLVED_SINGLE_CANDIDATE: "accent",
    UNBOUND_AMBIGUOUS: "warning",
    MISSING_DEPENDENCY: "danger",
    BROKEN_BINDING: "danger",
  };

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
  const { activeLibrary, onDataMutated, onNavigateToAgents } = props;

  const [allAssets, setAllAssets] = useState<AssetManifestEntry[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<AssetId | null>(null);

  const [newName, setNewName] = useState("");
  const [newMode, setNewMode] = useState<"visual" | "handwritten">("visual");
  const [newDesc, setNewDesc] = useState("");

  const [doc, setDoc] = useState<WorkflowDocumentView | null>(null);
  const [editDescription, setEditDescription] = useState("");
  const [editSlots, setEditSlots] = useState<PortableDependencySlot[]>([]);
  const [editStages, setEditStages] = useState<WorkflowStage[]>([]);
  const [generatedSha, setGeneratedSha] = useState("");

  const [slotKeyInput, setSlotKeyInput] = useState("");
  const [slotSkillInput, setSlotSkillInput] = useState("");
  const [slotHintInput, setSlotHintInput] = useState("");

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

  const compositeWorkflows = allAssets.filter((a) => a.kind === "composite");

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
      const composites = entries.filter((a) => a.kind === "composite");
      setSelectedWorkflowId((prev) => {
        if (prev && composites.some((c) => c.assetId === prev)) {
          return prev;
        }
        return composites[0]?.assetId ?? null;
      });
    }
  }, [activeLibrary]);

  const loadSelectedWorkflow = useCallback(async (workflowId: AssetId) => {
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
      setDoc(docResp.data);
      setEditSlots(docResp.data.portableDependencies);
      if (docResp.data.visualSpec) {
        setEditDescription(docResp.data.visualSpec.description);
        setEditStages(docResp.data.visualSpec.stages);
        setGeneratedSha(docResp.data.visualSpec.generatedSkillMdSha256);
      } else {
        setEditDescription("");
        setEditStages([]);
        setGeneratedSha(docResp.data.diskSkillMdSha256);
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
  }, []);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  useEffect(() => {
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

  function buildDraftVisualSpec(): WorkflowSpec | null {
    if (doc?.authoringMode !== "visual") return null;
    return {
      schemaVersion: "1.0",
      skillName: doc.asset.skillName,
      description:
        editDescription.trim() ||
        `Portable multi-stage composite workflow (${doc.asset.skillName}).`,
      portableDependencies: editSlots,
      stages: editStages,
      generatedSkillMdSha256: generatedSha,
    };
  }

  async function handleCreateWorkflow(e: FormEvent): Promise<void> {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke<{ asset: AssetManifestEntry }>(
      "asset:createNative",
      {
        skillName: newName.trim(),
        kind: "composite",
        authoringMode: newMode,
        ...(newDesc.trim() ? { description: newDesc.trim() } : {}),
      },
    );
    if (!resp.ok || !resp.data) {
      setErrorMessage(resp.error?.message ?? "新建组合工作流失败");
      return;
    }
    const createdId = resp.data.asset.assetId;
    setNewName("");
    setNewDesc("");
    setStatusMessage(`已创建组合工作流 "${resp.data.asset.skillName}"`);
    await loadAssets();
    setSelectedWorkflowId(createdId);
    await onDataMutated();
  }

  function handleAddPortableSlot(): void {
    const key = slotKeyInput.trim();
    const skill = slotSkillInput.trim();
    const hint = slotHintInput.trim();
    if (!key || !skill) return;
    if (editSlots.some((s) => s.slotKey === key)) {
      setErrorMessage(`依赖槽位 "${key}" 已存在`);
      return;
    }
    setErrorMessage(null);
    setEditSlots([
      ...editSlots,
      {
        slotKey: key,
        skillName: skill,
        ...(hint ? { sourceHint: hint } : {}),
      },
    ]);
    setSlotKeyInput("");
    setSlotSkillInput("");
    setSlotHintInput("");
  }

  function handleRemovePortableSlot(slotKey: string): void {
    setEditSlots(editSlots.filter((s) => s.slotKey !== slotKey));
    setEditStages(
      editStages.map((stg) => {
        if (stg.dependencySlotKey !== slotKey) return stg;
        const { dependencySlotKey: _removed, ...rest } = stg;
        return rest;
      }),
    );
  }

  async function handlePreviewDraft(): Promise<void> {
    if (!selectedWorkflowId) return;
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
      if (resp.data.hasExternalConflict && resp.data.conflictPlanDigest) {
        setConflictModal({
          assetId: selectedWorkflowId,
          diffText: resp.data.diffText,
          planDigest: resp.data.conflictPlanDigest,
        });
      }
    } else {
      setErrorMessage(resp.error?.message ?? "生成编译预览失败");
    }
  }

  async function handleSaveWorkflow(): Promise<void> {
    if (!selectedWorkflowId || !doc) return;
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

    const resp = await window.skillStudio.invoke("workflow:saveSpec", payload);
    if (!resp.ok) {
      const details = resp.error?.details;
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
        setErrorMessage(resp.error?.message ?? "检测到外部手改冲突，已暂停覆盖");
        return;
      }
      setErrorMessage(resp.error?.message ?? "保存工作流失败");
      return;
    }

    setStatusMessage(
      doc.authoringMode === "visual"
        ? `已保存可视化编排配置并重新编译标准 SKILL.md：${doc.asset.skillName}`
        : `已保存手写模式依赖清单（原样保留 SKILL.md）：${doc.asset.skillName}`,
    );
    await loadSelectedWorkflow(selectedWorkflowId);
    await onDataMutated();
  }

  async function handleBindSlot(slotKey: string): Promise<void> {
    if (!selectedWorkflowId) return;
    const targetAssetId = selectedCandidateBySlot[slotKey];
    if (!targetAssetId) {
      setErrorMessage(`请先为槽位 "${slotKey}" 选择要绑定的本地候选资产`);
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
      setErrorMessage(resp.error?.message ?? "显式绑定依赖失败");
      return;
    }
    setStatusMessage(`已将依赖槽位 "${slotKey}" 显式绑定至资产 ${targetAssetId}`);
    await loadSelectedWorkflow(selectedWorkflowId);
    if (impactTargetId) {
      const imp = await window.skillStudio.invoke<WorkflowImpactReportView>("workflow:getImpact", {
        assetId: impactTargetId,
      });
      if (imp.ok && imp.data) setImpactReport(imp.data);
    }
  }

  async function handleResolveConflict(
    resolution: "adopt-external-handwritten" | "regenerate-from-spec",
  ): Promise<void> {
    if (!conflictModal) return;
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
    setConflictModal(null);
    setStatusMessage(
      resolution === "regenerate-from-spec"
        ? "已确认按可视化配置重新生成 SKILL.md 并同步摘要"
        : "已采纳外部编辑器修改并切换为手写权威模式",
    );
    await loadSelectedWorkflow(conflictModal.assetId);
    await onDataMutated();
  }

  if (!activeLibrary) {
    return (
      <div className="ag-card">
        <p className="ag-secondary" style={{ margin: 0 }}>
          尚未激活本地个人资产库，请先在“概览”页创建或关联资产库后再编排组合工作流。
        </p>
      </div>
    );
  }

  return (
    <div className="ag-stack">
      {errorMessage ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {statusMessage ? (
        <output className="ag-banner ag-banner--success">{statusMessage}</output>
      ) : null}

      <section aria-label="组合工作流创建与切换" className="ag-card">
        <h2 className="ag-section-title">新建或选择两层组合工作流</h2>
        <form
          onSubmit={(e) => void handleCreateWorkflow(e)}
          className="ag-row"
          style={{ alignItems: "center" }}
        >
          <input
            aria-label="新工作流名称"
            placeholder="工作流名称 (如 feature-spec-flow)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="ag-input ag-mono"
            style={{ width: 220 }}
          />
          <select
            aria-label="工作流创作模式"
            value={newMode}
            onChange={(e) => setNewMode(e.target.value as "visual" | "handwritten")}
            className="ag-select"
          >
            <option value="visual">可视化模式 (visual)</option>
            <option value="handwritten">手写模式 (handwritten)</option>
          </select>
          <input
            aria-label="新工作流描述"
            placeholder="标准 Skill 触发与编排目标描述（建议 >= 20 字符）"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            className="ag-input"
            style={{ flex: 1, minWidth: 240 }}
          />
          <button type="submit" disabled={!newName.trim()} className="ag-btn ag-btn--primary">
            <StudioIcon name="plus" size={14} />
            <span>新建组合工作流</span>
          </button>
        </form>

        {compositeWorkflows.length > 0 ? (
          <div className="ag-row-between" style={{ paddingTop: 4 }}>
            <label className="ag-row">
              <span className="ag-field__label">当前编辑工作流:</span>
              <select
                aria-label="选择当前组合工作流"
                value={selectedWorkflowId ?? ""}
                onChange={(e) => setSelectedWorkflowId(e.target.value as AssetId)}
                className="ag-select ag-mono"
              >
                {compositeWorkflows.map((wf) => (
                  <option key={wf.assetId} value={wf.assetId}>
                    {wf.skillName} ({wf.authoringMode === "visual" ? "可视化编排" : "手写文档"})
                  </option>
                ))}
              </select>
            </label>

            {selectedWorkflowId ? (
              <button
                type="button"
                onClick={() => onNavigateToAgents(selectedWorkflowId)}
                className="ag-btn ag-btn--soft"
              >
                前往宿主管理整套去重启用
              </button>
            ) : null}
          </div>
        ) : (
          <p className="ag-muted" style={{ margin: 0 }}>
            当前资产库尚未创建组合工作流。
          </p>
        )}
      </section>

      {doc ? (
        <section aria-label="工作流编排与依赖绑定面板" className="ag-card">
          <div className="ag-section-header">
            <div>
              <div className="ag-row">
                <h2 className="ag-section-title">
                  工作流编排：<code>{doc.asset.skillName}</code>
                </h2>
                <StatusBadge tone={doc.authoringMode === "visual" ? "primary" : "accent"}>
                  {doc.authoringMode === "visual"
                    ? "可视化模式 · workflow.spec.json 权威"
                    : "手写模式 · SKILL.md 权威"}
                </StatusBadge>
              </div>
              {dagReport ? (
                <div className="ag-row" style={{ marginTop: 6 }}>
                  <span className="ag-muted">组合嵌套层级：</span>
                  <StatusBadge tone="primary" mono>
                    {dagReport.compositeLayer} / 2 层
                  </StatusBadge>
                  <span className="ag-muted">（普通非组合 Skill 计 0 层） · DAG 校验：</span>
                  <StatusBadge tone={dagReport.valid ? "success" : "danger"}>
                    {dagReport.valid ? "通过（无环路 · 绑定完整）" : "待完善或存在冲突"}
                  </StatusBadge>
                </div>
              ) : null}
            </div>

            <div className="ag-row">
              {doc.authoringMode === "visual" ? (
                <button type="button" onClick={() => void handlePreviewDraft()} className="ag-btn">
                  刷新编译预览
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleSaveWorkflow()}
                className="ag-btn ag-btn--accent"
              >
                {doc.authoringMode === "visual" ? "保存并编译工作流" : "保存手写依赖清单"}
              </button>
            </div>
          </div>

          {doc.hasExternalSkillMdDrift && preview?.conflictPlanDigest ? (
            <div role="alert" className="ag-banner ag-banner--warning">
              <span>
                检测到外部编辑器已修改 <code>SKILL.md</code>（磁盘 SHA-256
                漂移），系统已自动暂停覆盖。
              </span>
              <button
                type="button"
                onClick={() => {
                  const conflictPlanDigest = preview.conflictPlanDigest;
                  if (!conflictPlanDigest) return;
                  setConflictModal({
                    assetId: doc.asset.assetId,
                    diffText: preview.diffText,
                    planDigest: conflictPlanDigest,
                  });
                }}
                className="ag-btn ag-btn--sm"
              >
                查看差异并裁决冲突
              </button>
            </div>
          ) : null}

          <div className="ag-subcard">
            <strong style={{ fontSize: 13.5 }}>
              可移植依赖槽位声明与本机资产显式绑定（多同名候选禁止静默自动绑定）
            </strong>

            <div className="ag-row">
              <input
                aria-label="新增槽位标识"
                placeholder="槽位 slotKey (如 review)"
                value={slotKeyInput}
                onChange={(e) => setSlotKeyInput(e.target.value)}
                className="ag-input ag-mono"
                style={{ width: 170 }}
              />
              <input
                aria-label="期望依赖 Skill 名称"
                placeholder="依赖 skillName (如 code-reviewer)"
                value={slotSkillInput}
                onChange={(e) => setSlotSkillInput(e.target.value)}
                className="ag-input ag-mono"
                style={{ width: 220 }}
              />
              <input
                aria-label="可移植来源提示"
                placeholder="可选来源提示 URL (如 https://github.com/...)"
                value={slotHintInput}
                onChange={(e) => setSlotHintInput(e.target.value)}
                className="ag-input ag-mono"
                style={{ flex: 1, minWidth: 200 }}
              />
              <button
                type="button"
                disabled={!slotKeyInput.trim() || !slotSkillInput.trim()}
                onClick={handleAddPortableSlot}
                className="ag-btn"
              >
                + 添加依赖槽位
              </button>
            </div>

            {editSlots.length === 0 ? (
              <div className="ag-muted">当前尚未声明外部依赖槽位。</div>
            ) : (
              <div className="ag-stack-sm">
                {editSlots.map((slot) => {
                  const persistedRes =
                    dagReport?.slotResolutions.find((r) => r.slotKey === slot.slotKey) ?? null;
                  const matchingCandidates = allAssets.filter(
                    (a) => a.skillName === slot.skillName,
                  );
                  return (
                    <section
                      key={slot.slotKey}
                      aria-label={`依赖槽位行 ${slot.slotKey}`}
                      className="ag-subcard"
                    >
                      <div className="ag-row-between">
                        <div>
                          <div>
                            <strong className="ag-mono">{slot.slotKey}</strong> → 期望 Skill:{" "}
                            <code>{slot.skillName}</code>
                          </div>
                          <div className="ag-row" style={{ marginTop: 4 }}>
                            {persistedRes ? (
                              <StatusBadge tone={SLOT_STATUS_TONES[persistedRes.status]}>
                                状态：{SLOT_STATUS_LABELS[persistedRes.status]}
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="neutral">
                                状态：草稿未保存（请先点击保存工作流后再绑定）
                              </StatusBadge>
                            )}
                            {persistedRes?.resolvedAssetId ? (
                              <span className="ag-muted">已匹配就绪</span>
                            ) : null}
                          </div>
                        </div>

                        <div className="ag-row">
                          {matchingCandidates.length > 0 && persistedRes ? (
                            <>
                              <select
                                aria-label={`绑定候选资产 ${slot.slotKey}`}
                                value={
                                  selectedCandidateBySlot[slot.slotKey] ??
                                  matchingCandidates[0]?.assetId ??
                                  ""
                                }
                                onChange={(e) =>
                                  setSelectedCandidateBySlot((prev) => ({
                                    ...prev,
                                    [slot.slotKey]: e.target.value as AssetId,
                                  }))
                                }
                                className="ag-select ag-mono"
                              >
                                {matchingCandidates.map((cand) => (
                                  <option key={cand.assetId} value={cand.assetId}>
                                    {cand.skillName} ({cand.kind} · {cand.sourceRef})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleBindSlot(slot.slotKey)}
                                className="ag-btn ag-btn--sm ag-btn--primary"
                              >
                                显式绑定槽位 {slot.slotKey}
                              </button>
                            </>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => handleRemovePortableSlot(slot.slotKey)}
                            className="ag-btn ag-btn--sm"
                          >
                            移除槽位
                          </button>
                        </div>
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>

          {doc.authoringMode === "visual" ? (
            <>
              <label className="ag-field">
                <span className="ag-field__label">工作流标准描述 (Frontmatter description)</span>
                <input
                  aria-label="编辑工作流描述"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="ag-input"
                />
              </label>

              <WorkflowStageBuilder
                stages={editStages}
                slots={editSlots}
                onChange={setEditStages}
              />

              <section aria-label="标准 SKILL.md 编译预览" className="ag-stack-sm">
                <strong style={{ fontSize: 13.5 }}>标准可移植 SKILL.md 实时预览</strong>
                <pre className="ag-code-block">
                  {preview?.compiledMarkdown ?? doc.skillMdContent}
                </pre>
              </section>
            </>
          ) : (
            <div className="ag-banner ag-banner--neutral">
              <span>
                当前工作流处于手写模式（handwritten），平台永不自动覆盖 <code>SKILL.md</code>
                ；如需编辑正文请前往“技能库”内置 Markdown 编辑器或外部编辑器。
              </span>
            </div>
          )}
          <TechnicalDetailsDisclosure
            items={[
              { label: "工作流编号", value: doc.asset.assetId },
              { label: "源码文件夹", value: doc.sourceDir },
              { label: "SKILL.md 摘要", value: doc.diskSkillMdSha256 },
            ]}
          />
        </section>
      ) : null}

      <section aria-label="底层资产工作流影响树" className="ag-card">
        <h2 className="ag-section-title">直接与间接工作流引用影响分析</h2>
        <label className="ag-row">
          <span className="ag-field__label">选择底层资产或子工作流:</span>
          <select
            aria-label="选择资产查看工作流影响树"
            value={impactTargetId}
            onChange={(e) => setImpactTargetId(e.target.value as AssetId | "")}
            className="ag-select ag-mono"
          >
            <option value="">（请选择资产查看引用方）</option>
            {allAssets.map((a) => (
              <option key={a.assetId} value={a.assetId}>
                {a.skillName} ({a.kind})
              </option>
            ))}
          </select>
        </label>

        {impactReport ? (
          <div className="ag-grid-2">
            <div className="ag-subcard">
              <strong>直接引用工作流（{impactReport.directReferrers.length} 项）</strong>
              <div className="ag-secondary ag-mono" style={{ fontSize: 12 }}>
                {impactReport.directReferrers
                  .map((r) => `${r.workflowSkillName} [槽位: ${r.slotKey}]`)
                  .join("、") || "无"}
              </div>
            </div>
            <div className="ag-subcard">
              <strong>间接引用工作流（{impactReport.indirectReferrers.length} 项）</strong>
              <div className="ag-secondary ag-mono" style={{ fontSize: 12 }}>
                {impactReport.indirectReferrers
                  .map(
                    (r) => `${r.workflowSkillName} [经由 ${r.viaWorkflowSkillName ?? "子工作流"}]`,
                  )
                  .join("、") || "无"}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {conflictModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="外部编辑器修改冲突裁决"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal ag-modal--lg">
            <h3 className="ag-modal__title">检测到外部编辑器并发手改冲突（已暂停自动覆盖）</h3>
            <p className="ag-secondary" style={{ margin: 0 }}>
              磁盘上的 <code>SKILL.md</code>{" "}
              摘要与上次可视化编译记录不一致。请审阅以下差异并显式选择处置方式：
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
                按可视化配置重新生成覆盖
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
