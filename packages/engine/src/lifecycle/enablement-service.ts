import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  createSnapshotId,
  type HostEnablementEvaluation,
  type HostOwnership,
  type LibraryId,
  type RegisteredLibrary,
  type RegisteredProject,
  RegisteredProjectSchema,
  STUDIO_HOST_IDS,
  StudioError,
  type StudioHostId,
  type StudioHostScope,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import {
  type DetectedStudioHostDescriptor,
  detectInstalledStudioHosts,
  resolveDeduplicatedHostDirs,
} from "../hosts/host-registry.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import { normalizeRealPath, switchSymlinkAtomicSync } from "../lib/fs-atomic.js";
import { computePlanDigest, computeSha256Hex } from "../lib/tree-hash.js";
import {
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";
import { validateWorkflowDag } from "../workflows/dag-and-binding-service.js";
import { computeTransitiveWorkflowReferrers } from "../workflows/workflow-impact-service.js";

export type EnablementOperationType =
  | "create-symlink"
  | "switch-managed-symlink"
  | "remove-symlink"
  | "noop-already-enabled"
  | "noop-not-enabled"
  | "conflict-managed-switchable"
  | "conflict-blocked";

export type EnablementConflictReason =
  | "same-name-managed-occupied"
  | "workflow-bound"
  | "workflow-referenced"
  | "workflow-dependency-invalid"
  | "managed-other-library"
  | "unmanaged-external"
  | "stale-symlink";

function resolveExternalConflictReason(ownership: HostOwnership): EnablementConflictReason {
  if (ownership === "managed-other-library") {
    return "managed-other-library";
  }
  if (ownership === "stale-managed-symlink") {
    return "stale-symlink";
  }
  return "unmanaged-external";
}

export interface EnablementPlanItem {
  readonly primaryHostId: StudioHostId;
  readonly requestedHosts: StudioHostId[];
  readonly sharedHosts: StudioHostId[];
  readonly linkedOtherHosts: StudioHostId[];
  readonly scope: StudioHostScope;
  readonly projectId: string | null;
  readonly projectPath: string | null;
  readonly targetDir: string;
  readonly normalizedTargetDir: string;
  readonly installPath: string;
  readonly targetAssetId?: AssetId;
  readonly targetSkillName?: string;
  readonly isExpandedDependency?: boolean;
  readonly operation: EnablementOperationType;
  readonly blocked: boolean;
  readonly canSwitchWithConfirmation: boolean;
  readonly existingOwnership: HostOwnership | null;
  readonly occupyingAssetId: AssetId | null;
  readonly occupyingLibraryId: LibraryId | null;
  readonly blockingWorkflows: Array<{
    readonly workflowAssetId: AssetId;
    readonly workflowSkillName: string;
    readonly slotKey: string;
  }>;
  readonly conflictReason: EnablementConflictReason | null;
  readonly conflictMessage: string | null;
}

export interface EnablementPlan {
  readonly action: "enable" | "disable";
  readonly libraryId: LibraryId;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly mode: "stable" | "dev";
  readonly allowSwitchConflict: boolean;
  readonly willPublishInitialSnapshot: boolean;
  readonly canExecute: boolean;
  readonly requiresConfirmation: boolean;
  readonly confirmationReasons: string[];
  readonly items: EnablementPlanItem[];
  readonly warnings: string[];
  readonly planDigest: string;
}

export interface EnablementRequestInput {
  readonly action: "enable" | "disable";
  readonly assetId: AssetId;
  readonly targets: readonly StudioHostId[];
  readonly scope?: StudioHostScope;
  readonly projectDir?: string;
  readonly mode?: "stable" | "dev";
  readonly allowSwitchConflict?: boolean;
}

export interface ExecuteEnablementResult {
  readonly executed: boolean;
  readonly plan: EnablementPlan;
  readonly changedInstallPaths: string[];
}

export interface HostEnablementMatrixResult {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly hosts: DetectedStudioHostDescriptor[];
  readonly projects: RegisteredProject[];
  readonly assets: AssetManifestEntry[];
  readonly evaluations: HostEnablementEvaluation[];
}

// --- Project Registration ---

export function registerProject(
  ctx: StudioEngineContext,
  input: { dir: string; name?: string; nowIso?: string },
): RegisteredProject {
  if (!input.dir || input.dir.trim().length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "登记项目必须提供有效目录路径");
  }
  const normalizedPath = normalizeRealPath(input.dir.trim());
  if (!fs.existsSync(normalizedPath) || !fs.statSync(normalizedPath).isDirectory()) {
    throw new StudioError("NOT_FOUND", `项目目录不存在或不是目录: "${normalizedPath}"`);
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const existing = ctx.getExistingSqliteStoreOrNull()?.getProjectByPath(normalizedPath) ?? null;
  const projectId = existing?.projectId ?? `prj_${computeSha256Hex(normalizedPath).slice(0, 16)}`;
  const displayName = (
    input.name?.trim() ||
    existing?.displayName ||
    path.basename(normalizedPath) ||
    "Project"
  ).slice(0, 100);

  const project = RegisteredProjectSchema.parse({
    projectId,
    rootPath: normalizedPath,
    displayName,
    registeredAt: existing?.registeredAt ?? nowIso,
  });

  if (ctx.dryRun) {
    return project;
  }

  return ctx.withWriteLockSync(() => {
    const saved = ctx.sqliteStore.upsertProject(project);
    ctx.sqliteStore.appendOperationLog({
      operation: "project:register",
      targetId: saved.projectId,
      status: "ok",
      summary: `登记本地项目 "${saved.displayName}" (${saved.rootPath})`,
      nowIso,
    });
    return saved;
  });
}

export function unregisterProject(
  ctx: StudioEngineContext,
  idOrDir: string,
  nowIso = new Date().toISOString(),
): boolean {
  const trimmed = idOrDir.trim();
  if (!trimmed) {
    throw new StudioError("INVALID_ARGUMENT", "取消登记项目必须指定 projectId 或目录路径");
  }
  const store = ctx.getExistingSqliteStoreOrNull();
  if (!store) {
    throw new StudioError("NOT_FOUND", `未找到已登记项目: "${trimmed}"`);
  }

  const normalizedCandidate = normalizeRealPath(trimmed);
  const existing =
    store.getProjectById(trimmed) ?? store.getProjectByPath(normalizedCandidate) ?? null;
  if (!existing) {
    throw new StudioError("NOT_FOUND", `未找到已登记项目: "${trimmed}"`);
  }

  if (ctx.dryRun) {
    return true;
  }

  return ctx.withWriteLockSync(() => {
    const removed = ctx.sqliteStore.removeProjectByIdOrPath(existing.projectId);
    if (removed) {
      ctx.sqliteStore.appendOperationLog({
        operation: "project:unregister",
        targetId: existing.projectId,
        status: "ok",
        summary: `移除项目登记 "${existing.displayName}" (${existing.rootPath})`,
        nowIso,
      });
    }
    return removed;
  });
}

export function listRegisteredProjects(ctx: StudioEngineContext): RegisteredProject[] {
  return ctx.getExistingSqliteStoreOrNull()?.listProjects() ?? [];
}

// --- Active Workflow Binding & Reference Checks on a Physical Target Directory ---

function findEnabledWorkflowsBindingOrReferencingAssetOnTarget(
  ctx: StudioEngineContext,
  library: RegisteredLibrary,
  allAssets: readonly AssetManifestEntry[],
  evaluationsOnTargetDir: readonly HostEnablementEvaluation[],
  targetAsset: AssetManifestEntry,
  options: { exactBindingOnly: boolean },
): Array<{ workflowAssetId: AssetId; workflowSkillName: string; slotKey: string }> {
  const enabledAssetIdsOnTarget = new Set<AssetId>(
    evaluationsOnTargetDir
      .filter(
        (ev) =>
          ev.ownership === "managed-active-library" &&
          ev.enableState === "enabled" &&
          ev.managedAssetId !== null,
      )
      .map((ev) => ev.managedAssetId as AssetId),
  );

  if (enabledAssetIdsOnTarget.size === 0) {
    return [];
  }

  if (!options.exactBindingOnly) {
    const transitive = computeTransitiveWorkflowReferrers(
      ctx,
      library,
      allAssets,
      targetAsset.assetId,
    );
    return transitive
      .filter((ref) => enabledAssetIdsOnTarget.has(ref.workflowAssetId))
      .map((ref) => ({
        workflowAssetId: ref.workflowAssetId,
        workflowSkillName: ref.workflowSkillName,
        slotKey: ref.slotKey,
      }));
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  const allBindings = store?.listWorkflowBindingsByLibrary(library.libraryId) ?? [];
  const results: Array<{ workflowAssetId: AssetId; workflowSkillName: string; slotKey: string }> =
    [];

  for (const wf of allAssets) {
    if (
      wf.kind !== "composite" ||
      wf.assetId === targetAsset.assetId ||
      !enabledAssetIdsOnTarget.has(wf.assetId)
    ) {
      continue;
    }

    for (const binding of allBindings) {
      if (
        binding.workflowAssetId === wf.assetId &&
        binding.boundTargetAssetId === targetAsset.assetId
      ) {
        results.push({
          workflowAssetId: wf.assetId,
          workflowSkillName: wf.skillName,
          slotKey: binding.slotKey,
        });
      }
    }
  }

  return results;
}

function resolveDesiredSymlinkTargetForPlan(
  ctx: StudioEngineContext,
  library: RegisteredLibrary,
  entry: AssetManifestEntry,
  mode: "stable" | "dev",
): { targetPath: string; willPublishInitialSnapshot: boolean } {
  if (entry.kind === "external") {
    if (mode === "dev") {
      throw new StudioError(
        "INVALID_ARGUMENT",
        `第三方受管原版资产 ("${entry.skillName}") 仅支持稳定模式 (stable)，不支持开发模式 (dev)`,
      );
    }
    const extLink = ctx.managedStore.getExternalCurrentSkillLink(entry.assetId, entry.skillName);
    if (!fs.existsSync(extLink)) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `受管原版生效内容不存在，请先恢复版本材料: "${extLink}"`,
      );
    }
    return { targetPath: extLink, willPublishInitialSnapshot: false };
  }

  const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
  if (mode === "dev") {
    if (!fs.existsSync(path.join(sourceDir, "SKILL.md"))) {
      throw new StudioError("NOT_FOUND", `自研/改编源码目录缺少 SKILL.md: "${sourceDir}"`);
    }
    return { targetPath: sourceDir, willPublishInitialSnapshot: false };
  }

  // mode === "stable" for native / adapted / composite
  const snapCurrentLink = ctx.managedStore.getSnapshotCurrentSkillLink(
    entry.assetId,
    entry.skillName,
  );
  if (entry.activeStableSnapshotId && fs.existsSync(snapCurrentLink)) {
    return { targetPath: snapCurrentLink, willPublishInitialSnapshot: false };
  }

  if (!fs.existsSync(path.join(sourceDir, "SKILL.md"))) {
    throw new StudioError(
      "NOT_FOUND",
      `启用稳定模式失败，源码目录缺少 SKILL.md 且尚无历史稳定快照: "${sourceDir}"`,
    );
  }
  return { targetPath: snapCurrentLink, willPublishInitialSnapshot: true };
}

/**
 * Pure read-only multi-host & project enablement planner.
 * Deduplicates shared physical directories (`sharedHosts`) and triages same-name collisions (AC-09, AC-10, FR-007).
 */
export function planEnablement(
  ctx: StudioEngineContext,
  input: EnablementRequestInput,
): EnablementPlan {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  if (!input.targets || input.targets.length === 0) {
    throw new StudioError("INVALID_ARGUMENT", "启停操作至少需要指定一个目标宿主");
  }

  const scope: StudioHostScope = input.scope ?? "global";
  const mode: "stable" | "dev" = input.mode ?? "stable";
  const allowSwitchConflict = input.allowSwitchConflict ?? false;

  if (input.action === "enable" && mode === "dev" && scope !== "project") {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "开发实时联调模式 (mode=dev) 仅允许启用至项目级作用域 (scope=project)，全局宿主请使用稳定快照模式 (stable)",
    );
  }

  let normalizedProjectDir: string | null = null;
  let projectId: string | null = null;
  if (scope === "project") {
    if (!input.projectDir || input.projectDir.trim().length === 0) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "项目级作用域 (project) 必须指定 `--project <dir>`",
      );
    }
    normalizedProjectDir = normalizeRealPath(input.projectDir.trim());
    if (!fs.existsSync(normalizedProjectDir) || !fs.statSync(normalizedProjectDir).isDirectory()) {
      throw new StudioError("NOT_FOUND", `目标项目目录不存在: "${normalizedProjectDir}"`);
    }
    const existingProj =
      ctx.getExistingSqliteStoreOrNull()?.getProjectByPath(normalizedProjectDir) ?? null;
    projectId = existingProj?.projectId ?? null;
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const assetById = new Map(assetsFile.assets.map((a) => [a.assetId, a]));
  const entry = assetById.get(input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const deduplicatedDirs = resolveDeduplicatedHostDirs(input.targets, {
    homeDir: ctx.homeDir,
    scope,
    projectId,
    projectDir: normalizedProjectDir,
  });

  // For enabling composite workflows, validate DAG/layer/binding first; block whole batch on any DAG issue!
  let orderedAssetsToEnable: AssetManifestEntry[] = [entry];
  if (input.action === "enable" && entry.kind === "composite") {
    const dagReport = validateWorkflowDag(ctx, { assetId: entry.assetId });
    if (!dagReport.valid) {
      const dagErrMsg = dagReport.issues.map((i) => `[${i.code}] ${i.message}`).join("；");
      const blockedItems: EnablementPlanItem[] = deduplicatedDirs.map((dirSpec) => ({
        primaryHostId: dirSpec.primaryHostId,
        requestedHosts: dirSpec.requestedHosts,
        sharedHosts: dirSpec.sharedHosts,
        linkedOtherHosts: dirSpec.sharedHosts.filter((h) => !dirSpec.requestedHosts.includes(h)),
        scope: dirSpec.scope,
        projectId: dirSpec.projectId,
        projectPath: dirSpec.projectPath,
        targetDir: dirSpec.targetDir,
        normalizedTargetDir: dirSpec.normalizedTargetDir,
        installPath: path.join(dirSpec.targetDir, entry.skillName),
        targetAssetId: entry.assetId,
        targetSkillName: entry.skillName,
        isExpandedDependency: false,
        operation: "conflict-blocked",
        blocked: true,
        canSwitchWithConfirmation: false,
        existingOwnership: null,
        occupyingAssetId: null,
        occupyingLibraryId: null,
        blockingWorkflows: [],
        conflictReason: "workflow-dependency-invalid",
        conflictMessage: `组合工作流 "${entry.skillName}" 依赖校验未通过，已整批阻止启用：${dagErrMsg}`,
      }));

      const blockedDigest = computePlanDigest({
        action: input.action,
        libraryId: library.libraryId,
        assetId: entry.assetId,
        skillName: entry.skillName,
        mode,
        allowSwitchConflict,
        blockedDagIssues: dagReport.issues.map((i) => i.code),
      });

      return {
        action: input.action,
        libraryId: library.libraryId,
        assetId: entry.assetId,
        skillName: entry.skillName,
        mode,
        allowSwitchConflict,
        willPublishInitialSnapshot: false,
        canExecute: false,
        requiresConfirmation: true,
        confirmationReasons: ["该工作流的配套子技能尚未绑定完整或存在依赖问题"],
        items: blockedItems,
        warnings: [],
        planDigest: blockedDigest,
      };
    }

    const expandedDeps = dagReport.expandedDependencies
      .map((d) => assetById.get(d.assetId))
      .filter((a): a is AssetManifestEntry => a !== undefined);
    orderedAssetsToEnable = [...expandedDeps, entry];
  }

  let willPublishInitialSnapshot = false;
  if (input.action === "enable") {
    for (const targetEntry of orderedAssetsToEnable) {
      const effectiveItemMode: "stable" | "dev" = targetEntry.kind === "external" ? "stable" : mode;
      const targetInfo = resolveDesiredSymlinkTargetForPlan(
        ctx,
        library,
        targetEntry,
        effectiveItemMode,
      );
      if (targetInfo.willPublishInitialSnapshot) {
        willPublishInitialSnapshot = true;
      }
    }
  }

  const scan = scanInstallations(ctx, {
    allTargets: true,
    ...(normalizedProjectDir ? { projectDirs: [normalizedProjectDir] } : {}),
  });

  const items: EnablementPlanItem[] = [];
  const warnings: string[] = [];

  for (const dirSpec of deduplicatedDirs) {
    const linkedOtherHosts = dirSpec.sharedHosts.filter((h) => !dirSpec.requestedHosts.includes(h));
    if (dirSpec.sharedHosts.length > 1) {
      warnings.push(
        `共享目录联动提示：物理目录 "${dirSpec.targetDir}" 由 [${dirSpec.sharedHosts.join(", ")}] 共享，底层仅执行 1 次变更`,
      );
    }

    const evaluationsInDir = scan.evaluations.filter(
      (ev) => ev.normalizedTargetDir === dirSpec.normalizedTargetDir,
    );

    if (input.action === "enable") {
      for (const targetEntry of orderedAssetsToEnable) {
        const effectiveItemMode: "stable" | "dev" =
          targetEntry.kind === "external" ? "stable" : mode;
        const installPath = path.join(dirSpec.targetDir, targetEntry.skillName);
        const isExpandedDependency = targetEntry.assetId !== entry.assetId;
        const existingEval =
          evaluationsInDir.find((ev) => ev.skillName === targetEntry.skillName) ?? null;
        const rawStat = fs.lstatSync(installPath, { throwIfNoEntry: false });

        if (!existingEval && !rawStat) {
          items.push({
            primaryHostId: dirSpec.primaryHostId,
            requestedHosts: dirSpec.requestedHosts,
            sharedHosts: dirSpec.sharedHosts,
            linkedOtherHosts,
            scope: dirSpec.scope,
            projectId: dirSpec.projectId,
            projectPath: dirSpec.projectPath,
            targetDir: dirSpec.targetDir,
            normalizedTargetDir: dirSpec.normalizedTargetDir,
            installPath,
            targetAssetId: targetEntry.assetId,
            targetSkillName: targetEntry.skillName,
            isExpandedDependency,
            operation: "create-symlink",
            blocked: false,
            canSwitchWithConfirmation: false,
            existingOwnership: null,
            occupyingAssetId: null,
            occupyingLibraryId: null,
            blockingWorkflows: [],
            conflictReason: null,
            conflictMessage: null,
          });
          continue;
        }

        if (existingEval?.ownership === "managed-active-library") {
          if (
            existingEval.managedAssetId === targetEntry.assetId &&
            existingEval.managedMode === effectiveItemMode
          ) {
            items.push({
              primaryHostId: dirSpec.primaryHostId,
              requestedHosts: dirSpec.requestedHosts,
              sharedHosts: dirSpec.sharedHosts,
              linkedOtherHosts,
              scope: dirSpec.scope,
              projectId: dirSpec.projectId,
              projectPath: dirSpec.projectPath,
              targetDir: dirSpec.targetDir,
              normalizedTargetDir: dirSpec.normalizedTargetDir,
              installPath,
              targetAssetId: targetEntry.assetId,
              targetSkillName: targetEntry.skillName,
              isExpandedDependency,
              operation: "noop-already-enabled",
              blocked: false,
              canSwitchWithConfirmation: false,
              existingOwnership: existingEval.ownership,
              occupyingAssetId: existingEval.managedAssetId,
              occupyingLibraryId: existingEval.managedLibraryId,
              blockingWorkflows: [],
              conflictReason: null,
              conflictMessage: null,
            });
            continue;
          }

          if (existingEval.managedAssetId === targetEntry.assetId) {
            items.push({
              primaryHostId: dirSpec.primaryHostId,
              requestedHosts: dirSpec.requestedHosts,
              sharedHosts: dirSpec.sharedHosts,
              linkedOtherHosts,
              scope: dirSpec.scope,
              projectId: dirSpec.projectId,
              projectPath: dirSpec.projectPath,
              targetDir: dirSpec.targetDir,
              normalizedTargetDir: dirSpec.normalizedTargetDir,
              installPath,
              targetAssetId: targetEntry.assetId,
              targetSkillName: targetEntry.skillName,
              isExpandedDependency,
              operation: "switch-managed-symlink",
              blocked: false,
              canSwitchWithConfirmation: false,
              existingOwnership: existingEval.ownership,
              occupyingAssetId: existingEval.managedAssetId,
              occupyingLibraryId: existingEval.managedLibraryId,
              blockingWorkflows: [],
              conflictReason: null,
              conflictMessage: null,
            });
            continue;
          }

          const occupyingAsset = assetsFile.assets.find(
            (a) => a.assetId === existingEval.managedAssetId,
          );
          const blockingWorkflows = occupyingAsset
            ? findEnabledWorkflowsBindingOrReferencingAssetOnTarget(
                ctx,
                library,
                assetsFile.assets,
                evaluationsInDir,
                occupyingAsset,
                { exactBindingOnly: true },
              )
            : [];

          if (blockingWorkflows.length > 0) {
            const wfDesc = blockingWorkflows
              .map((w) => `${w.workflowSkillName}(${w.workflowAssetId})`)
              .join(", ");
            items.push({
              primaryHostId: dirSpec.primaryHostId,
              requestedHosts: dirSpec.requestedHosts,
              sharedHosts: dirSpec.sharedHosts,
              linkedOtherHosts,
              scope: dirSpec.scope,
              projectId: dirSpec.projectId,
              projectPath: dirSpec.projectPath,
              targetDir: dirSpec.targetDir,
              normalizedTargetDir: dirSpec.normalizedTargetDir,
              installPath,
              targetAssetId: targetEntry.assetId,
              targetSkillName: targetEntry.skillName,
              isExpandedDependency,
              operation: "conflict-blocked",
              blocked: true,
              canSwitchWithConfirmation: false,
              existingOwnership: existingEval.ownership,
              occupyingAssetId: existingEval.managedAssetId,
              occupyingLibraryId: existingEval.managedLibraryId,
              blockingWorkflows,
              conflictReason: "workflow-bound",
              conflictMessage: `同名安装位置 "${installPath}" 当前占用资产 (${existingEval.managedAssetId}) 已被该目标上启用的组合工作流精确绑定 [${wfDesc}]，拒绝替换`,
            });
            continue;
          }

          if (!allowSwitchConflict) {
            items.push({
              primaryHostId: dirSpec.primaryHostId,
              requestedHosts: dirSpec.requestedHosts,
              sharedHosts: dirSpec.sharedHosts,
              linkedOtherHosts,
              scope: dirSpec.scope,
              projectId: dirSpec.projectId,
              projectPath: dirSpec.projectPath,
              targetDir: dirSpec.targetDir,
              normalizedTargetDir: dirSpec.normalizedTargetDir,
              installPath,
              targetAssetId: targetEntry.assetId,
              targetSkillName: targetEntry.skillName,
              isExpandedDependency,
              operation: "conflict-managed-switchable",
              blocked: true,
              canSwitchWithConfirmation: true,
              existingOwnership: existingEval.ownership,
              occupyingAssetId: existingEval.managedAssetId,
              occupyingLibraryId: existingEval.managedLibraryId,
              blockingWorkflows: [],
              conflictReason: "same-name-managed-occupied",
              conflictMessage: `该位置已开启技能库中的另一个同名版本，确认后可直接切换为当前选中的版本（命令行可加 --switch-conflict）`,
            });
            continue;
          }

          items.push({
            primaryHostId: dirSpec.primaryHostId,
            requestedHosts: dirSpec.requestedHosts,
            sharedHosts: dirSpec.sharedHosts,
            linkedOtherHosts,
            scope: dirSpec.scope,
            projectId: dirSpec.projectId,
            projectPath: dirSpec.projectPath,
            targetDir: dirSpec.targetDir,
            normalizedTargetDir: dirSpec.normalizedTargetDir,
            installPath,
            targetAssetId: targetEntry.assetId,
            targetSkillName: targetEntry.skillName,
            isExpandedDependency,
            operation: "switch-managed-symlink",
            blocked: false,
            canSwitchWithConfirmation: true,
            existingOwnership: existingEval.ownership,
            occupyingAssetId: existingEval.managedAssetId,
            occupyingLibraryId: existingEval.managedLibraryId,
            blockingWorkflows: [],
            conflictReason: null,
            conflictMessage: null,
          });
          continue;
        }

        const existingOwnership = existingEval?.ownership ?? "external-directory";
        const conflictReason = resolveExternalConflictReason(existingOwnership);
        const conflictMessage =
          conflictReason === "managed-other-library"
            ? `目标位置 "${installPath}" 由其他已登记资产库 (${existingEval?.managedLibraryId ?? "unknown"}) 受管，禁止跨库直接覆盖`
            : `目标位置 "${installPath}" 已被未接管的外部资产占用 (${existingOwnership})，普通启用严禁覆盖，请先执行显式接管 (adopt) 或手工解除`;

        items.push({
          primaryHostId: dirSpec.primaryHostId,
          requestedHosts: dirSpec.requestedHosts,
          sharedHosts: dirSpec.sharedHosts,
          linkedOtherHosts,
          scope: dirSpec.scope,
          projectId: dirSpec.projectId,
          projectPath: dirSpec.projectPath,
          targetDir: dirSpec.targetDir,
          normalizedTargetDir: dirSpec.normalizedTargetDir,
          installPath,
          targetAssetId: targetEntry.assetId,
          targetSkillName: targetEntry.skillName,
          isExpandedDependency,
          operation: "conflict-blocked",
          blocked: true,
          canSwitchWithConfirmation: false,
          existingOwnership,
          occupyingAssetId: existingEval?.managedAssetId ?? null,
          occupyingLibraryId: existingEval?.managedLibraryId ?? null,
          blockingWorkflows: [],
          conflictReason,
          conflictMessage,
        });
      }
      continue;
    }

    // action === "disable" (disables ONLY entry itself, preserving underlying dependencies!)
    const installPath = path.join(dirSpec.targetDir, entry.skillName);
    const existingEval = evaluationsInDir.find((ev) => ev.skillName === entry.skillName) ?? null;
    const rawStat = fs.lstatSync(installPath, { throwIfNoEntry: false });
    if (!existingEval && !rawStat) {
      items.push({
        primaryHostId: dirSpec.primaryHostId,
        requestedHosts: dirSpec.requestedHosts,
        sharedHosts: dirSpec.sharedHosts,
        linkedOtherHosts,
        scope: dirSpec.scope,
        projectId: dirSpec.projectId,
        projectPath: dirSpec.projectPath,
        targetDir: dirSpec.targetDir,
        normalizedTargetDir: dirSpec.normalizedTargetDir,
        installPath,
        operation: "noop-not-enabled",
        blocked: false,
        canSwitchWithConfirmation: false,
        existingOwnership: null,
        occupyingAssetId: null,
        occupyingLibraryId: null,
        blockingWorkflows: [],
        conflictReason: null,
        conflictMessage: null,
      });
      continue;
    }

    if (
      existingEval?.ownership === "managed-active-library" &&
      existingEval.managedAssetId === entry.assetId
    ) {
      const blockingWorkflows = findEnabledWorkflowsBindingOrReferencingAssetOnTarget(
        ctx,
        library,
        assetsFile.assets,
        evaluationsInDir,
        entry,
        { exactBindingOnly: false },
      );

      if (blockingWorkflows.length > 0) {
        const wfDesc = blockingWorkflows
          .map((w) => `${w.workflowSkillName}(${w.workflowAssetId})`)
          .join(", ");
        items.push({
          primaryHostId: dirSpec.primaryHostId,
          requestedHosts: dirSpec.requestedHosts,
          sharedHosts: dirSpec.sharedHosts,
          linkedOtherHosts,
          scope: dirSpec.scope,
          projectId: dirSpec.projectId,
          projectPath: dirSpec.projectPath,
          targetDir: dirSpec.targetDir,
          normalizedTargetDir: dirSpec.normalizedTargetDir,
          installPath,
          operation: "conflict-blocked",
          blocked: true,
          canSwitchWithConfirmation: false,
          existingOwnership: existingEval.ownership,
          occupyingAssetId: existingEval.managedAssetId,
          occupyingLibraryId: existingEval.managedLibraryId,
          blockingWorkflows,
          conflictReason: "workflow-referenced",
          conflictMessage: `拒绝停用 "${entry.skillName}"：该目标上仍有已启用的组合工作流依赖此资产 [${wfDesc}]`,
        });
        continue;
      }

      items.push({
        primaryHostId: dirSpec.primaryHostId,
        requestedHosts: dirSpec.requestedHosts,
        sharedHosts: dirSpec.sharedHosts,
        linkedOtherHosts,
        scope: dirSpec.scope,
        projectId: dirSpec.projectId,
        projectPath: dirSpec.projectPath,
        targetDir: dirSpec.targetDir,
        normalizedTargetDir: dirSpec.normalizedTargetDir,
        installPath,
        operation: "remove-symlink",
        blocked: false,
        canSwitchWithConfirmation: false,
        existingOwnership: existingEval.ownership,
        occupyingAssetId: existingEval.managedAssetId,
        occupyingLibraryId: existingEval.managedLibraryId,
        blockingWorkflows: [],
        conflictReason: null,
        conflictMessage: null,
      });
      continue;
    }

    const existingOwnership = existingEval?.ownership ?? "external-directory";
    items.push({
      primaryHostId: dirSpec.primaryHostId,
      requestedHosts: dirSpec.requestedHosts,
      sharedHosts: dirSpec.sharedHosts,
      linkedOtherHosts,
      scope: dirSpec.scope,
      projectId: dirSpec.projectId,
      projectPath: dirSpec.projectPath,
      targetDir: dirSpec.targetDir,
      normalizedTargetDir: dirSpec.normalizedTargetDir,
      installPath,
      operation: "conflict-blocked",
      blocked: true,
      canSwitchWithConfirmation: false,
      existingOwnership,
      occupyingAssetId: existingEval?.managedAssetId ?? null,
      occupyingLibraryId: existingEval?.managedLibraryId ?? null,
      blockingWorkflows: [],
      conflictReason:
        existingOwnership === "managed-other-library"
          ? "managed-other-library"
          : "unmanaged-external",
      conflictMessage: `拒绝移除 "${installPath}"：该路径不归属当前请求停用的受管资产 (${entry.assetId})`,
    });
  }

  const canExecute = items.every((item) => !item.blocked);
  const confirmationReasons: string[] = [];
  if (!canExecute) {
    confirmationReasons.push("目标位置存在同名占用或关联保护，需要你查看并决定如何处理");
  }
  if (
    items.some(
      (item) =>
        item.operation === "switch-managed-symlink" ||
        item.operation === "conflict-managed-switchable",
    )
  ) {
    confirmationReasons.push("将替换该位置当前正在使用的另一个同名技能版本");
  }
  if (items.some((item) => item.linkedOtherHosts.length > 0)) {
    confirmationReasons.push(
      "该位置由多个 AI 工具共用同一个技能文件夹，变更会同时在这些工具中生效",
    );
  }
  if (items.some((item) => item.isExpandedDependency)) {
    confirmationReasons.push("该工作流会一并开启它所需要的配套子技能");
  }
  if (willPublishInitialSnapshot) {
    confirmationReasons.push("该技能尚未保存过正式版，开启时将自动把当前草稿保存为正式版 v0.1.0");
  }
  if (input.action === "enable" && entry.securityRiskAcknowledgedAt !== undefined) {
    confirmationReasons.push("该技能带有安全风险提醒，开启前请再次确认是否信任其内容");
  }
  const requiresConfirmation = confirmationReasons.length > 0;

  const planDigest = computePlanDigest({
    action: input.action,
    libraryId: library.libraryId,
    assetId: entry.assetId,
    skillName: entry.skillName,
    mode,
    allowSwitchConflict,
    willPublishInitialSnapshot,
    items: items.map((item) => ({
      normalizedTargetDir: item.normalizedTargetDir,
      installPath: item.installPath,
      operation: item.operation,
      blocked: item.blocked,
      occupyingAssetId: item.occupyingAssetId,
      existingOwnership: item.existingOwnership,
    })),
  });

  return {
    action: input.action,
    libraryId: library.libraryId,
    assetId: entry.assetId,
    skillName: entry.skillName,
    mode,
    allowSwitchConflict,
    willPublishInitialSnapshot,
    canExecute,
    requiresConfirmation,
    confirmationReasons,
    items,
    warnings,
    planDigest,
  };
}

/**
 * Execute host/project enablement or disablement after verifying `planDigest` and conflict rules.
 * Guarantees 1 physical filesystem write per shared physical directory (AC-09, AC-10, FR-007).
 */
export function executeEnablement(
  ctx: StudioEngineContext,
  input: EnablementRequestInput & { readonly planDigest?: string; readonly nowIso?: string },
): ExecuteEnablementResult {
  const currentPlan = planEnablement(ctx, input);

  const firstBlocked = currentPlan.items.find((item) => item.blocked);
  if (firstBlocked) {
    const errorCode =
      firstBlocked.conflictReason === "workflow-referenced" ||
      firstBlocked.conflictReason === "workflow-bound"
        ? "DEPENDENCY_REFERENCED"
        : "CONFLICT_BLOCKED";
    throw new StudioError(
      errorCode,
      firstBlocked.conflictMessage ?? `启停预检发现冲突: "${firstBlocked.installPath}"`,
      {
        details: {
          plan: currentPlan,
        },
      },
    );
  }

  if (input.planDigest !== undefined && input.planDigest !== currentPlan.planDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "启停预览计划已过期（现场宿主状态发生漂移），请重新预览并确认",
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
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  return ctx.withWriteLockSync(() => {
    let assetsFile = readLibraryAssetsFile(library.rootPath);
    const entry = assetsFile.assets.find((a) => a.assetId === currentPlan.assetId);
    if (!entry) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${currentPlan.assetId}`);
    }

    const destinationByAssetId = new Map<
      AssetId,
      { targetPath: string; effectiveMode: "stable" | "dev"; skillName: string }
    >();

    if (currentPlan.action === "enable") {
      const distinctTargetAssetIds = [
        ...new Set(currentPlan.items.map((item) => item.targetAssetId ?? entry.assetId)),
      ];
      for (const targetAssetId of distinctTargetAssetIds) {
        const targetEntry = assetsFile.assets.find((a) => a.assetId === targetAssetId);
        if (!targetEntry) {
          throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${targetAssetId}`);
        }
        const effectiveItemMode: "stable" | "dev" =
          targetEntry.kind === "external" ? "stable" : currentPlan.mode;
        const planTargetInfo = resolveDesiredSymlinkTargetForPlan(
          ctx,
          library,
          targetEntry,
          effectiveItemMode,
        );

        let symlinkDestination = planTargetInfo.targetPath;
        if (planTargetInfo.willPublishInitialSnapshot && targetEntry.kind !== "external") {
          const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, targetEntry);
          const snapId = createSnapshotId();
          const published = ctx.managedStore.publishStableSnapshotFromDir({
            assetId: targetEntry.assetId,
            snapshotId: snapId,
            skillName: targetEntry.skillName,
            sourceSkillDir: sourceDir,
            versionLabel: "v0.1.0",
            note: "首次启用稳定模式自动生成初始稳定快照",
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
          symlinkDestination = published.currentLinkPath;
        }

        destinationByAssetId.set(targetEntry.assetId, {
          targetPath: symlinkDestination,
          effectiveMode: effectiveItemMode,
          skillName: targetEntry.skillName,
        });
      }
    }

    const changedInstallPaths: string[] = [];

    for (const item of currentPlan.items) {
      const itemAssetId = item.targetAssetId ?? entry.assetId;
      const itemSkillName = item.targetSkillName ?? entry.skillName;

      if (item.operation === "create-symlink" || item.operation === "switch-managed-symlink") {
        const dest = destinationByAssetId.get(itemAssetId);
        if (!dest) {
          throw new StudioError("INTERNAL_ERROR", `缺少资产启用指向路径: ${itemAssetId}`);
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
            `安全阻断：拒绝删除非软链接实体目录 "${item.installPath}"`,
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
      operation: `enablement:${currentPlan.action}`,
      targetId: entry.assetId,
      status: "ok",
      summary: `${currentPlan.action === "enable" ? "启用" : "停用"}资产 "${entry.skillName}" (${entry.assetId})，变更物理目标数: ${changedInstallPaths.length}`,
      nowIso,
    });

    return {
      executed: true,
      plan: currentPlan,
      changedInstallPaths,
    };
  });
}

/**
 * Assemble complete host & registered project enablement matrix for Desktop `AgentsView`.
 */
export function getHostEnablementMatrix(ctx: StudioEngineContext): HostEnablementMatrixResult {
  const activeLibrary = ctx.resolveEffectiveLibrary({ requireActive: false });
  const hosts = detectInstalledStudioHosts(ctx.homeDir);
  const projects = listRegisteredProjects(ctx);
  const assets = activeLibrary ? readLibraryAssetsFile(activeLibrary.rootPath).assets : [];
  const scan = scanInstallations(ctx, {
    targets: STUDIO_HOST_IDS,
    allTargets: true,
  });

  return {
    activeLibrary,
    hosts,
    projects,
    assets,
    evaluations: scan.evaluations,
  };
}
