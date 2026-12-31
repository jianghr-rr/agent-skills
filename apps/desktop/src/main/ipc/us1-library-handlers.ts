import {
  archiveAsset,
  executeRemoveAsset,
  getLibraryAssetDetail,
  initLibrary,
  listLibraries,
  listLibraryAssets,
  listPeriodicReviewQueue,
  markAssetReviewed,
  openLibrary,
  planRemoveAsset,
  renameLibrary,
  scanInstallations,
  switchActiveLibrary,
  unarchiveAsset,
  updatePersonalMetadata,
} from "@skill-studio/engine";
import {
  EmptyPayloadSchema,
  IpcAssetArchiveRequestSchema,
  IpcAssetExecuteRemoveRequestSchema,
  IpcAssetGetDetailRequestSchema,
  IpcAssetListRequestSchema,
  IpcAssetListReviewQueueRequestSchema,
  IpcAssetMarkReviewedRequestSchema,
  IpcAssetPlanRemoveRequestSchema,
  IpcAssetUnarchiveRequestSchema,
  IpcAssetUpdatePersonalMetaRequestSchema,
  IpcLibraryInitRequestSchema,
  IpcLibraryOpenRequestSchema,
  IpcLibraryRenameRequestSchema,
  IpcLibrarySwitchRequestSchema,
  IpcScanHostsRequestSchema,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

/**
 * Register all User Story 1 IPC handlers (Library init/open/switch/list, Read-only Host Scan,
 * Bilingual Asset Search, Personal Metadata, Periodic Review, Archive, and Two-Step Removal).
 */
export function registerUs1LibraryHandlers(router: StudioIpcRouter): void {
  router.register("library:list", EmptyPayloadSchema, (ctx) => {
    return listLibraries(ctx);
  });

  router.register("library:getActive", EmptyPayloadSchema, (ctx) => {
    return ctx.resolveEffectiveLibrary({ requireActive: false });
  });

  router.register("library:init", IpcLibraryInitRequestSchema, (ctx, payload) => {
    return initLibrary(ctx, {
      dir: payload.dir,
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      activate: payload.activate,
    });
  });

  router.register("library:open", IpcLibraryOpenRequestSchema, (ctx, payload) => {
    return openLibrary(ctx, {
      dir: payload.dir,
      activate: payload.activate,
    });
  });

  router.register("library:switchActive", IpcLibrarySwitchRequestSchema, (ctx, payload) => {
    return switchActiveLibrary(ctx, payload.libraryIdOrDir);
  });

  router.register("library:rename", IpcLibraryRenameRequestSchema, (ctx, payload) => {
    return renameLibrary(ctx, {
      libraryId: payload.libraryId,
      name: payload.name,
    });
  });

  router.register("scan:hosts", IpcScanHostsRequestSchema, (ctx, payload) => {
    return scanInstallations(ctx, {
      ...(payload?.targets ? { targets: payload.targets } : {}),
      allTargets: payload?.allTargets ?? (!payload?.targets || payload.targets.length === 0),
      ...(payload?.projectDirs ? { projectDirs: payload.projectDirs } : {}),
    });
  });

  router.register("asset:list", IpcAssetListRequestSchema, (ctx, payload) => {
    return listLibraryAssets(ctx, {
      ...(payload?.kind ? { kind: payload.kind } : {}),
      ...(payload?.search !== undefined ? { search: payload.search } : {}),
      ...(payload?.category !== undefined ? { category: payload.category } : {}),
      includeArchived: payload?.includeArchived ?? false,
      onlyArchived: payload?.onlyArchived ?? false,
    });
  });

  router.register("asset:getDetail", IpcAssetGetDetailRequestSchema, (ctx, payload) => {
    return getLibraryAssetDetail(ctx, {
      assetId: payload.assetId,
      recordView: payload.recordView,
    });
  });

  router.register("asset:listReviewQueue", IpcAssetListReviewQueueRequestSchema, (ctx, payload) => {
    return listPeriodicReviewQueue(ctx, {
      ...(payload?.thresholdDays !== undefined ? { thresholdDays: payload.thresholdDays } : {}),
    });
  });

  router.register(
    "asset:updatePersonalMeta",
    IpcAssetUpdatePersonalMetaRequestSchema,
    (ctx, payload) => {
      return updatePersonalMetadata(ctx, {
        assetId: payload.assetId,
        ...(payload.zhName !== undefined ? { zhName: payload.zhName } : {}),
        ...(payload.purposeSummary !== undefined ? { purposeSummary: payload.purposeSummary } : {}),
        ...(payload.category !== undefined ? { category: payload.category } : {}),
        ...(payload.tags !== undefined ? { tags: payload.tags } : {}),
        ...(payload.notesMarkdown !== undefined ? { notesMarkdown: payload.notesMarkdown } : {}),
      });
    },
  );

  router.register("asset:markReviewed", IpcAssetMarkReviewedRequestSchema, (ctx, payload) => {
    return markAssetReviewed(ctx, { assetId: payload.assetId });
  });

  router.register("asset:archive", IpcAssetArchiveRequestSchema, (ctx, payload) => {
    return archiveAsset(ctx, {
      assetId: payload.assetId,
      disableEnablements: payload.disableEnablements,
    });
  });

  router.register("asset:unarchive", IpcAssetUnarchiveRequestSchema, (ctx, payload) => {
    return unarchiveAsset(ctx, { assetId: payload.assetId });
  });

  router.register("asset:planRemove", IpcAssetPlanRemoveRequestSchema, (ctx, payload) => {
    return planRemoveAsset(ctx, { assetId: payload.assetId });
  });

  router.register("asset:executeRemove", IpcAssetExecuteRemoveRequestSchema, (ctx, payload) => {
    return executeRemoveAsset(ctx, {
      assetId: payload.assetId,
      planDigest: payload.planDigest,
      disableEnablements: payload.disableEnablements,
    });
  });
}
