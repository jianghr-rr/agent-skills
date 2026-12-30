import {
  type AssetId,
  type AssetKind,
  type AssetManifestEntry,
  type RegisteredLibrary,
  StudioError,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { readLibraryAssetsFile } from "../storage/library-manifest-store.js";
import { readCompositePortableDependencies } from "./dag-and-binding-service.js";

export interface WorkflowReferrerItem {
  readonly workflowAssetId: AssetId;
  readonly workflowSkillName: string;
  readonly slotKey: string;
  readonly relationDepth: "direct" | "indirect";
  readonly viaWorkflowAssetId: AssetId | null;
  readonly viaWorkflowSkillName: string | null;
}

export interface WorkflowImpactReport {
  readonly targetAssetId: AssetId;
  readonly targetSkillName: string;
  readonly targetKind: AssetKind;
  readonly directReferrers: WorkflowReferrerItem[];
  readonly indirectReferrers: WorkflowReferrerItem[];
  readonly allReferrers: WorkflowReferrerItem[];
}

/**
 * Compute direct reverse workflow references to `targetAssetId` across explicit L3 `workflow_bindings`
 * AND unambiguous single-candidate portable slots in `workflow.spec.json` / `skill-workflow.json` / `library-assets.json`.
 */
export function computeDirectWorkflowReferrers(
  ctx: StudioEngineContext,
  library: RegisteredLibrary,
  allAssets: readonly AssetManifestEntry[],
  targetAssetId: AssetId,
): Array<{ workflowAssetId: AssetId; workflowSkillName: string; slotKey: string }> {
  const targetAsset = allAssets.find((a) => a.assetId === targetAssetId);
  if (!targetAsset) {
    return [];
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  const explicitBindings =
    store?.listReverseWorkflowBindingsForTarget(library.libraryId, targetAssetId) ?? [];
  const allBindings = store?.listWorkflowBindingsByLibrary(library.libraryId) ?? [];
  const boundSlots = new Set(allBindings.map((b) => `${b.workflowAssetId}:${b.slotKey}`));

  const byKey = new Map<
    string,
    { workflowAssetId: AssetId; workflowSkillName: string; slotKey: string }
  >();

  for (const binding of explicitBindings) {
    const wf = allAssets.find((a) => a.assetId === binding.workflowAssetId);
    if (wf && wf.kind === "composite" && wf.assetId !== targetAssetId) {
      const slots = readCompositePortableDependencies(library.rootPath, wf);
      if (slots.some((s) => s.slotKey === binding.slotKey)) {
        byKey.set(`${wf.assetId}:${binding.slotKey}`, {
          workflowAssetId: wf.assetId,
          workflowSkillName: wf.skillName,
          slotKey: binding.slotKey,
        });
      }
    }
  }

  const sameNameCandidates = allAssets.filter((a) => a.skillName === targetAsset.skillName);
  if (sameNameCandidates.length === 1) {
    for (const entry of allAssets) {
      if (entry.kind !== "composite" || entry.assetId === targetAssetId) {
        continue;
      }
      const slots = readCompositePortableDependencies(library.rootPath, entry);
      for (const slot of slots) {
        const slotKeyId = `${entry.assetId}:${slot.slotKey}`;
        if (!boundSlots.has(slotKeyId) && slot.skillName === targetAsset.skillName) {
          byKey.set(slotKeyId, {
            workflowAssetId: entry.assetId,
            workflowSkillName: entry.skillName,
            slotKey: slot.slotKey,
          });
        }
      }
    }
  }

  return [...byKey.values()];
}

/**
 * Compute full direct and indirect (transitive) reverse workflow referrers for `targetAssetId` (`AC-21`, `FR-018`).
 */
export function computeTransitiveWorkflowReferrers(
  ctx: StudioEngineContext,
  library: RegisteredLibrary,
  allAssets: readonly AssetManifestEntry[],
  targetAssetId: AssetId,
): WorkflowReferrerItem[] {
  const results: WorkflowReferrerItem[] = [];
  const directByWorkflowId = new Map<AssetId, WorkflowReferrerItem>();

  const directRefs = computeDirectWorkflowReferrers(ctx, library, allAssets, targetAssetId);
  for (const direct of directRefs) {
    const item: WorkflowReferrerItem = {
      workflowAssetId: direct.workflowAssetId,
      workflowSkillName: direct.workflowSkillName,
      slotKey: direct.slotKey,
      relationDepth: "direct",
      viaWorkflowAssetId: null,
      viaWorkflowSkillName: null,
    };
    results.push(item);
    if (!directByWorkflowId.has(direct.workflowAssetId)) {
      directByWorkflowId.set(direct.workflowAssetId, item);
    }
  }

  // BFS upward for indirect (second-layer+) composite workflows referencing the direct workflows
  const visitedWorkflows = new Set<AssetId>([
    targetAssetId,
    ...directRefs.map((d) => d.workflowAssetId),
  ]);
  const queue: Array<{ assetId: AssetId; skillName: string }> = directRefs.map((d) => ({
    assetId: d.workflowAssetId,
    skillName: d.workflowSkillName,
  }));

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    const upperRefs = computeDirectWorkflowReferrers(ctx, library, allAssets, current.assetId);
    for (const upper of upperRefs) {
      if (directByWorkflowId.has(upper.workflowAssetId)) {
        continue;
      }
      if (!visitedWorkflows.has(upper.workflowAssetId)) {
        visitedWorkflows.add(upper.workflowAssetId);
        results.push({
          workflowAssetId: upper.workflowAssetId,
          workflowSkillName: upper.workflowSkillName,
          slotKey: upper.slotKey,
          relationDepth: "indirect",
          viaWorkflowAssetId: current.assetId,
          viaWorkflowSkillName: current.skillName,
        });
        queue.push({
          assetId: upper.workflowAssetId,
          skillName: upper.workflowSkillName,
        });
      }
    }
  }

  return results;
}

/**
 * Query direct and indirect workflow impact tree for any underlying skill or first-layer workflow (`T061`, `T062`).
 */
export function getWorkflowImpact(
  ctx: StudioEngineContext,
  input: { assetId: AssetId },
): WorkflowImpactReport {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const target = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!target) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const allReferrers = computeTransitiveWorkflowReferrers(
    ctx,
    library,
    assetsFile.assets,
    target.assetId,
  );
  const directReferrers = allReferrers.filter((r) => r.relationDepth === "direct");
  const indirectReferrers = allReferrers.filter((r) => r.relationDepth === "indirect");

  return {
    targetAssetId: target.assetId,
    targetSkillName: target.skillName,
    targetKind: target.kind,
    directReferrers,
    indirectReferrers,
    allReferrers,
  };
}
