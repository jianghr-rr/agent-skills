import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  createPresetId,
  createSnapshotId,
  type LibraryId,
  type PresetId,
  type PresetMemberItem,
  SKILL_STUDIO_SCHEMA_VERSION,
  type SkillPreset,
  SkillPresetSchema,
  StudioError,
  type StudioHostId,
  type StudioHostScope,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { normalizeRealPath, switchSymlinkAtomicSync } from "../lib/fs-atomic.js";
import { computePlanDigest } from "../lib/tree-hash.js";
import {
  readLibraryAssetsFile,
  readPresetsFile,
  resolveLibrarySourceAssetDir,
  writeLibraryAssetsFile,
  writePresetsFile,
} from "../storage/library-manifest-store.js";
import { type EnablementPlanItem, planEnablement } from "./enablement-service.js";

export interface SavePresetInput {
  readonly presetId?: PresetId;
  readonly name: string;
  readonly description?: string;
  readonly assetIds: readonly AssetId[];
  readonly nowIso?: string;
}

export interface SavePresetResult {
  readonly saved: boolean;
  readonly created: boolean;
  readonly preset: SkillPreset;
}

export interface DeletePresetResult {
  readonly deleted: boolean;
  readonly presetId: PresetId;
}

export interface PresetEnablementRequestInput {
  readonly action: "enable" | "disable";
  readonly presetId: PresetId;
  readonly targets: readonly StudioHostId[];
  readonly scope?: StudioHostScope;
  readonly projectDir?: string;
  readonly mode?: "stable" | "dev";
  readonly allowSwitchConflict?: boolean;
}

export interface PresetEnablementPlan {
  readonly action: "enable" | "disable";
  readonly libraryId: LibraryId;
  readonly presetId: PresetId;
  readonly presetName: string;
  readonly mode: "stable" | "dev";
  readonly allowSwitchConflict: boolean;
  readonly missingItems: PresetMemberItem[];
  readonly resolvedAssetIds: AssetId[];
  readonly willPublishInitialSnapshotAssetIds: AssetId[];
  readonly canExecute: boolean;
  readonly items: EnablementPlanItem[];
  readonly warnings: string[];
  readonly planDigest: string;
}

export interface ExecutePresetEnablementResult {
  readonly executed: boolean;
  readonly plan: PresetEnablementPlan;
  readonly changedInstallPaths: string[];
}

export function listPresets(ctx: StudioEngineContext): SkillPreset[] {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }
  const file = readPresetsFile(library.rootPath);
  return [...file.presets].sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
}

export function savePreset(ctx: StudioEngineContext, input: SavePresetInput): SavePresetResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }

  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new StudioError("INVALID_ARGUMENT", "请输入常用组合的名称");
  }
  if (!input.assetIds || input.assetIds.length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "常用组合至少需要勾选 1 个技能");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const assetById = new Map(assetsFile.assets.map((a) => [a.assetId, a]));

  const memberItems: PresetMemberItem[] = input.assetIds.map((id) => {
    const found = assetById.get(id);
    if (!found) {
      throw new StudioError("NOT_FOUND", `当前技能库中未找到所选技能 (${id})`);
    }
    return {
      assetId: found.assetId,
      skillName: found.skillName,
    };
  });

  const existingFile = readPresetsFile(library.rootPath);
  const existingPreset = input.presetId
    ? (existingFile.presets.find((p) => p.presetId === input.presetId) ?? null)
    : null;
  if (input.presetId && !existingPreset) {
    throw new StudioError("NOT_FOUND", `未找到要修改的常用组合 (${input.presetId})`);
  }

  const normalizedNameKey = trimmedName.toLowerCase();
  const duplicateByName = existingFile.presets.find(
    (p) =>
      p.presetId !== existingPreset?.presetId && p.name.trim().toLowerCase() === normalizedNameKey,
  );
  if (duplicateByName) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `当前技能库中已存在名为 "${trimmedName}" 的常用组合，请换一个名称`,
    );
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const presetId = existingPreset?.presetId ?? createPresetId();
  const trimmedDesc = input.description?.trim();

  const nextPreset = SkillPresetSchema.parse({
    presetId,
    name: trimmedName,
    ...(trimmedDesc ? { description: trimmedDesc } : {}),
    items: memberItems,
    createdAt: existingPreset?.createdAt ?? nowIso,
    updatedAt: nowIso,
  });

  if (ctx.dryRun) {
    return {
      saved: false,
      created: existingPreset === null,
      preset: nextPreset,
    };
  }

  return ctx.withWriteLockSync(() => {
    const latestFile = readPresetsFile(library.rootPath);
    const others = latestFile.presets.filter((p) => p.presetId !== presetId);
    writePresetsFile(library.rootPath, {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      presets: [...others, nextPreset],
    });
    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: existingPreset ? "preset:update" : "preset:create",
      targetId: presetId,
      status: "ok",
      summary: `${existingPreset ? "更新" : "新建"}常用组合 "${nextPreset.name}"（共 ${nextPreset.items.length} 项技能）`,
      nowIso,
    });
    return {
      saved: true,
      created: existingPreset === null,
      preset: nextPreset,
    };
  });
}

export function deletePreset(
  ctx: StudioEngineContext,
  input: { presetId: PresetId; nowIso?: string },
): DeletePresetResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }

  const existingFile = readPresetsFile(library.rootPath);
  const target = existingFile.presets.find((p) => p.presetId === input.presetId);
  if (!target) {
    throw new StudioError("NOT_FOUND", `未找到要删除的常用组合 (${input.presetId})`);
  }

  if (ctx.dryRun) {
    return { deleted: false, presetId: target.presetId };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  return ctx.withWriteLockSync(() => {
    const latest = readPresetsFile(library.rootPath);
    writePresetsFile(library.rootPath, {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      presets: latest.presets.filter((p) => p.presetId !== input.presetId),
    });
    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "preset:delete",
      targetId: target.presetId,
      status: "ok",
      summary: `删除常用组合 "${target.name}"（已开启的技能保持不变）`,
      nowIso,
    });
    return { deleted: true, presetId: target.presetId };
  });
}

/**
 * Plan additive preset enablement (never disables skills outside the preset) or batch preset disablement (`FR-009`, `AC-4`).
 */
export function planPresetEnablement(
  ctx: StudioEngineContext,
  input: PresetEnablementRequestInput,
): PresetEnablementPlan {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }
  if (!input.targets || input.targets.length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "请至少选择一个目标 AI 工具");
  }

  const presetsFile = readPresetsFile(library.rootPath);
  const preset = presetsFile.presets.find((p) => p.presetId === input.presetId);
  if (!preset) {
    throw new StudioError("NOT_FOUND", `未找到常用组合 (${input.presetId})`);
  }

  const scope: StudioHostScope = input.scope ?? "global";
  const mode: "stable" | "dev" = input.mode ?? "stable";
  const allowSwitchConflict = input.allowSwitchConflict ?? false;

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const assetById = new Map(assetsFile.assets.map((a) => [a.assetId, a]));

  const missingItems: PresetMemberItem[] = [];
  const presentEntries: AssetManifestEntry[] = [];

  for (const member of preset.items) {
    const found = assetById.get(member.assetId);
    if (!found) {
      missingItems.push(member);
    } else {
      presentEntries.push(found);
    }
  }

  // On disable, order composite workflows BEFORE leaf skills so shared dependencies can be cleanly evaluated
  const orderedEntries =
    input.action === "disable"
      ? [...presentEntries].sort((a, b) => {
          const aScore = a.kind === "composite" ? 0 : 1;
          const bScore = b.kind === "composite" ? 0 : 1;
          return aScore - bScore;
        })
      : presentEntries;

  const resolvedAssetIds = orderedEntries.map((a) => a.assetId);
  const presetAssetIdSet = new Set<AssetId>(resolvedAssetIds);
  const warnings: string[] = [];

  if (missingItems.length > 0) {
    const missingNames = missingItems.map((m) => m.skillName).join("、");
    warnings.push(
      `其中 ${missingItems.length} 项技能当前不在技能库中（${missingNames}），本次仅处理其余 ${resolvedAssetIds.length} 项有效技能`,
    );
  }

  const mergedByInstallPath = new Map<string, EnablementPlanItem>();
  const willPublishSet = new Set<AssetId>();

  for (const entry of orderedEntries) {
    const singlePlan = planEnablement(ctx, {
      action: input.action,
      assetId: entry.assetId,
      targets: input.targets,
      scope,
      ...(input.projectDir ? { projectDir: input.projectDir } : {}),
      mode: entry.kind === "external" ? "stable" : mode,
      allowSwitchConflict,
    });

    if (singlePlan.willPublishInitialSnapshot) {
      willPublishSet.add(entry.assetId);
    }
    for (const w of singlePlan.warnings) {
      if (!warnings.includes(w)) {
        warnings.push(w);
      }
    }
    if (input.action === "enable" && entry.securityRiskAcknowledgedAt !== undefined) {
      const riskWarn = `组合中的 "${entry.skillName}" 带有安全风险提醒，请确认信任其内容后再开启`;
      if (!warnings.includes(riskWarn)) {
        warnings.push(riskWarn);
      }
    }

    for (const rawItem of singlePlan.items) {
      let item: EnablementPlanItem = {
        ...rawItem,
        targetAssetId: rawItem.targetAssetId ?? entry.assetId,
        targetSkillName: rawItem.targetSkillName ?? entry.skillName,
      };

      // AC-4: During batch preset disable, if a skill is still referenced by workflows:
      // - If ALL referencing workflows on this target are ALSO being disabled in this preset, allow remove-symlink!
      // - If any referencing workflow is outside this preset, skip closing this skill (noop) with a friendly warning instead of blocking the whole preset!
      if (
        input.action === "disable" &&
        item.blocked &&
        item.conflictReason === "workflow-referenced"
      ) {
        const externalBlockers = item.blockingWorkflows.filter(
          (bw) => !presetAssetIdSet.has(bw.workflowAssetId),
        );
        if (externalBlockers.length === 0) {
          item = {
            ...item,
            operation: "remove-symlink",
            blocked: false,
            blockingWorkflows: [],
            conflictReason: null,
            conflictMessage: null,
          };
        } else {
          const extNames = externalBlockers.map((w) => w.workflowSkillName).join("、");
          const keepWarn = `技能 "${entry.skillName}" 仍被其他开启中的工作流 [${extNames}] 使用，本次保留开启状态`;
          if (!warnings.includes(keepWarn)) {
            warnings.push(keepWarn);
          }
          item = {
            ...item,
            operation: "noop-already-enabled",
            blocked: false,
            conflictReason: null,
            conflictMessage: keepWarn,
          };
        }
      }

      // On batch preset disable, non-managed occupying items at same name are simply left untouched (noop) rather than hard-failing other managed skills
      if (
        input.action === "disable" &&
        item.blocked &&
        (item.conflictReason === "unmanaged-external" ||
          item.conflictReason === "managed-other-library")
      ) {
        const skipWarn = `位置 "${item.installPath}" 当前开启的不是本组合中的版本，已保持原状跳过`;
        if (!warnings.includes(skipWarn)) {
          warnings.push(skipWarn);
        }
        item = {
          ...item,
          operation: "noop-not-enabled",
          blocked: false,
          conflictReason: null,
          conflictMessage: skipWarn,
        };
      }

      const prev = mergedByInstallPath.get(item.installPath);
      if (!prev) {
        mergedByInstallPath.set(item.installPath, item);
      } else if (
        prev.targetAssetId &&
        item.targetAssetId &&
        prev.targetAssetId !== item.targetAssetId
      ) {
        mergedByInstallPath.set(item.installPath, {
          ...item,
          operation: "conflict-blocked",
          blocked: true,
          canSwitchWithConfirmation: false,
          conflictReason: "same-name-managed-occupied",
          conflictMessage: `组合内部的子依赖在 "${item.installPath}" 出现了同名不同版本冲突`,
        });
      }
    }
  }

  const items = [...mergedByInstallPath.values()];
  const canExecute = resolvedAssetIds.length > 0 && items.every((i) => !i.blocked);

  if (resolvedAssetIds.length === 0) {
    warnings.push("该常用组合中的技能均不在当前技能库中，暂无可执行的项目");
  }

  const planDigest = computePlanDigest({
    action: input.action,
    libraryId: library.libraryId,
    presetId: preset.presetId,
    mode,
    allowSwitchConflict,
    missingAssetIds: missingItems.map((m) => m.assetId),
    resolvedAssetIds,
    items: items.map((item) => ({
      installPath: item.installPath,
      targetAssetId: item.targetAssetId,
      operation: item.operation,
      blocked: item.blocked,
      occupyingAssetId: item.occupyingAssetId,
    })),
  });

  return {
    action: input.action,
    libraryId: library.libraryId,
    presetId: preset.presetId,
    presetName: preset.name,
    mode,
    allowSwitchConflict,
    missingItems,
    resolvedAssetIds,
    willPublishInitialSnapshotAssetIds: [...willPublishSet],
    canExecute,
    items,
    warnings,
    planDigest,
  };
}

/**
 * Execute additive preset enablement or batch preset disablement after verifying `planDigest`.
 */
export function executePresetEnablement(
  ctx: StudioEngineContext,
  input: PresetEnablementRequestInput & { readonly planDigest?: string; readonly nowIso?: string },
): ExecutePresetEnablementResult {
  const currentPlan = planPresetEnablement(ctx, input);

  if (currentPlan.resolvedAssetIds.length === 0) {
    throw new StudioError("VALIDATION_FAILED", "该常用组合中没有当前技能库可用的技能，无法执行", {
      details: { plan: currentPlan },
    });
  }

  const firstBlocked = currentPlan.items.find((i) => i.blocked);
  if (firstBlocked) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      firstBlocked.conflictMessage ?? `套用常用组合时遇到同名冲突: "${firstBlocked.installPath}"`,
      { details: { plan: currentPlan } },
    );
  }

  if (input.planDigest !== undefined && input.planDigest !== currentPlan.planDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "常用组合预览计划已过期（现场状态已变化），请重新预览并确认",
      {
        details: {
          expectedPlanDigest: currentPlan.planDigest,
          receivedPlanDigest: input.planDigest,
        },
      },
    );
  }

  if (ctx.dryRun) {
    return {
      executed: false,
      plan: currentPlan,
      changedInstallPaths: [],
    };
  }

  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  return ctx.withWriteLockSync(() => {
    let assetsFile = readLibraryAssetsFile(library.rootPath);
    const destinationByAssetId = new Map<
      AssetId,
      { targetPath: string; effectiveMode: "stable" | "dev"; skillName: string }
    >();

    if (currentPlan.action === "enable") {
      const distinctAssetIds = [
        ...new Set(
          currentPlan.items
            .map((i) => i.targetAssetId)
            .filter((id): id is AssetId => id !== undefined),
        ),
      ];

      for (const targetAssetId of distinctAssetIds) {
        const targetEntry = assetsFile.assets.find((a) => a.assetId === targetAssetId);
        if (!targetEntry) {
          throw new StudioError("NOT_FOUND", `当前技能库中未找到技能: ${targetAssetId}`);
        }
        const effectiveMode: "stable" | "dev" =
          targetEntry.kind === "external" ? "stable" : currentPlan.mode;

        if (targetEntry.kind === "external") {
          const extLink = ctx.managedStore.getExternalCurrentSkillLink(
            targetEntry.assetId,
            targetEntry.skillName,
          );
          destinationByAssetId.set(targetAssetId, {
            targetPath: extLink,
            effectiveMode: "stable",
            skillName: targetEntry.skillName,
          });
        } else if (effectiveMode === "dev") {
          const srcDir = resolveLibrarySourceAssetDir(library.rootPath, targetEntry);
          destinationByAssetId.set(targetAssetId, {
            targetPath: srcDir,
            effectiveMode: "dev",
            skillName: targetEntry.skillName,
          });
        } else {
          const snapCurrent = ctx.managedStore.getSnapshotCurrentSkillLink(
            targetEntry.assetId,
            targetEntry.skillName,
          );
          if (targetEntry.activeStableSnapshotId && fs.existsSync(snapCurrent)) {
            destinationByAssetId.set(targetAssetId, {
              targetPath: snapCurrent,
              effectiveMode: "stable",
              skillName: targetEntry.skillName,
            });
          } else {
            const srcDir = resolveLibrarySourceAssetDir(library.rootPath, targetEntry);
            const snapId = createSnapshotId();
            const published = ctx.managedStore.publishStableSnapshotFromDir({
              assetId: targetEntry.assetId,
              snapshotId: snapId,
              skillName: targetEntry.skillName,
              sourceSkillDir: srcDir,
              versionLabel: "v0.1.0",
              note: `套用常用组合 "${currentPlan.presetName}" 时自动保存初始正式版`,
              publishedAt: nowIso,
            });
            assetsFile = {
              ...assetsFile,
              assets: assetsFile.assets.map((a) =>
                a.assetId === targetEntry.assetId
                  ? { ...a, activeStableSnapshotId: snapId, updatedAt: nowIso }
                  : a,
              ),
            };
            writeLibraryAssetsFile(library.rootPath, assetsFile);
            destinationByAssetId.set(targetAssetId, {
              targetPath: published.currentLinkPath,
              effectiveMode: "stable",
              skillName: targetEntry.skillName,
            });
          }
        }
      }
    }

    const changedInstallPaths: string[] = [];

    for (const item of currentPlan.items) {
      const itemAssetId = item.targetAssetId;
      const itemSkillName = item.targetSkillName ?? path.basename(item.installPath);

      if (item.operation === "create-symlink" || item.operation === "switch-managed-symlink") {
        if (!itemAssetId) continue;
        const dest = destinationByAssetId.get(itemAssetId);
        if (!dest) {
          throw new StudioError("INTERNAL_ERROR", `缺少技能开启目标路径: ${itemAssetId}`);
        }
        switchSymlinkAtomicSync(item.installPath, dest.targetPath);
        const normalizedParent = normalizeRealPath(path.dirname(item.installPath));
        ctx.sqliteStore.upsertManagedLinkHint({
          installPath: path.join(normalizedParent, dest.skillName),
          libraryId: library.libraryId,
          assetId: itemAssetId,
          hostId: item.primaryHostId,
          scope: item.scope,
          projectPath: item.projectPath,
          mode: dest.effectiveMode,
          updatedAt: nowIso,
        });
        changedInstallPaths.push(item.installPath);
      } else if (item.operation === "remove-symlink") {
        const stat = fs.lstatSync(item.installPath, { throwIfNoEntry: false });
        if (stat && !stat.isSymbolicLink()) {
          throw new StudioError(
            "CONFLICT_BLOCKED",
            `安全保护：拒绝删除非链接文件夹 "${item.installPath}"`,
          );
        }
        if (stat?.isSymbolicLink()) {
          fs.unlinkSync(item.installPath);
        }
        ctx.sqliteStore.deleteManagedLinkHint(item.installPath);
        const normInstall = path.join(
          normalizeRealPath(path.dirname(item.installPath)),
          itemSkillName,
        );
        ctx.sqliteStore.deleteManagedLinkHint(normInstall);
        changedInstallPaths.push(item.installPath);
      }
    }

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: `preset:${currentPlan.action}`,
      targetId: currentPlan.presetId,
      status: "ok",
      summary: `${currentPlan.action === "enable" ? "套用开启" : "批量关闭"}常用组合 "${currentPlan.presetName}"（实际变更 ${changedInstallPaths.length} 处）`,
      nowIso,
    });

    return {
      executed: true,
      plan: currentPlan,
      changedInstallPaths,
    };
  });
}
