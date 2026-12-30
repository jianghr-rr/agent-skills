import type { StudioEngineContext } from "@skill-studio/engine";
import {
  IPC_CHANNELS,
  type IpcChannel,
  type IpcEnvelopeResponse,
  StudioError,
  toStudioError,
} from "@skill-studio/shared";
import type { z } from "zod";

export interface ElectronIpcMainLike {
  removeHandler(channel: string): void;
  handle(
    channel: string,
    listener: (event: unknown, rawPayload: unknown) => Promise<unknown> | unknown,
  ): void;
}

export type ValidatedIpcHandler<TReq = unknown, TRes = unknown> = (
  ctx: StudioEngineContext,
  payload: TReq,
) => Promise<TRes> | TRes;

interface RegisteredRoute {
  readonly schema: z.ZodTypeAny;
  readonly handler: ValidatedIpcHandler<unknown, unknown>;
}

const VALID_CHANNEL_SET = new Set<string>(IPC_CHANNELS);

/**
 * Zod-validated IPC Router ensuring all renderer -> main requests are strictly validated
 * before touching @skill-studio/engine.
 */
export class StudioIpcRouter {
  private readonly routes = new Map<IpcChannel, RegisteredRoute>();
  private readonly getContext: () => StudioEngineContext;

  constructor(getContext: () => StudioEngineContext) {
    this.getContext = getContext;
  }

  register<TSchema extends z.ZodTypeAny, TRes>(
    channel: IpcChannel,
    schema: TSchema,
    handler: ValidatedIpcHandler<z.infer<TSchema>, TRes>,
  ): void {
    if (!VALID_CHANNEL_SET.has(channel)) {
      throw new StudioError("INVALID_ARGUMENT", `尝试注册未知 IPC 通道: "${channel}"`);
    }
    this.routes.set(channel, {
      schema,
      handler: handler as ValidatedIpcHandler<unknown, unknown>,
    });
  }

  async dispatch<TRes = unknown>(
    channel: IpcChannel,
    rawPayload?: unknown,
  ): Promise<IpcEnvelopeResponse<TRes>> {
    try {
      if (!VALID_CHANNEL_SET.has(channel)) {
        throw new StudioError("INVALID_ARGUMENT", `非法 IPC 通道请求: "${String(channel)}"`);
      }
      const route = this.routes.get(channel);
      if (!route) {
        throw new StudioError("NOT_FOUND", `IPC 通道尚未挂载处理器: "${channel}"`);
      }
      const parsedPayload = route.schema.parse(rawPayload);
      const ctx = this.getContext();
      // Wait asynchronously if another process (e.g. CLI) holds the write lock, so engine calls
      // that take the lock synchronously do not freeze the Electron main-process event loop.
      await ctx.waitForWriteLockAvailability();
      const data = (await route.handler(ctx, parsedPayload)) as TRes;
      return { ok: true, data };
    } catch (error) {
      const studioErr = toStudioError(error);
      return {
        ok: false,
        error: studioErr.toPayload(),
      };
    }
  }

  bindToElectronIpcMain(ipcMain: ElectronIpcMainLike): void {
    for (const channel of IPC_CHANNELS) {
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, async (_event, rawPayload: unknown) => {
        return await this.dispatch(channel, rawPayload);
      });
    }
  }
}
