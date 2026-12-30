import type { IpcChannel, IpcEnvelopeResponse } from "@skill-studio/shared";

export interface SkillStudioBridge {
  invoke<TData = unknown>(
    channel: IpcChannel,
    payload?: unknown,
  ): Promise<IpcEnvelopeResponse<TData>>;
}

declare global {
  interface Window {
    skillStudio: SkillStudioBridge;
  }
}
