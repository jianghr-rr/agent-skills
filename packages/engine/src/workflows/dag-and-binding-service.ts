import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetKind,
  type AssetManifestEntry,
  type HandwrittenWorkflowManifest,
  HandwrittenWorkflowManifestSchema,
  MAX_COMPOSITE_WORKFLOW_LAYERS,
  type PortableDependencySlot,
  StudioError,
  type WorkflowBinding,
  WorkflowBindingSchema,
  WorkflowSlotKeySchema,
  type WorkflowSpec,
  WorkflowSpecSchema,
  type WorkflowValidationIssueCode,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { computeSha256Hex } from "../lib/tree-hash.js";
import {
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
} from "../storage/library-manifest-store.js";

export const WORKFLOW_SPEC_FILENAME = "workflow.spec.json";
export const HANDWRITTEN_WORKFLOW_FILENAME = "skill-workflow.json";

export type WorkflowSlotResolutionStatus =
  | "RESOLVED_BOUND"
  | "RESOLVED_SINGLE_CANDIDATE"
  | "UNBOUND_AMBIGUOUS"
  | "MISSING_DEPENDENCY"
  | "BROKEN_BINDING";

export interface WorkflowCandidateSummary {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly sourceRef: string;
}

export interface WorkflowSlotResolution {
  readonly slotKey: string;
  readonly expectedSkillName: string;
  readonly sourceHint?: string;
  readonly status: WorkflowSlotResolutionStatus;
  readonly boundTargetAssetId: AssetId | null;
  readonly resolvedAssetId: AssetId | null;
  readonly candidates: WorkflowCandidateSummary[];
}

export interface WorkflowExpandedDependencyNode {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly compositeLayer: number;
  readonly depth: number;
}

export interface WorkflowChainNode {
  readonly assetId: AssetId;
  readonly skillName: string;
}

export interface WorkflowValidationIssue {
  readonly code: WorkflowValidationIssueCode;
  readonly message: string;
  readonly workflowAssetId: AssetId;
  readonly slotKey?: string;
  readonly violationChain?: WorkflowChainNode[];
  readonly candidates?: AssetId[];
}

export interface WorkflowDagValidationReport {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly compositeLayer: number;
  readonly valid: boolean;
  readonly slotResolutions: WorkflowSlotResolution[];
  readonly expandedDependencies: WorkflowExpandedDependencyNode[];
  readonly issues: WorkflowValidationIssue[];
}

export interface WorkflowDocumentView {
  readonly asset: AssetManifestEntry;
  readonly authoringMode: "visual" | "handwritten";
  readonly sourceDir: string;
  readonly visualSpec: WorkflowSpec | null;
  readonly handwrittenManifest: HandwrittenWorkflowManifest | null;
  readonly portableDependencies: PortableDependencySlot[];
  readonly bindings: WorkflowBinding[];
  readonly skillMdContent: string;
  readonly diskSkillMdSha256: string;
  readonly hasExternalSkillMdDrift: boolean;
}

function readJsonOrThrow(filePath: string, label: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch (error) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `${label} JSON 解析失败 ("${filePath}"): ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

/**
 * Read portable dependencies for a composite workflow across visual (`workflow.spec.json`),
 * handwritten (`skill-workflow.json`), and L1 manifest fallback (`entry.portableDependencies`).
 */
export function readCompositePortableDependencies(
  libraryRoot: string,
  entry: AssetManifestEntry,
): PortableDependencySlot[] {
  if (entry.kind !== "composite") {
    return [];
  }

  let sourceDir: string;
  try {
    sourceDir = resolveLibrarySourceAssetDir(libraryRoot, entry);
  } catch {
    return entry.portableDependencies ?? [];
  }

  const visualSpecPath = path.join(sourceDir, WORKFLOW_SPEC_FILENAME);
  const handwrittenPath = path.join(sourceDir, HANDWRITTEN_WORKFLOW_FILENAME);

  if (entry.authoringMode === "visual" && fs.existsSync(visualSpecPath)) {
    const spec = WorkflowSpecSchema.parse(readJsonOrThrow(visualSpecPath, WORKFLOW_SPEC_FILENAME));
    if (spec.portableDependencies.length > 0 || (entry.portableDependencies ?? []).length === 0) {
      return spec.portableDependencies;
    }
  }

  if (fs.existsSync(handwrittenPath)) {
    const manifest = HandwrittenWorkflowManifestSchema.parse(
      readJsonOrThrow(handwrittenPath, HANDWRITTEN_WORKFLOW_FILENAME),
    );
    if (
      manifest.portableDependencies.length > 0 ||
      (entry.portableDependencies ?? []).length === 0
    ) {
      return manifest.portableDependencies;
    }
  }

  if (fs.existsSync(visualSpecPath)) {
    const spec = WorkflowSpecSchema.parse(readJsonOrThrow(visualSpecPath, WORKFLOW_SPEC_FILENAME));
    if (spec.portableDependencies.length > 0 || (entry.portableDependencies ?? []).length === 0) {
      return spec.portableDependencies;
    }
  }

  return entry.portableDependencies ?? [];
}

/**
 * Load full authoring document for a composite workflow (`workflow.spec.json` or `skill-workflow.json` + `SKILL.md`).
 */
export function getWorkflowDocument(
  ctx: StudioEngineContext,
  input: { assetId: AssetId },
): WorkflowDocumentView {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }
  if (entry.kind !== "composite") {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `资产 "${entry.skillName}" (${entry.assetId}) 不是组合工作流 (composite)`,
    );
  }

  const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
  const skillMdPath = path.join(sourceDir, "SKILL.md");
  const skillMdContent = fs.existsSync(skillMdPath) ? fs.readFileSync(skillMdPath, "utf8") : "";
  const diskSkillMdSha256 = computeSha256Hex(skillMdContent);

  const visualSpecPath = path.join(sourceDir, WORKFLOW_SPEC_FILENAME);
  const handwrittenPath = path.join(sourceDir, HANDWRITTEN_WORKFLOW_FILENAME);

  const authoringMode: "visual" | "handwritten" =
    entry.authoringMode === "visual" ? "visual" : "handwritten";

  let visualSpec: WorkflowSpec | null = null;
  let handwrittenManifest: HandwrittenWorkflowManifest | null = null;

  if (authoringMode === "visual" && fs.existsSync(visualSpecPath)) {
    visualSpec = WorkflowSpecSchema.parse(readJsonOrThrow(visualSpecPath, WORKFLOW_SPEC_FILENAME));
  } else if (fs.existsSync(handwrittenPath)) {
    handwrittenManifest = HandwrittenWorkflowManifestSchema.parse(
      readJsonOrThrow(handwrittenPath, HANDWRITTEN_WORKFLOW_FILENAME),
    );
  } else if (fs.existsSync(visualSpecPath)) {
    visualSpec = WorkflowSpecSchema.parse(readJsonOrThrow(visualSpecPath, WORKFLOW_SPEC_FILENAME));
  }

  const portableDependencies =
    visualSpec?.portableDependencies ??
    handwrittenManifest?.portableDependencies ??
    entry.portableDependencies ??
    [];

  const store = ctx.getExistingSqliteStoreOrNull();
  const bindings = (store?.listWorkflowBindingsByLibrary(library.libraryId) ?? []).filter(
    (b) => b.workflowAssetId === entry.assetId,
  );

  const hasExternalSkillMdDrift =
    authoringMode === "visual" &&
    visualSpec !== null &&
    diskSkillMdSha256 !== visualSpec.generatedSkillMdSha256;

  return {
    asset: entry,
    authoringMode,
    sourceDir,
    visualSpec,
    handwrittenManifest,
    portableDependencies,
    bindings,
    skillMdContent,
    diskSkillMdSha256,
    hasExternalSkillMdDrift,
  };
}

export interface ValidateWorkflowDagOptions {
  readonly assetId: AssetId;
  readonly draftSlotsByWorkflowId?: ReadonlyMap<AssetId, readonly PortableDependencySlot[]>;
  readonly draftBindingsByKey?: ReadonlyMap<string, AssetId>;
}

/**
 * Evaluate DAG acyclicity (DFS), two-layer composite nesting ceiling (`compositeLayer <= 2`, regular skills = `0`),
 * explicit binding requirements (`UNBOUND_AMBIGUOUS` when >= 2 same-name candidates exist), and same-name slot collisions
 * across expanded dependencies (`T060`, `AC-19`, `AC-20`, `FR-017`).
 */
export function validateWorkflowDag(
  ctx: StudioEngineContext,
  options: ValidateWorkflowDagOptions,
): WorkflowDagValidationReport {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const allAssets = assetsFile.assets;
  const assetById = new Map<AssetId, AssetManifestEntry>(allAssets.map((a) => [a.assetId, a]));

  const rootEntry = assetById.get(options.assetId);
  if (!rootEntry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${options.assetId}`);
  }
  const rootAssetId = rootEntry.assetId;

  // Non-composite assets always have compositeLayer = 0 and do not count toward composite nesting depth!
  if (rootEntry.kind !== "composite") {
    return {
      assetId: rootEntry.assetId,
      skillName: rootEntry.skillName,
      kind: rootEntry.kind,
      compositeLayer: 0,
      valid: true,
      slotResolutions: [],
      expandedDependencies: [],
      issues: [],
    };
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  const persistedBindings = store?.listWorkflowBindingsByLibrary(library.libraryId) ?? [];
  const bindingMap = new Map<string, AssetId>(
    persistedBindings.map((b) => [`${b.workflowAssetId}:${b.slotKey}`, b.boundTargetAssetId]),
  );
  if (options.draftBindingsByKey) {
    for (const [k, v] of options.draftBindingsByKey.entries()) {
      bindingMap.set(k, v);
    }
  }

  const getSlotsForComposite = (entry: AssetManifestEntry): readonly PortableDependencySlot[] => {
    const draft = options.draftSlotsByWorkflowId?.get(entry.assetId);
    if (draft !== undefined) {
      return draft;
    }
    return readCompositePortableDependencies(library.rootPath, entry);
  };

  const issues: WorkflowValidationIssue[] = [];
  const seenIssueKeys = new Set<string>();
  const pushIssue = (issue: WorkflowValidationIssue): void => {
    const dedupKey = `${issue.code}:${issue.workflowAssetId}:${issue.slotKey ?? ""}:${(issue.violationChain ?? []).map((n) => n.assetId).join("->")}`;
    if (!seenIssueKeys.has(dedupKey)) {
      seenIssueKeys.add(dedupKey);
      issues.push(issue);
    }
  };

  const resolveSlotsForNode = (
    wfEntry: AssetManifestEntry,
    recordIssues: boolean,
  ): WorkflowSlotResolution[] => {
    const slots = getSlotsForComposite(wfEntry);
    const resolutions: WorkflowSlotResolution[] = [];

    for (const slot of slots) {
      const candidates: WorkflowCandidateSummary[] = allAssets
        .filter((a) => a.skillName === slot.skillName)
        .map((a) => ({
          assetId: a.assetId,
          skillName: a.skillName,
          kind: a.kind,
          sourceRef: a.sourceRef,
        }));

      const boundId = bindingMap.get(`${wfEntry.assetId}:${slot.slotKey}`) ?? null;
      if (boundId !== null) {
        const target = assetById.get(boundId);
        if (!target) {
          if (recordIssues) {
            pushIssue({
              code: "BROKEN_BINDING",
              workflowAssetId: wfEntry.assetId,
              slotKey: slot.slotKey,
              message: `工作流 "${wfEntry.skillName}" 槽位 "${slot.slotKey}" 绑定的本地资产 (${boundId}) 不存在或已被移除`,
            });
          }
          resolutions.push({
            slotKey: slot.slotKey,
            expectedSkillName: slot.skillName,
            ...(slot.sourceHint ? { sourceHint: slot.sourceHint } : {}),
            status: "BROKEN_BINDING",
            boundTargetAssetId: boundId,
            resolvedAssetId: null,
            candidates,
          });
          continue;
        }

        if (target.skillName !== slot.skillName) {
          if (recordIssues) {
            pushIssue({
              code: "SLOT_NAME_MISMATCH",
              workflowAssetId: wfEntry.assetId,
              slotKey: slot.slotKey,
              message: `工作流 "${wfEntry.skillName}" 槽位 "${slot.slotKey}" 期望依赖名称 "${slot.skillName}"，但绑定资产 (${target.assetId}) 名称为 "${target.skillName}"`,
            });
          }
          resolutions.push({
            slotKey: slot.slotKey,
            expectedSkillName: slot.skillName,
            ...(slot.sourceHint ? { sourceHint: slot.sourceHint } : {}),
            status: "BROKEN_BINDING",
            boundTargetAssetId: boundId,
            resolvedAssetId: null,
            candidates,
          });
          continue;
        }

        resolutions.push({
          slotKey: slot.slotKey,
          expectedSkillName: slot.skillName,
          ...(slot.sourceHint ? { sourceHint: slot.sourceHint } : {}),
          status: "RESOLVED_BOUND",
          boundTargetAssetId: boundId,
          resolvedAssetId: target.assetId,
          candidates,
        });
        continue;
      }

      // Unbound slot: NEVER silently guess when >= 2 candidates exist!
      if (candidates.length === 0) {
        if (recordIssues) {
          pushIssue({
            code: "MISSING_DEPENDENCY",
            workflowAssetId: wfEntry.assetId,
            slotKey: slot.slotKey,
            message: `工作流 "${wfEntry.skillName}" 缺少依赖资产：槽位 "${slot.slotKey}" 所需的 "${slot.skillName}" 尚未加入当前资产库`,
          });
        }
        resolutions.push({
          slotKey: slot.slotKey,
          expectedSkillName: slot.skillName,
          ...(slot.sourceHint ? { sourceHint: slot.sourceHint } : {}),
          status: "MISSING_DEPENDENCY",
          boundTargetAssetId: null,
          resolvedAssetId: null,
          candidates: [],
        });
        continue;
      }

      if (candidates.length >= 2) {
        if (recordIssues) {
          pushIssue({
            code: "UNBOUND_AMBIGUOUS",
            workflowAssetId: wfEntry.assetId,
            slotKey: slot.slotKey,
            candidates: candidates.map((c) => c.assetId),
            message: `工作流 "${wfEntry.skillName}" 槽位 "${slot.slotKey}" 匹配到 ${candidates.length} 个同名候选资产 "${slot.skillName}" (${candidates.map((c) => c.assetId).join(", ")})，必须显式绑定具体 assetId，禁止静默自动绑定`,
          });
        }
        resolutions.push({
          slotKey: slot.slotKey,
          expectedSkillName: slot.skillName,
          ...(slot.sourceHint ? { sourceHint: slot.sourceHint } : {}),
          status: "UNBOUND_AMBIGUOUS",
          boundTargetAssetId: null,
          resolvedAssetId: null,
          candidates,
        });
        continue;
      }

      const single = candidates[0];
      if (!single) {
        continue;
      }
      resolutions.push({
        slotKey: slot.slotKey,
        expectedSkillName: slot.skillName,
        ...(slot.sourceHint ? { sourceHint: slot.sourceHint } : {}),
        status: "RESOLVED_SINGLE_CANDIDATE",
        boundTargetAssetId: null,
        resolvedAssetId: single.assetId,
        candidates,
      });
    }

    return resolutions;
  };

  interface DfsResult {
    readonly compositeLayer: number;
    readonly deepestCompositeChain: WorkflowChainNode[];
  }

  const memoDfs = new Map<AssetId, DfsResult>();
  const expandedOrdered: WorkflowExpandedDependencyNode[] = [];
  const expandedSeen = new Set<AssetId>();
  const minDepthByAssetId = new Map<AssetId, number>();

  function recordExpandedNode(
    target: AssetManifestEntry,
    compositeLayer: number,
    depth: number,
  ): void {
    const prevDepth = minDepthByAssetId.get(target.assetId);
    if (prevDepth === undefined || depth < prevDepth) {
      minDepthByAssetId.set(target.assetId, depth);
    }
    if (!expandedSeen.has(target.assetId) && target.assetId !== rootAssetId) {
      expandedSeen.add(target.assetId);
      expandedOrdered.push({
        assetId: target.assetId,
        skillName: target.skillName,
        kind: target.kind,
        compositeLayer,
        depth,
      });
    }
  }

  let rootSlotResolutions: WorkflowSlotResolution[] = [];

  function dfsComposite(
    curr: AssetManifestEntry,
    depth: number,
    activeStack: readonly AssetManifestEntry[],
  ): DfsResult {
    const isRoot = curr.assetId === rootAssetId;
    const resolutions = resolveSlotsForNode(curr, true);
    if (isRoot) {
      rootSlotResolutions = resolutions;
    }

    const cached = memoDfs.get(curr.assetId);
    if (cached && !isRoot) {
      return cached;
    }

    let maxChildCompositeLayer = 0;
    let deepestChildChain: WorkflowChainNode[] = [];

    for (const res of resolutions) {
      if (!res.resolvedAssetId) {
        continue;
      }
      const target = assetById.get(res.resolvedAssetId);
      if (!target) {
        continue;
      }

      const cycleIdx = activeStack.findIndex((n) => n.assetId === target.assetId);
      if (cycleIdx >= 0) {
        const cycleChain = [...activeStack.slice(cycleIdx), target].map((n) => ({
          assetId: n.assetId,
          skillName: n.skillName,
        }));
        pushIssue({
          code: "DAG_CYCLE",
          workflowAssetId: curr.assetId,
          slotKey: res.slotKey,
          violationChain: cycleChain,
          message: `检测到组合工作流循环依赖（违反 DAG 有向无环图约束）: ${cycleChain.map((n) => `${n.skillName}(${n.assetId})`).join(" -> ")}`,
        });
        continue;
      }

      if (target.kind !== "composite") {
        // Non-composite skill has compositeLayer = 0
        recordExpandedNode(target, 0, depth + 1);
        continue;
      }

      const childRes = dfsComposite(target, depth + 1, [...activeStack, target]);
      recordExpandedNode(target, childRes.compositeLayer, depth + 1);

      if (childRes.compositeLayer > maxChildCompositeLayer) {
        maxChildCompositeLayer = childRes.compositeLayer;
        deepestChildChain = childRes.deepestCompositeChain;
      }
    }

    const compositeLayer = 1 + maxChildCompositeLayer;
    const deepestCompositeChain: WorkflowChainNode[] = [
      { assetId: curr.assetId, skillName: curr.skillName },
      ...deepestChildChain,
    ];

    const result: DfsResult = {
      compositeLayer,
      deepestCompositeChain,
    };
    memoDfs.set(curr.assetId, result);
    return result;
  }

  const rootDfs = dfsComposite(rootEntry, 0, [rootEntry]);

  if (rootDfs.compositeLayer > MAX_COMPOSITE_WORKFLOW_LAYERS) {
    const chainText = rootDfs.deepestCompositeChain
      .map((n) => `${n.skillName}(${n.assetId})`)
      .join(" -> ");
    pushIssue({
      code: "COMPOSITE_LAYER_EXCEEDED",
      workflowAssetId: rootEntry.assetId,
      violationChain: rootDfs.deepestCompositeChain,
      message: `组合工作流嵌套深度达到 ${rootDfs.compositeLayer} 层，超过最大允许的 ${MAX_COMPOSITE_WORKFLOW_LAYERS} 层上限（普通非组合 Skill 计 0 层）: ${chainText}`,
    });
  }

  // Same-name dual-assetId collision check across root workflow + all expanded dependencies
  const assetIdsBySkillName = new Map<string, AssetId[]>();
  const registerOccupiedSkillName = (skillName: string, assetId: AssetId): void => {
    const existing = assetIdsBySkillName.get(skillName) ?? [];
    if (!existing.includes(assetId)) {
      existing.push(assetId);
      assetIdsBySkillName.set(skillName, existing);
    }
  };

  registerOccupiedSkillName(rootEntry.skillName, rootEntry.assetId);
  for (const dep of expandedOrdered) {
    registerOccupiedSkillName(dep.skillName, dep.assetId);
  }

  for (const [skillName, assetIds] of assetIdsBySkillName.entries()) {
    if (assetIds.length >= 2) {
      pushIssue({
        code: "SAME_NAME_ASSET_CONFLICT",
        workflowAssetId: rootEntry.assetId,
        candidates: assetIds,
        message: `组合工作流 "${rootEntry.skillName}" 展开依赖在同一目标目录出现同名争夺：多个不同 assetId (${assetIds.join(", ")}) 同时占用安装名 "${skillName}"`,
      });
    }
  }

  const finalExpanded = expandedOrdered.map((node) => ({
    ...node,
    depth: minDepthByAssetId.get(node.assetId) ?? node.depth,
  }));

  return {
    assetId: rootEntry.assetId,
    skillName: rootEntry.skillName,
    kind: rootEntry.kind,
    compositeLayer: rootDfs.compositeLayer,
    valid: issues.length === 0 && rootDfs.compositeLayer <= MAX_COMPOSITE_WORKFLOW_LAYERS,
    slotResolutions: rootSlotResolutions,
    expandedDependencies: finalExpanded,
    issues,
  };
}

/**
 * Throw `CONFLICT_BLOCKED` (exitCode 2) if any structural DAG/layer/collision violation exists
 * either on the edited workflow itself OR on any existing upstream parent workflow referencing it!
 */
export function assertNoStructuralWorkflowViolations(
  ctx: StudioEngineContext,
  input: {
    editedWorkflowAssetId: AssetId;
    draftSlotsByWorkflowId?: ReadonlyMap<AssetId, readonly PortableDependencySlot[]>;
    draftBindingsByKey?: ReadonlyMap<string, AssetId>;
  },
): WorkflowDagValidationReport {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const STRUCTURAL_BLOCK_CODES = new Set<WorkflowValidationIssueCode>([
    "DAG_CYCLE",
    "COMPOSITE_LAYER_EXCEEDED",
    "SAME_NAME_ASSET_CONFLICT",
    "BROKEN_BINDING",
    "SLOT_NAME_MISMATCH",
  ]);

  const selfReport = validateWorkflowDag(ctx, {
    assetId: input.editedWorkflowAssetId,
    ...(input.draftSlotsByWorkflowId
      ? { draftSlotsByWorkflowId: input.draftSlotsByWorkflowId }
      : {}),
    ...(input.draftBindingsByKey ? { draftBindingsByKey: input.draftBindingsByKey } : {}),
  });

  const selfStructuralIssue = selfReport.issues.find((i) => STRUCTURAL_BLOCK_CODES.has(i.code));
  if (selfStructuralIssue) {
    throw new StudioError("CONFLICT_BLOCKED", selfStructuralIssue.message, {
      details: { dagReport: selfReport },
    });
  }

  // Also check all other composite workflows in the library so modifying a lower-layer workflow
  // cannot silently turn an existing upper-layer workflow into a 3-layer chain or cycle!
  const assetsFile = readLibraryAssetsFile(library.rootPath);
  for (const other of assetsFile.assets) {
    if (other.kind !== "composite" || other.assetId === input.editedWorkflowAssetId) {
      continue;
    }
    const otherReport = validateWorkflowDag(ctx, {
      assetId: other.assetId,
      ...(input.draftSlotsByWorkflowId
        ? { draftSlotsByWorkflowId: input.draftSlotsByWorkflowId }
        : {}),
      ...(input.draftBindingsByKey ? { draftBindingsByKey: input.draftBindingsByKey } : {}),
    });
    const otherStructuralIssue = otherReport.issues.find((i) => STRUCTURAL_BLOCK_CODES.has(i.code));
    if (otherStructuralIssue) {
      throw new StudioError("CONFLICT_BLOCKED", otherStructuralIssue.message, {
        details: { dagReport: otherReport },
      });
    }
  }

  return selfReport;
}

/**
 * Explicitly bind a portable dependency slot `(libraryId, workflowAssetId, slotKey)` to a concrete local `targetAssetId`
 * stored in L3 `workflow_bindings` (never mutating L1 portable files; `AC-19`, `T060`).
 */
export function bindWorkflowDependency(
  ctx: StudioEngineContext,
  input: {
    workflowAssetId: AssetId;
    slotKey: string;
    targetAssetId: AssetId;
    nowIso?: string;
  },
): {
  bound: boolean;
  binding: WorkflowBinding;
  dagReport: WorkflowDagValidationReport;
} {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const slotKey = WorkflowSlotKeySchema.parse(input.slotKey.trim());
  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const workflowAsset = assetsFile.assets.find((a) => a.assetId === input.workflowAssetId);
  if (!workflowAsset) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到组合工作流: ${input.workflowAssetId}`);
  }
  if (workflowAsset.kind !== "composite") {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `资产 "${workflowAsset.skillName}" (${workflowAsset.assetId}) 不是组合工作流 (composite)`,
    );
  }

  const targetAsset = assetsFile.assets.find((a) => a.assetId === input.targetAssetId);
  if (!targetAsset) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到目标依赖资产: ${input.targetAssetId}`);
  }

  const slots = readCompositePortableDependencies(library.rootPath, workflowAsset);
  const matchingSlot = slots.find((s) => s.slotKey === slotKey);
  if (!matchingSlot) {
    throw new StudioError(
      "NOT_FOUND",
      `工作流 "${workflowAsset.skillName}" 中未声明依赖槽位: "${slotKey}"`,
    );
  }

  if (targetAsset.skillName !== matchingSlot.skillName) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `依赖槽位 "${slotKey}" 要求 Skill 名称为 "${matchingSlot.skillName}"，拒绝绑定名称不匹配的资产 "${targetAsset.skillName}" (${targetAsset.assetId})`,
    );
  }

  const draftBindingsByKey = new Map<string, AssetId>([
    [`${workflowAsset.assetId}:${slotKey}`, targetAsset.assetId],
  ]);

  // Verify proposed binding introduces zero cycles, <= 2 composite layers, and zero same-name collisions
  const previewDagReport = assertNoStructuralWorkflowViolations(ctx, {
    editedWorkflowAssetId: workflowAsset.assetId,
    draftBindingsByKey,
  });

  const nowIso = input.nowIso ?? new Date().toISOString();
  const binding = WorkflowBindingSchema.parse({
    libraryId: library.libraryId,
    workflowAssetId: workflowAsset.assetId,
    slotKey,
    boundTargetAssetId: targetAsset.assetId,
    boundAt: nowIso,
  });

  if (ctx.dryRun) {
    return {
      bound: false,
      binding,
      dagReport: previewDagReport,
    };
  }

  const savedBinding = ctx.withWriteLockSync(() => {
    const persisted = ctx.sqliteStore.upsertWorkflowBinding(binding);
    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "workflow:bindDependency",
      targetId: workflowAsset.assetId,
      status: "ok",
      summary: `工作流 "${workflowAsset.skillName}" 槽位 "${slotKey}" 显式绑定本地资产 ${targetAsset.skillName} (${targetAsset.assetId})`,
      nowIso,
    });
    return persisted;
  });

  const finalDagReport = validateWorkflowDag(ctx, { assetId: workflowAsset.assetId });
  return {
    bound: true,
    binding: savedBinding,
    dagReport: finalDagReport,
  };
}
