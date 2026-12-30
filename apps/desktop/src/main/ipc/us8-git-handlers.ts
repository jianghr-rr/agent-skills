import {
  commitSelectedFiles,
  getGitFileDiff,
  getGitStatus,
  pullLibrary,
  pushLibrary,
} from "@skill-studio/engine";
import {
  IpcGitCommitSelectedRequestSchema,
  IpcGitGetFileDiffRequestSchema,
  IpcGitGetStatusRequestSchema,
  IpcGitPullRequestSchema,
  IpcGitPushRequestSchema,
} from "@skill-studio/shared";
import type { StudioIpcRouter } from "../ipc-router.js";

/**
 * Register all User Story 8 IPC handlers (optional controlled Git sync helper:
 * non-Git graceful status, single-file diff, selective file commit, pull/push & merge conflict halt).
 */
export function registerUs8GitHandlers(router: StudioIpcRouter): void {
  router.register("git:getStatus", IpcGitGetStatusRequestSchema, async (ctx, payload) => {
    return await getGitStatus(ctx, {
      fetchRemote: payload?.fetchRemote ?? false,
    });
  });

  router.register("git:getFileDiff", IpcGitGetFileDiffRequestSchema, async (ctx, payload) => {
    return await getGitFileDiff(ctx, payload?.filePath ? { filePath: payload.filePath } : {});
  });

  router.register("git:commitSelected", IpcGitCommitSelectedRequestSchema, async (ctx, payload) => {
    return await commitSelectedFiles(ctx, {
      files: payload.files,
      message: payload.message,
      planDigest: payload.planDigest,
    });
  });

  router.register("git:pull", IpcGitPullRequestSchema, async (ctx, payload) => {
    return await pullLibrary(ctx, {
      remote: payload?.remote ?? "origin",
      ...(payload?.branch ? { branch: payload.branch } : {}),
    });
  });

  router.register("git:push", IpcGitPushRequestSchema, async (ctx, payload) => {
    return await pushLibrary(ctx, {
      remote: payload.remote,
      ...(payload.branch ? { branch: payload.branch } : {}),
      planDigest: payload.planDigest,
    });
  });
}
