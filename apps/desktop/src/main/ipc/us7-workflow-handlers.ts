import {
  bindWorkflowDependency,
  getWorkflowDocument,
  getWorkflowImpact,
  previewCompiledWorkflow,
  resolveWorkflowExternalConflict,
  saveWorkflowSpec,
  validateWorkflowDag,
} from "@skill-studio/engine";
import {
  IpcWorkflowBindDependencyRequestSchema,
  IpcWorkflowGetDependencyGraphRequestSchema,
  IpcWorkflowGetImpactRequestSchema,
  IpcWorkflowGetSpecRequestSchema,
  IpcWorkflowPreviewCompiledRequestSchema,
  IpcWorkflowResolveConflictRequestSchema,
  IpcWorkflowSaveSpecRequestSchema,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

/**
 * Register all User Story 7 IPC handlers (two-layer composite workflow authoring,
 * explicit local dependency binding, DAG validation, impact tree & external conflict resolution).
 */
export function registerUs7WorkflowHandlers(router: StudioIpcRouter): void {
  router.register("workflow:getSpec", IpcWorkflowGetSpecRequestSchema, (ctx, payload) => {
    return getWorkflowDocument(ctx, { assetId: payload.assetId });
  });

  router.register(
    "workflow:previewCompiled",
    IpcWorkflowPreviewCompiledRequestSchema,
    (ctx, payload) => {
      return previewCompiledWorkflow(ctx, {
        assetId: payload.assetId,
        ...(payload.spec ? { spec: payload.spec } : {}),
      });
    },
  );

  router.register(
    "workflow:getDependencyGraph",
    IpcWorkflowGetDependencyGraphRequestSchema,
    (ctx, payload) => {
      return validateWorkflowDag(ctx, { assetId: payload.assetId });
    },
  );

  router.register("workflow:getImpact", IpcWorkflowGetImpactRequestSchema, (ctx, payload) => {
    return getWorkflowImpact(ctx, { assetId: payload.assetId });
  });

  router.register("workflow:saveSpec", IpcWorkflowSaveSpecRequestSchema, (ctx, payload) => {
    return saveWorkflowSpec(ctx, {
      assetId: payload.assetId,
      ...(payload.spec ? { spec: payload.spec } : {}),
      ...(payload.handwrittenManifest ? { handwrittenManifest: payload.handwrittenManifest } : {}),
      compileSkillMd: payload.compileSkillMd,
    });
  });

  router.register(
    "workflow:bindDependency",
    IpcWorkflowBindDependencyRequestSchema,
    (ctx, payload) => {
      return bindWorkflowDependency(ctx, {
        workflowAssetId: payload.workflowAssetId,
        slotKey: payload.slotKey,
        targetAssetId: payload.targetAssetId,
      });
    },
  );

  router.register(
    "workflow:resolveExternalConflict",
    IpcWorkflowResolveConflictRequestSchema,
    (ctx, payload) => {
      return resolveWorkflowExternalConflict(ctx, {
        assetId: payload.assetId,
        resolution: payload.resolution,
        planDigest: payload.planDigest,
        ...(payload.spec ? { spec: payload.spec } : {}),
      });
    },
  );
}
