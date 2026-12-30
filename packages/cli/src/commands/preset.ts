import path from "node:path";
import {
  deletePreset,
  executePresetEnablement,
  listPresets,
  planPresetEnablement,
  type StudioEngineContext,
  savePreset,
} from "@skill-studio/engine";
import {
  type AssetId,
  AssetIdSchema,
  HostIdSchema,
  HostScopeSchema,
  type PresetId,
  PresetIdSchema,
  STUDIO_HOST_IDS,
  StudioError,
  type StudioHostId,
  type StudioHostScope,
} from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

function resolvePresetIdOrName(ctx: StudioEngineContext, rawIdOrName: string): PresetId {
  const parsedId = PresetIdSchema.safeParse(rawIdOrName);
  if (parsedId.success) {
    return parsedId.data;
  }
  const normalized = rawIdOrName.trim().toLowerCase();
  const matched = listPresets(ctx).find((p) => p.name.trim().toLowerCase() === normalized);
  if (matched) {
    return matched.presetId;
  }
  throw new StudioError("NOT_FOUND", `未找到名为或编号为 "${rawIdOrName}" 的常用技能组合`);
}

export function handlePresetCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  const sub = args[0];
  const cwd = execEnv.cwd ?? process.cwd();

  if (!sub || sub === "list") {
    const presets = listPresets(ctx);
    const table = formatHumanTable(
      ["组合名称", "包含技能数", "技能清单", "组合ID"],
      presets.map((p) => [
        p.name,
        String(p.items.length),
        p.items.map((i) => i.skillName).join(", "),
        p.presetId,
      ]),
    );
    return {
      command: "preset list",
      data: { presets },
      humanText:
        presets.length === 0
          ? "当前技能库还没有保存任何常用组合。"
          : `常用技能组合（共 ${presets.length} 组）：\n${table}`,
    };
  }

  if (sub === "save") {
    let rawId: string | undefined;
    let name: string | undefined;
    let description: string | undefined;
    const assetIds: AssetId[] = [];

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--id") {
        rawId = args[++i];
        continue;
      }
      if (token.startsWith("--id=")) {
        rawId = token.slice("--id=".length);
        continue;
      }
      if (token === "--name") {
        name = args[++i];
        continue;
      }
      if (token.startsWith("--name=")) {
        name = token.slice("--name=".length);
        continue;
      }
      if (token === "--description") {
        description = args[++i];
        continue;
      }
      if (token.startsWith("--description=")) {
        description = token.slice("--description=".length);
        continue;
      }
      if (token === "--assets") {
        const next = args[++i];
        if (!next) {
          throw new StudioError("INVALID_ARGUMENT", "`--assets` 必须提供逗号分隔的技能 ID 列表");
        }
        for (const part of next
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          assetIds.push(AssetIdSchema.parse(part));
        }
        continue;
      }
      if (token.startsWith("--assets=")) {
        for (const part of token
          .slice("--assets=".length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          assetIds.push(AssetIdSchema.parse(part));
        }
        continue;
      }
      if (!token.startsWith("-") && !name) {
        name = token;
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `preset save 不支持参数: "${token}"`);
    }

    if (!name || assetIds.length === 0) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio preset save --name <组合名称> --assets <ast_1,ast_2,...> [--id <prs_id>] [--description <说明>]",
      );
    }

    const res = savePreset(ctx, {
      ...(rawId ? { presetId: PresetIdSchema.parse(rawId) } : {}),
      name,
      ...(description !== undefined ? { description } : {}),
      assetIds,
    });

    return {
      command: "preset save",
      data: res,
      humanText: flags.dryRun
        ? `保存常用组合预览：“${res.preset.name}”（包含 ${res.preset.items.length} 项技能）`
        : `已保存常用组合：“${res.preset.name}”（包含 ${res.preset.items.map((i) => i.skillName).join("、")}）`,
    };
  }

  if (sub === "delete") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-") || args.length > 2) {
      throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio preset delete <组合名称或ID>");
    }
    const presetId = resolvePresetIdOrName(ctx, rawId);
    const res = deletePreset(ctx, { presetId });
    return {
      command: "preset delete",
      data: res,
      humanText: flags.dryRun
        ? `删除常用组合预览 (${presetId})`
        : `已删除常用组合（已开启到工具或项目中的技能保持不变）`,
    };
  }

  if (sub === "enable" || sub === "disable") {
    const action = sub;
    let rawPresetId: string | undefined;
    const targets: StudioHostId[] = [];
    let allTargets = false;
    let explicitScope: StudioHostScope | undefined;
    let projectDir: string | undefined;
    let allowSwitchConflict = false;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--all-targets") {
        allTargets = true;
        continue;
      }
      if ((token === "--switch-conflict" || token === "--switch") && action === "enable") {
        allowSwitchConflict = true;
        continue;
      }
      if (token === "--target") {
        const next = args[++i];
        if (!next || next.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--target` 必须指定目标 AI 工具列表");
        }
        for (const part of next
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          targets.push(HostIdSchema.parse(part));
        }
        continue;
      }
      if (token.startsWith("--target=")) {
        for (const part of token
          .slice("--target=".length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          targets.push(HostIdSchema.parse(part));
        }
        continue;
      }
      if (token === "--scope") {
        const next = args[++i];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--scope` 必须为 global 或 project");
        explicitScope = HostScopeSchema.parse(next);
        continue;
      }
      if (token.startsWith("--scope=")) {
        explicitScope = HostScopeSchema.parse(token.slice("--scope=".length));
        continue;
      }
      if (token === "--project") {
        const next = args[++i];
        if (!next || next.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--project` 必须指定目标项目目录");
        }
        projectDir = path.resolve(cwd, next);
        continue;
      }
      if (token.startsWith("--project=")) {
        projectDir = path.resolve(cwd, token.slice("--project=".length));
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `preset ${action} 不支持参数: "${token}"`);
      }
      if (!rawPresetId) {
        rawPresetId = token;
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `preset ${action} 仅接受单个组合 ID: "${token}"`);
    }

    if (!rawPresetId) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        `用法: skill-studio preset ${action} <preset-id> [--target <hosts> | --all-targets] [--scope <global|project>] [--project <dir>]`,
      );
    }

    const presetId = resolvePresetIdOrName(ctx, rawPresetId);
    const effectiveTargets: readonly StudioHostId[] = allTargets ? STUDIO_HOST_IDS : targets;
    if (effectiveTargets.length === 0) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        `请通过 --target 或 --all-targets 指定目标 AI 工具`,
      );
    }
    const scope: StudioHostScope = explicitScope ?? (projectDir ? "project" : "global");

    const plan = planPresetEnablement(ctx, {
      action,
      presetId,
      targets: effectiveTargets,
      scope,
      ...(projectDir ? { projectDir } : {}),
      allowSwitchConflict,
    });

    const result = executePresetEnablement(ctx, {
      action,
      presetId,
      targets: effectiveTargets,
      scope,
      ...(projectDir ? { projectDir } : {}),
      allowSwitchConflict,
      planDigest: plan.planDigest,
    });

    const opLabel = (op: string): string => {
      if (op === "create-symlink") return "新开启";
      if (op === "switch-managed-symlink") return "切换为本组合版本";
      if (op === "remove-symlink") return "关闭使用";
      if (op === "noop-already-enabled") return "已开启（无需改动）";
      if (op === "noop-not-enabled") return "原本未开启（无需改动）";
      return "存在冲突";
    };

    const table = formatHumanTable(
      ["技能名称", "适用工具", "动作", "目录位置"],
      plan.items.map((item) => [
        item.targetSkillName ?? path.basename(item.installPath),
        item.sharedHosts.length > 1
          ? `${item.sharedHosts.join("+")}（共用目录）`
          : item.primaryHostId,
        opLabel(item.operation),
        item.installPath,
      ]),
    );

    return {
      command: `preset ${action}`,
      data: result,
      warnings: plan.warnings,
      humanText: flags.dryRun
        ? `常用组合“${plan.presetName}”${action === "enable" ? "增量开启" : "批量关闭"}预览（不影响其他未在组合内的技能）：\n${table}`
        : `已完成常用组合“${plan.presetName}”${action === "enable" ? "增量开启" : "批量关闭"}（共更新 ${result.changedInstallPaths.length} 处）：\n${table}`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 preset 子命令: "${sub}"（支持 list | save | delete | enable | disable）`,
  );
}
