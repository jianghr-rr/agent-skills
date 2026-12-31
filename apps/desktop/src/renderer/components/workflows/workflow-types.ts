import type {
  AssetId,
  AssetKind,
  AssetManifestEntry,
  PortableDependencySlot,
  SKILL_STUDIO_SCHEMA_VERSION,
  WorkflowBinding,
  WorkflowSpec,
  WorkflowStage,
} from "@skill-studio/shared";
import type { SemanticBadgeTone } from "../StudioIcons";

export interface EnrichedLibraryAssetItem {
  readonly asset: AssetManifestEntry;
}

export interface WorkflowDocumentView {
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

export type WorkflowSlotResolutionStatus =
  | "RESOLVED_BOUND"
  | "RESOLVED_SINGLE_CANDIDATE"
  | "UNBOUND_AMBIGUOUS"
  | "MISSING_DEPENDENCY"
  | "BROKEN_BINDING";

export interface WorkflowSlotCandidateView {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly sourceRef: string;
}

export interface WorkflowSlotResolutionView {
  readonly slotKey: string;
  readonly expectedSkillName: string;
  readonly sourceHint?: string;
  readonly status: WorkflowSlotResolutionStatus;
  readonly boundTargetAssetId: AssetId | null;
  readonly resolvedAssetId: AssetId | null;
  readonly candidates: WorkflowSlotCandidateView[];
}

export interface WorkflowDagReportView {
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

export interface WorkflowCompilePreviewView {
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

export interface WorkflowImpactReportView {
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

export interface ExternalConflictModalState {
  readonly assetId: AssetId;
  readonly diffText: string;
  readonly planDigest: string;
}

export type WorkflowWorkspaceTab = "canvas" | "preview" | "impact";

export type WorkflowCanvasSelection =
  | { readonly kind: "trigger" }
  | { readonly kind: "stage"; readonly stageId: string }
  | { readonly kind: "handwritten-root" }
  | { readonly kind: "handwritten-slot"; readonly slotKey: string };

export type PendingSlotBindings = Readonly<Record<string, AssetId>>;

export type SlotTrafficTone = "ready" | "pending" | "missing";

export interface SlotVisualState {
  readonly tone: SemanticBadgeTone;
  readonly traffic: SlotTrafficTone;
  readonly label: string;
  readonly needsExplicitChoice: boolean;
  readonly resolvedAssetId: AssetId | null;
}

export const AUTHORING_MODE_LABELS: Readonly<Record<"visual" | "handwritten", string>> = {
  visual: "分步编排",
  handwritten: "手写文档",
};

export const ASSET_KIND_LABELS: Readonly<Record<AssetKind, string>> = {
  native: "自研技能",
  adapted: "本地改编",
  external: "外部收藏",
  composite: "子工作流",
};

export const SLOT_STATUS_LABELS: Readonly<Record<WorkflowSlotResolutionStatus, string>> = {
  RESOLVED_BOUND: "已选定版本",
  RESOLVED_SINGLE_CANDIDATE: "已自动匹配",
  UNBOUND_AMBIGUOUS: "多个同名技能，请手动选择版本",
  MISSING_DEPENDENCY: "技能库中暂未收录",
  BROKEN_BINDING: "所选版本已失效，请重新选择",
};

export const SLOT_STATUS_TONES: Readonly<Record<WorkflowSlotResolutionStatus, SemanticBadgeTone>> =
  {
    RESOLVED_BOUND: "success",
    RESOLVED_SINGLE_CANDIDATE: "success",
    UNBOUND_AMBIGUOUS: "warning",
    MISSING_DEPENDENCY: "danger",
    BROKEN_BINDING: "danger",
  };

export const DEFAULT_CHINESE_STAGE_GOAL = "明确本步骤需要完成的核心检查、处理或决策目标。";
export const DEFAULT_CHINESE_STAGE_INPUT = "上一步骤的输出内容";
export const DEFAULT_CHINESE_STAGE_OUTPUT = "本步骤确认后的交付结果";
export const DEFAULT_CHINESE_STOP_CONDITION =
  "若关键条件未满足或尚未获得人工确认，请停止推进并等待指示。";

export function formatAssetOptionMeta(input: {
  readonly kind: AssetKind;
  readonly sourceRef: string;
}): string {
  const kindLabel = ASSET_KIND_LABELS[input.kind];
  const trimmedRef = input.sourceRef.trim();
  if (!trimmedRef) {
    return kindLabel;
  }
  const compactRef =
    trimmedRef.length > 38 ? `…${trimmedRef.slice(trimmedRef.length - 36)}` : trimmedRef;
  return `${kindLabel} · ${compactRef}`;
}

export function generateUniqueSlotKey(
  skillName: string,
  existingSlots: readonly PortableDependencySlot[],
): string {
  const normalizedBase =
    skillName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 56)
      .replace(/-+$/g, "") || "skill";

  const taken = new Set(existingSlots.map((s) => s.slotKey));
  if (!taken.has(normalizedBase)) {
    return normalizedBase;
  }
  let suffix = 2;
  while (taken.has(`${normalizedBase}-${suffix}`)) {
    suffix += 1;
  }
  return `${normalizedBase}-${suffix}`;
}

export function renumberStages(stages: readonly WorkflowStage[]): WorkflowStage[] {
  return stages.map((stage, idx) => ({
    ...stage,
    order: idx + 1,
  }));
}

export function createDefaultChineseStage(
  existingStages: readonly WorkflowStage[],
  targetOrder: number,
): WorkflowStage {
  const existingIds = new Set(existingStages.map((s) => s.stageId));
  let candidateNum = Math.max(1, existingStages.length + 1);
  while (existingIds.has(`stage-${candidateNum}`)) {
    candidateNum += 1;
  }
  return {
    stageId: `stage-${candidateNum}`,
    order: targetOrder,
    title: `步骤 ${targetOrder}`,
    goal: DEFAULT_CHINESE_STAGE_GOAL,
    inputs: [DEFAULT_CHINESE_STAGE_INPUT],
    outputs: [DEFAULT_CHINESE_STAGE_OUTPUT],
    requiresHumanConfirmation: true,
    stopConditions: [DEFAULT_CHINESE_STOP_CONDITION],
  };
}

export function insertStageAt(
  stages: readonly WorkflowStage[],
  insertIndex: number,
): {
  readonly stages: WorkflowStage[];
  readonly insertedStage: WorkflowStage;
} {
  const clampedIdx = Math.max(0, Math.min(insertIndex, stages.length));
  const created = createDefaultChineseStage(stages, clampedIdx + 1);
  const next = [...stages];
  next.splice(clampedIdx, 0, created);
  const renumbered = renumberStages(next);
  const insertedStage = renumbered.find((s) => s.stageId === created.stageId) ?? created;
  return { stages: renumbered, insertedStage };
}

export function moveStage(
  stages: readonly WorkflowStage[],
  fromIdx: number,
  toIdx: number,
): WorkflowStage[] {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) {
    return renumberStages(stages);
  }
  if (fromIdx >= stages.length || toIdx >= stages.length) {
    return renumberStages(stages);
  }
  const copy = [...stages];
  const [moved] = copy.splice(fromIdx, 1);
  if (!moved) {
    return renumberStages(stages);
  }
  copy.splice(toIdx, 0, moved);
  return renumberStages(copy);
}

export function parseMultilineItems(raw: string, fallbackIfEmpty?: string): string[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0 && fallbackIfEmpty) {
    return [fallbackIfEmpty];
  }
  return lines;
}

export function resolveSlotVisualState(input: {
  readonly slot: PortableDependencySlot;
  readonly dagReport: WorkflowDagReportView | null;
  readonly pendingBindings: PendingSlotBindings;
  readonly allAssets: readonly AssetManifestEntry[];
}): SlotVisualState {
  const { slot, dagReport, pendingBindings, allAssets } = input;
  const pendingAssetId = pendingBindings[slot.slotKey];
  if (pendingAssetId) {
    const matched = allAssets.find(
      (a) => a.assetId === pendingAssetId && a.skillName === slot.skillName,
    );
    if (matched) {
      return {
        tone: "success",
        traffic: "ready",
        label: "已选定版本（待保存）",
        needsExplicitChoice: false,
        resolvedAssetId: matched.assetId,
      };
    }
  }

  const persisted =
    dagReport?.slotResolutions.find(
      (r) => r.slotKey === slot.slotKey && r.expectedSkillName === slot.skillName,
    ) ?? null;

  if (persisted) {
    const traffic: SlotTrafficTone =
      persisted.status === "RESOLVED_BOUND" || persisted.status === "RESOLVED_SINGLE_CANDIDATE"
        ? "ready"
        : persisted.status === "UNBOUND_AMBIGUOUS"
          ? "pending"
          : "missing";
    return {
      tone: SLOT_STATUS_TONES[persisted.status],
      traffic,
      label: SLOT_STATUS_LABELS[persisted.status],
      needsExplicitChoice:
        persisted.status === "UNBOUND_AMBIGUOUS" || persisted.status === "BROKEN_BINDING",
      resolvedAssetId: persisted.resolvedAssetId,
    };
  }

  const candidates = allAssets.filter((a) => a.skillName === slot.skillName);
  if (candidates.length === 0) {
    return {
      tone: "danger",
      traffic: "missing",
      label: "技能库中暂未收录",
      needsExplicitChoice: false,
      resolvedAssetId: null,
    };
  }
  if (candidates.length === 1) {
    return {
      tone: "accent",
      traffic: "ready",
      label: "可自动匹配（待保存）",
      needsExplicitChoice: false,
      resolvedAssetId: candidates[0]?.assetId ?? null,
    };
  }
  return {
    tone: "warning",
    traffic: "pending",
    label: "多个同名技能（请保存后选择版本）",
    needsExplicitChoice: true,
    resolvedAssetId: null,
  };
}

export function deriveToolbarStatusBadge(input: {
  readonly doc: WorkflowDocumentView | null;
  readonly dagReport: WorkflowDagReportView | null;
  readonly editSlots: readonly PortableDependencySlot[];
  readonly pendingBindings: PendingSlotBindings;
  readonly allAssets: readonly AssetManifestEntry[];
}): {
  readonly label: string;
  readonly tone: SemanticBadgeTone;
} | null {
  const { doc, dagReport, editSlots, pendingBindings, allAssets } = input;
  if (!doc) {
    return null;
  }
  if (doc.hasExternalSkillMdDrift) {
    return { label: "外部文件有变更", tone: "warning" };
  }

  let hasMissing = false;
  let hasPendingChoice = false;
  for (const slot of editSlots) {
    const state = resolveSlotVisualState({ slot, dagReport, pendingBindings, allAssets });
    if (state.traffic === "missing") {
      hasMissing = true;
    } else if (state.traffic === "pending") {
      hasPendingChoice = true;
    }
  }

  if (hasMissing) {
    return { label: "有待处理依赖", tone: "danger" };
  }
  if (hasPendingChoice || (dagReport !== null && !dagReport.valid)) {
    return { label: "有待处理依赖", tone: "warning" };
  }
  return { label: "依赖就绪", tone: "success" };
}
