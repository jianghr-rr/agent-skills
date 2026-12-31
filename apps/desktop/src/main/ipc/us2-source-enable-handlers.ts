import {
  addSource,
  clearKeychainGitHubToken,
  executeCollect,
  executeEnablement,
  executeProjectSpecKitSetup,
  getGitHubAuthStatus,
  getHostEnablementMatrix,
  inspectProjectSpecKit,
  inspectSourceLocator,
  listRegisteredProjects,
  listSourceDiscoveries,
  listSources,
  planCollect,
  planEnablement,
  planProjectSpecKitSetup,
  refreshSourceDiscoveries,
  registerProject,
  removeSource,
  saveKeychainGitHubToken,
  setSourceFollowedWithDiscovery,
  unregisterProject,
} from "@skill-studio/engine";
import {
  EmptyPayloadSchema,
  IpcAuthSaveKeychainTokenRequestSchema,
  IpcCollectExecuteRequestSchema,
  IpcCollectPlanRequestSchema,
  IpcEnablementExecuteRequestSchema,
  IpcEnablementPlanRequestSchema,
  IpcProjectExecuteSpecKitSetupRequestSchema,
  IpcProjectInspectSpecKitRequestSchema,
  IpcProjectPlanSpecKitSetupRequestSchema,
  IpcProjectRegisterRequestSchema,
  IpcProjectUnregisterRequestSchema,
  IpcSourceAddRequestSchema,
  IpcSourceInspectLocatorRequestSchema,
  IpcSourceListDiscoveriesRequestSchema,
  IpcSourceRefreshRequestSchema,
  IpcSourceRemoveRequestSchema,
  IpcSourceSetFollowedRequestSchema,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

/**
 * Register all User Story 2 IPC handlers (Sources add/follow/refresh/discoveries,
 * Zero-Disk Keychain GitHub Auth, Two-Step Selective Collect, Project Registration,
 * Host Enablement Matrix, and Two-Step Enablement / Atomic Same-Name Switch).
 */
export function registerUs2SourceEnableHandlers(router: StudioIpcRouter): void {
  router.register("source:list", EmptyPayloadSchema, (ctx) => {
    return listSources(ctx);
  });

  router.register(
    "source:inspectLocator",
    IpcSourceInspectLocatorRequestSchema,
    async (ctx, payload) => {
      return await inspectSourceLocator(ctx, {
        locator: payload.locator,
        ...(payload.defaultRef ? { defaultRef: payload.defaultRef } : {}),
        ...(payload.rootSubPath ? { rootSubPath: payload.rootSubPath } : {}),
      });
    },
  );

  router.register(
    "source:listDiscoveries",
    IpcSourceListDiscoveriesRequestSchema,
    (ctx, payload) => {
      return listSourceDiscoveries(ctx, {
        ...(payload?.includeCollected !== undefined
          ? { includeCollected: payload.includeCollected }
          : {}),
      });
    },
  );

  router.register("auth:getGitHubStatus", EmptyPayloadSchema, async (ctx) => {
    return await getGitHubAuthStatus(ctx);
  });

  router.register(
    "auth:saveKeychainToken",
    IpcAuthSaveKeychainTokenRequestSchema,
    async (ctx, p) => {
      return await saveKeychainGitHubToken(ctx, p.token);
    },
  );

  router.register("auth:clearKeychainToken", EmptyPayloadSchema, async (ctx) => {
    return await clearKeychainGitHubToken(ctx);
  });

  router.register("source:add", IpcSourceAddRequestSchema, async (ctx, payload) => {
    return await addSource(ctx, {
      locator: payload.locator,
      followed: payload.followed,
      ...(payload.defaultRef ? { defaultRef: payload.defaultRef } : {}),
      ...(payload.rootSubPath ? { rootSubPath: payload.rootSubPath } : {}),
    });
  });

  router.register("source:setFollowed", IpcSourceSetFollowedRequestSchema, async (ctx, payload) => {
    return await setSourceFollowedWithDiscovery(ctx, {
      sourceId: payload.sourceId,
      followed: payload.followed,
    });
  });

  router.register("source:remove", IpcSourceRemoveRequestSchema, (ctx, payload) => {
    return removeSource(ctx, { sourceId: payload.sourceId });
  });

  router.register("source:refresh", IpcSourceRefreshRequestSchema, async (ctx, payload) => {
    return await refreshSourceDiscoveries(ctx, {
      ...(payload?.sourceId ? { sourceId: payload.sourceId } : {}),
    });
  });

  router.register("collect:plan", IpcCollectPlanRequestSchema, async (ctx, payload) => {
    return await planCollect(ctx, {
      sourceIdOrLocator: payload.sourceIdOrLocator,
      skillNames: payload.skillNames,
      skillSubPaths: payload.skillSubPaths,
      acknowledgeSecurityRisks: payload.acknowledgeSecurityRisks,
    });
  });

  router.register("collect:execute", IpcCollectExecuteRequestSchema, async (ctx, payload) => {
    return await executeCollect(ctx, {
      sourceIdOrLocator: payload.sourceIdOrLocator,
      skillNames: payload.skillNames,
      skillSubPaths: payload.skillSubPaths,
      acknowledgeSecurityRisks: payload.acknowledgeSecurityRisks,
      planDigest: payload.planDigest,
    });
  });

  router.register("host:listMatrix", EmptyPayloadSchema, (ctx) => {
    return getHostEnablementMatrix(ctx);
  });

  router.register("project:list", EmptyPayloadSchema, (ctx) => {
    return listRegisteredProjects(ctx);
  });

  router.register("project:register", IpcProjectRegisterRequestSchema, (ctx, payload) => {
    return registerProject(ctx, {
      dir: payload.dir,
      ...(payload.name ? { name: payload.name } : {}),
    });
  });

  router.register("project:unregister", IpcProjectUnregisterRequestSchema, (ctx, payload) => {
    return unregisterProject(ctx, payload.idOrDir);
  });

  router.register(
    "project:inspectSpecKit",
    IpcProjectInspectSpecKitRequestSchema,
    (ctx, payload) => {
      return inspectProjectSpecKit(ctx, { projectDir: payload.projectDir });
    },
  );

  router.register(
    "project:planSpecKitSetup",
    IpcProjectPlanSpecKitSetupRequestSchema,
    (ctx, payload) => {
      return planProjectSpecKitSetup(ctx, {
        projectDir: payload.projectDir,
        includeClaude: payload.includeClaude,
      });
    },
  );

  router.register(
    "project:executeSpecKitSetup",
    IpcProjectExecuteSpecKitSetupRequestSchema,
    async (ctx, payload) => {
      return await executeProjectSpecKitSetup(ctx, {
        projectDir: payload.projectDir,
        includeClaude: payload.includeClaude,
        planDigest: payload.planDigest,
      });
    },
  );

  router.register("enablement:plan", IpcEnablementPlanRequestSchema, (ctx, payload) => {
    return planEnablement(ctx, {
      action: payload.action,
      assetId: payload.assetId,
      targets: payload.targets,
      scope: payload.scope,
      ...(payload.projectDir ? { projectDir: payload.projectDir } : {}),
      mode: payload.mode,
      allowSwitchConflict: payload.allowSwitchConflict,
    });
  });

  router.register("enablement:execute", IpcEnablementExecuteRequestSchema, (ctx, payload) => {
    return executeEnablement(ctx, {
      action: payload.action,
      assetId: payload.assetId,
      targets: payload.targets,
      scope: payload.scope,
      ...(payload.projectDir ? { projectDir: payload.projectDir } : {}),
      mode: payload.mode,
      allowSwitchConflict: payload.allowSwitchConflict,
      planDigest: payload.planDigest,
    });
  });
}
