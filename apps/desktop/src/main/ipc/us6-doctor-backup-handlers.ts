import {
  buildLegacyRepoCutoverPlan,
  executeRestore,
  exportOfflineBackup,
  getStudioPreferences,
  inspectOfflineBackup,
  planRestore,
  runHealthDoctor,
  updateStudioPreferences,
} from "@skill-studio/engine";
import {
  EmptyPayloadSchema,
  IpcBackupExecuteRestoreRequestSchema,
  IpcBackupExportRequestSchema,
  IpcBackupInspectArchiveRequestSchema,
  IpcBackupPlanRestoreRequestSchema,
  IpcCutoverPlanRequestSchema,
  IpcDoctorRunRequestSchema,
  IpcSettingsUpdatePreferencesRequestSchema,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

export interface Us6HandlerHooks {
  readonly onPreferencesUpdated?: () => void;
}

/**
 * Register all User Story 6 IPC handlers (6-category read-only Doctor, zero-credential
 * offline backup export/inspect/planRestore/executeRestore, and Preferences).
 */
export function registerUs6DoctorBackupHandlers(
  router: StudioIpcRouter,
  hooks: Us6HandlerHooks = {},
): void {
  router.register("doctor:run", IpcDoctorRunRequestSchema, (ctx, payload) => {
    return runHealthDoctor(ctx, {
      ...(payload?.targets ? { targets: payload.targets } : {}),
      ...(payload?.allTargets !== undefined ? { allTargets: payload.allTargets } : {}),
      ...(payload?.projectDirs ? { projectDirs: payload.projectDirs } : {}),
    });
  });

  router.register("cutover:plan", IpcCutoverPlanRequestSchema, (ctx, payload) => {
    return buildLegacyRepoCutoverPlan(ctx, {
      fromRepoDir: payload.fromRepoDir,
      toLibraryDir: payload.toLibraryDir,
    });
  });

  router.register("backup:inspectArchive", IpcBackupInspectArchiveRequestSchema, (ctx, payload) => {
    return inspectOfflineBackup(ctx, { archivePath: payload.archivePath });
  });

  router.register("backup:export", IpcBackupExportRequestSchema, (ctx, payload) => {
    return exportOfflineBackup(ctx, { archivePath: payload.archivePath });
  });

  router.register("backup:planRestore", IpcBackupPlanRestoreRequestSchema, async (ctx, payload) => {
    return await planRestore(ctx, {
      ...(payload.archivePath ? { archivePath: payload.archivePath } : {}),
      fromLock: payload.fromLock,
      ...(payload.targetLibraryDir ? { targetLibraryDir: payload.targetLibraryDir } : {}),
      ...(payload.assetIds ? { assetIds: payload.assetIds } : {}),
      rebindHosts: payload.rebindHosts,
      ...(payload.rebindTargets ? { rebindTargets: payload.rebindTargets } : {}),
    });
  });

  router.register(
    "backup:executeRestore",
    IpcBackupExecuteRestoreRequestSchema,
    async (ctx, payload) => {
      return await executeRestore(ctx, {
        ...(payload.archivePath ? { archivePath: payload.archivePath } : {}),
        fromLock: payload.fromLock,
        ...(payload.targetLibraryDir ? { targetLibraryDir: payload.targetLibraryDir } : {}),
        ...(payload.assetIds ? { assetIds: payload.assetIds } : {}),
        rebindHosts: payload.rebindHosts,
        ...(payload.rebindTargets ? { rebindTargets: payload.rebindTargets } : {}),
        planDigest: payload.planDigest,
      });
    },
  );

  router.register("settings:getPreferences", EmptyPayloadSchema, (ctx) => {
    return getStudioPreferences(ctx);
  });

  router.register(
    "settings:updatePreferences",
    IpcSettingsUpdatePreferencesRequestSchema,
    (ctx, payload) => {
      const updated = updateStudioPreferences(ctx, {
        ...(payload.autoCheckIntervalHours !== undefined
          ? { autoCheckIntervalHours: payload.autoCheckIntervalHours }
          : {}),
        ...(payload.snapshotRetentionCount !== undefined
          ? { snapshotRetentionCount: payload.snapshotRetentionCount }
          : {}),
        ...(payload.reviewThresholdDays !== undefined
          ? { reviewThresholdDays: payload.reviewThresholdDays }
          : {}),
        ...(payload.externalEditorCommand !== undefined
          ? { externalEditorCommand: payload.externalEditorCommand }
          : {}),
      });
      hooks.onPreferencesUpdated?.();
      return updated;
    },
  );
}
