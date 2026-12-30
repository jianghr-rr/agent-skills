import { installAssistantSkillToLibrary, type StudioEngineContext } from "@skill-studio/engine";
import { StudioError } from "@skill-studio/shared";
import type { CliCommandResult, GlobalCliFlags } from "../runner.js";

export function handleAssistantCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): CliCommandResult {
  const sub = args[0] ?? "install";
  if (sub !== "install" || args.length > 1) {
    throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio assistant install [--dry-run]");
  }

  const res = installAssistantSkillToLibrary(ctx);
  return {
    command: "assistant install",
    data: res,
    humanText: flags.dryRun
      ? `“技能管家助手 (${res.asset.skillName})”添加预览：将写入我的技能库并生成正式版（不会自动改动各 AI 工具开关）`
      : `已将内置“技能管家助手 (${res.asset.skillName})”${res.updated ? "更新" : "添加"}到我的技能库，可在“应用工具”中按需开启到常用的 AI 工具`,
  };
}
