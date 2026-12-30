import {
  createNativeAsset,
  diffAssetDevVsStable,
  forkToAdaptedAsset,
  listStableSnapshots,
  openInExternalEditor,
  publishStableSnapshot,
  readAssetFileTree,
  readAssetTextFile,
  saveAssetTextFile,
} from "@skill-studio/engine";
import {
  IpcAssetCreateNativeRequestSchema,
  IpcAssetForkAdaptedRequestSchema,
  IpcEditorDiffDevVsStableRequestSchema,
  IpcEditorOpenExternalRequestSchema,
  IpcEditorReadFileRequestSchema,
  IpcEditorReadTreeRequestSchema,
  IpcEditorSaveFileRequestSchema,
  IpcSnapshotListRequestSchema,
  IpcSnapshotPublishRequestSchema,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

/**
 * Register all User Story 4 IPC handlers (native asset creation, file tree / Markdown editor,
 * dev-vs-stable diff, safe external editor launch, adapted fork and stable snapshot publish/list).
 */
export function registerUs4AuthoringHandlers(router: StudioIpcRouter): void {
  router.register("asset:createNative", IpcAssetCreateNativeRequestSchema, (ctx, payload) => {
    return createNativeAsset(ctx, {
      skillName: payload.skillName,
      kind: payload.kind,
      authoringMode: payload.authoringMode,
      ...(payload.description !== undefined ? { description: payload.description } : {}),
      ...(payload.templateId !== undefined ? { templateId: payload.templateId } : {}),
    });
  });

  router.register("asset:forkAdapted", IpcAssetForkAdaptedRequestSchema, (ctx, payload) => {
    return forkToAdaptedAsset(ctx, {
      assetId: payload.assetId,
      ...(payload.skillName ? { skillName: payload.skillName } : {}),
    });
  });

  router.register("editor:readTree", IpcEditorReadTreeRequestSchema, (ctx, payload) => {
    return readAssetFileTree(ctx, {
      ...(payload.assetId ? { assetId: payload.assetId } : {}),
      ...(payload.externalInstallPath ? { externalInstallPath: payload.externalInstallPath } : {}),
    });
  });

  router.register("editor:readFile", IpcEditorReadFileRequestSchema, (ctx, payload) => {
    return readAssetTextFile(ctx, {
      ...(payload.assetId ? { assetId: payload.assetId } : {}),
      ...(payload.externalInstallPath ? { externalInstallPath: payload.externalInstallPath } : {}),
      relativePath: payload.relativePath,
    });
  });

  router.register("editor:saveFile", IpcEditorSaveFileRequestSchema, (ctx, payload) => {
    return saveAssetTextFile(ctx, {
      assetId: payload.assetId,
      relativePath: payload.relativePath,
      content: payload.content,
    });
  });

  router.register("editor:diffDevVsStable", IpcEditorDiffDevVsStableRequestSchema, (ctx, p) => {
    return diffAssetDevVsStable(ctx, { assetId: p.assetId });
  });

  router.register("editor:openExternal", IpcEditorOpenExternalRequestSchema, async (ctx, p) => {
    return await openInExternalEditor(ctx, {
      assetId: p.assetId,
      ...(p.relativePath ? { relativePath: p.relativePath } : {}),
      ...(p.editorCommand ? { editorCommand: p.editorCommand } : {}),
      ...(p.editorArgs ? { editorArgs: p.editorArgs } : {}),
    });
  });

  router.register("snapshot:list", IpcSnapshotListRequestSchema, (ctx, payload) => {
    return listStableSnapshots(ctx, {
      assetId: payload.assetId,
      ...(payload.retentionLimit !== undefined ? { retentionLimit: payload.retentionLimit } : {}),
    });
  });

  router.register("snapshot:publish", IpcSnapshotPublishRequestSchema, (ctx, payload) => {
    return publishStableSnapshot(ctx, {
      assetId: payload.assetId,
      ...(payload.versionLabel ? { versionLabel: payload.versionLabel } : {}),
      ...(payload.note !== undefined ? { note: payload.note } : {}),
      allowCompatWarnings: payload.allowCompatWarnings,
    });
  });
}
