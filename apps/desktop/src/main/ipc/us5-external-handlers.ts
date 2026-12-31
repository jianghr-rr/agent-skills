import {
  checkExternalUpstreamReadonly,
  executeAdopt,
  importExternalCopy,
  inspectExternalProvenance,
  listExternalInstallations,
  planAdopt,
  removeBrokenExternalSymlinks,
  removeExternalInstallation,
} from "@skill-studio/engine";
import {
  IpcExternalCheckUpstreamReadonlyRequestSchema,
  IpcExternalExecuteAdoptRequestSchema,
  IpcExternalImportCopyRequestSchema,
  IpcExternalInspectProvenanceRequestSchema,
  IpcExternalListRequestSchema,
  IpcExternalPlanAdoptRequestSchema,
  IpcExternalRemoveBrokenSymlinksRequestSchema,
  IpcExternalRemoveInstallationRequestSchema,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

/**
 * Register all User Story 5 IPC handlers (external installation provenance listing/inspection,
 * authorized read-only upstream check, lossless import copy and two-step rollbackable adopt).
 */
export function registerUs5ExternalHandlers(router: StudioIpcRouter): void {
  router.register("external:list", IpcExternalListRequestSchema, async (ctx, payload) => {
    return await listExternalInstallations(ctx, {
      ...(payload?.targets ? { targets: payload.targets } : {}),
      ...(payload?.allTargets !== undefined ? { allTargets: payload.allTargets } : {}),
      ...(payload?.projectDirs ? { projectDirs: payload.projectDirs } : {}),
    });
  });

  router.register(
    "external:inspectProvenance",
    IpcExternalInspectProvenanceRequestSchema,
    async (ctx, payload) => {
      return await inspectExternalProvenance(ctx, { installPath: payload.installPath });
    },
  );

  router.register(
    "external:checkUpstreamReadonly",
    IpcExternalCheckUpstreamReadonlyRequestSchema,
    async (ctx, payload) => {
      return await checkExternalUpstreamReadonly(ctx, { installPath: payload.installPath });
    },
  );

  router.register("external:importCopy", IpcExternalImportCopyRequestSchema, async (ctx, p) => {
    return await importExternalCopy(ctx, {
      installPath: p.installPath,
      ...(p.skillName ? { skillName: p.skillName } : {}),
      acknowledgeSecurityRisks: p.acknowledgeSecurityRisks,
    });
  });

  router.register("external:planAdopt", IpcExternalPlanAdoptRequestSchema, async (ctx, p) => {
    return await planAdopt(ctx, {
      installPath: p.installPath,
      acknowledgeSecurityRisks: p.acknowledgeSecurityRisks,
    });
  });

  router.register("external:executeAdopt", IpcExternalExecuteAdoptRequestSchema, async (ctx, p) => {
    return await executeAdopt(ctx, {
      installPath: p.installPath,
      acknowledgeSecurityRisks: p.acknowledgeSecurityRisks,
      planDigest: p.planDigest,
    });
  });

  router.register(
    "external:removeBrokenSymlinks",
    IpcExternalRemoveBrokenSymlinksRequestSchema,
    async (ctx, payload) => {
      return removeBrokenExternalSymlinks(ctx, {
        installPaths: payload.installPaths,
      });
    },
  );

  router.register(
    "external:removeInstallation",
    IpcExternalRemoveInstallationRequestSchema,
    async (ctx, payload) => {
      return removeExternalInstallation(ctx, {
        installPath: payload.installPath,
      });
    },
  );
}
