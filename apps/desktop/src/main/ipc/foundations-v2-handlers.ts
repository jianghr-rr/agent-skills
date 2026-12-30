import {
  auditLibraryAsset,
  auditSkillDirectory,
  createAssetDraftEntry,
  deleteAssetDraftEntry,
  deletePreset,
  executeImportPackageOrLock,
  executePresetEnablement,
  exportShareArchive,
  installAssistantSkillToLibrary,
  listPresets,
  planImportPackageOrLock,
  planPresetEnablement,
  renameAssetDraftEntry,
  savePreset,
} from "@skill-studio/engine";
import {
  EmptyPayloadSchema,
  IpcAssistantInstallRequestSchema,
  IpcAuditRunRequestSchema,
  IpcEditorCreateEntryRequestSchema,
  IpcEditorDeleteEntryRequestSchema,
  IpcEditorRenameEntryRequestSchema,
  IpcPresetDeleteRequestSchema,
  IpcPresetExecuteEnablementRequestSchema,
  IpcPresetPlanEnablementRequestSchema,
  IpcPresetSaveRequestSchema,
  IpcShareExecuteImportRequestSchema,
  IpcShareExportZipRequestSchema,
  IpcSharePlanImportRequestSchema,
  StudioError,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

/**
 * Register Feature 023 Foundations v2 IPC handlers:
 * - 3-tier dual-track safety & quality audit (`audit:run`)
 * - Draft file-tree text CRUD (`editor:createEntry|renameEntry|deleteEntry`)
 * - Portable L1 presets (`preset:list|save|delete|planEnablement|executeEnablement`)
 * - Privacy-stripped `.zip` share export & `.zip` / `skills-lock.json` import (`share:*`)
 * - Built-in `skill-studio-assistant` companion installer (`assistant:installToLibrary`)
 */
export function registerFoundationsV2Handlers(router: StudioIpcRouter): void {
  router.register("audit:run", IpcAuditRunRequestSchema, (ctx, payload) => {
    if (payload?.assetId) {
      return auditLibraryAsset(ctx, { assetId: payload.assetId });
    }
    if (payload?.externalInstallPath) {
      return auditSkillDirectory(payload.externalInstallPath, { isExternal: true });
    }
    throw new StudioError("INVALID_ARGUMENT", "安全与质量体检需要指定技能 ID 或目录路径");
  });

  router.register("editor:createEntry", IpcEditorCreateEntryRequestSchema, (ctx, payload) => {
    return createAssetDraftEntry(ctx, {
      assetId: payload.assetId,
      relativePath: payload.relativePath,
      entryType: payload.entryType,
      ...(payload.content !== undefined ? { content: payload.content } : {}),
    });
  });

  router.register("editor:renameEntry", IpcEditorRenameEntryRequestSchema, (ctx, payload) => {
    return renameAssetDraftEntry(ctx, {
      assetId: payload.assetId,
      fromRelativePath: payload.fromRelativePath,
      toRelativePath: payload.toRelativePath,
    });
  });

  router.register("editor:deleteEntry", IpcEditorDeleteEntryRequestSchema, (ctx, payload) => {
    return deleteAssetDraftEntry(ctx, {
      assetId: payload.assetId,
      relativePath: payload.relativePath,
    });
  });

  router.register("preset:list", EmptyPayloadSchema, (ctx) => {
    return listPresets(ctx);
  });

  router.register("preset:save", IpcPresetSaveRequestSchema, (ctx, payload) => {
    return savePreset(ctx, {
      ...(payload.presetId ? { presetId: payload.presetId } : {}),
      name: payload.name,
      ...(payload.description !== undefined ? { description: payload.description } : {}),
      assetIds: payload.assetIds,
    });
  });

  router.register("preset:delete", IpcPresetDeleteRequestSchema, (ctx, payload) => {
    return deletePreset(ctx, { presetId: payload.presetId });
  });

  router.register("preset:planEnablement", IpcPresetPlanEnablementRequestSchema, (ctx, payload) => {
    return planPresetEnablement(ctx, {
      action: payload.action,
      presetId: payload.presetId,
      targets: payload.targets,
      scope: payload.scope,
      ...(payload.projectDir ? { projectDir: payload.projectDir } : {}),
      mode: payload.mode,
      allowSwitchConflict: payload.allowSwitchConflict,
    });
  });

  router.register(
    "preset:executeEnablement",
    IpcPresetExecuteEnablementRequestSchema,
    (ctx, payload) => {
      return executePresetEnablement(ctx, {
        action: payload.action,
        presetId: payload.presetId,
        targets: payload.targets,
        scope: payload.scope,
        ...(payload.projectDir ? { projectDir: payload.projectDir } : {}),
        mode: payload.mode,
        allowSwitchConflict: payload.allowSwitchConflict,
        planDigest: payload.planDigest,
      });
    },
  );

  router.register("share:exportZip", IpcShareExportZipRequestSchema, (ctx, payload) => {
    return exportShareArchive(ctx, {
      outputZipPath: payload.outputZipPath,
      ...(payload.assetIds ? { assetIds: payload.assetIds } : {}),
      ...(payload.presetId ? { presetId: payload.presetId } : {}),
    });
  });

  router.register("share:planImport", IpcSharePlanImportRequestSchema, async (ctx, payload) => {
    return await planImportPackageOrLock(ctx, {
      sourcePath: payload.sourcePath,
      ...(payload.skillNames ? { skillNames: payload.skillNames } : {}),
      acknowledgeSecurityRisks: payload.acknowledgeSecurityRisks,
    });
  });

  router.register(
    "share:executeImport",
    IpcShareExecuteImportRequestSchema,
    async (ctx, payload) => {
      return await executeImportPackageOrLock(ctx, {
        sourcePath: payload.sourcePath,
        ...(payload.skillNames ? { skillNames: payload.skillNames } : {}),
        acknowledgeSecurityRisks: payload.acknowledgeSecurityRisks,
        planDigest: payload.planDigest,
      });
    },
  );

  router.register("assistant:installToLibrary", IpcAssistantInstallRequestSchema, (ctx) => {
    return installAssistantSkillToLibrary(ctx);
  });
}
