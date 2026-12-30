import type { IpcChannel, IpcEnvelopeResponse } from "@skill-studio/shared";
import { IPC_CHANNELS } from "@skill-studio/shared/ipc-channels";
import { contextBridge, ipcRenderer } from "electron";
import type { SkillStudioBridge } from "./bridge.js";

const ALLOWED_CHANNELS = new Set<string>(IPC_CHANNELS);

const bridge: SkillStudioBridge = {
  async invoke<TData = unknown>(
    channel: IpcChannel,
    payload?: unknown,
  ): Promise<IpcEnvelopeResponse<TData>> {
    if (!ALLOWED_CHANNELS.has(channel)) {
      return {
        ok: false,
        error: {
          code: "INVALID_ARGUMENT",
          message: `未授权的 IPC 通道: "${String(channel)}"`,
          exitCode: 1,
        },
      };
    }
    return (await ipcRenderer.invoke(channel, payload)) as IpcEnvelopeResponse<TData>;
  },
};

contextBridge.exposeInMainWorld("skillStudio", Object.freeze(bridge));
