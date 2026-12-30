import {
  createNativeAsset,
  forkToAdaptedAsset,
  listStableSnapshots,
  publishStableSnapshot,
  type StudioEngineContext,
} from "@skill-studio/engine";
import {
  AssetIdSchema,
  type NativeTemplateId,
  NativeTemplateIdSchema,
  SkillNameSchema,
  StudioError,
} from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, GlobalCliFlags } from "../runner.js";

export function handleAssetCreateSubcommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): CliCommandResult {
  const rawName = args[0];
  if (!rawName || rawName.startsWith("-")) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "用法: skill-studio asset create <skill-name> [--kind <native|composite>] [--mode <handwritten|visual>] [--description <text>] [--dry-run]",
    );
  }
  const skillName = SkillNameSchema.parse(rawName);
  let kind: "native" | "composite" = "native";
  let authoringMode: "handwritten" | "visual" = "handwritten";
  let description: string | undefined;
  let templateId: NativeTemplateId | undefined;

  for (let i = 1; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;
    if (token === "--template") {
      const next = args[++i];
      if (!next) {
        throw new StudioError(
          "INVALID_ARGUMENT",
          "`--template` 仅支持 guidance（纯说明指导型）、scaffold（项目模板型）或 automation（带自动化脚本型）",
        );
      }
      templateId = NativeTemplateIdSchema.parse(next);
      continue;
    }
    if (token.startsWith("--template=")) {
      templateId = NativeTemplateIdSchema.parse(token.slice("--template=".length));
      continue;
    }
    if (token === "--kind") {
      const next = args[++i];
      if (next !== "native" && next !== "composite") {
        throw new StudioError("INVALID_ARGUMENT", "`--kind` 仅支持 native 或 composite");
      }
      kind = next;
      continue;
    }
    if (token.startsWith("--kind=")) {
      const val = token.slice("--kind=".length);
      if (val !== "native" && val !== "composite") {
        throw new StudioError("INVALID_ARGUMENT", "`--kind` 仅支持 native 或 composite");
      }
      kind = val;
      continue;
    }
    if (token === "--mode") {
      const next = args[++i];
      if (next !== "handwritten" && next !== "visual") {
        throw new StudioError("INVALID_ARGUMENT", "`--mode` 仅支持 handwritten 或 visual");
      }
      authoringMode = next;
      continue;
    }
    if (token.startsWith("--mode=")) {
      const val = token.slice("--mode=".length);
      if (val !== "handwritten" && val !== "visual") {
        throw new StudioError("INVALID_ARGUMENT", "`--mode` 仅支持 handwritten 或 visual");
      }
      authoringMode = val;
      continue;
    }
    if (token === "--description") {
      const next = args[++i];
      if (next === undefined) {
        throw new StudioError("INVALID_ARGUMENT", "`--description` 缺少描述文本");
      }
      description = next;
      continue;
    }
    if (token.startsWith("--description=")) {
      description = token.slice("--description=".length);
      continue;
    }
    throw new StudioError("INVALID_ARGUMENT", `asset create 不支持参数: "${token}"`);
  }

  const res = createNativeAsset(ctx, {
    skillName,
    kind,
    authoringMode,
    ...(description !== undefined ? { description } : {}),
    ...(templateId !== undefined ? { templateId } : {}),
  });

  return {
    command: "asset create",
    data: res,
    humanText: flags.dryRun
      ? `新建个人技能预览：${res.asset.skillName}（保存位置：${res.asset.sourceRef}）`
      : `已新建个人技能：${res.asset.skillName}（保存位置：${res.asset.sourceRef}）`,
  };
}

export function handleAssetForkSubcommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): CliCommandResult {
  const rawId = args[0];
  if (!rawId || rawId.startsWith("-")) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "用法: skill-studio asset fork <asset-id> [--name <skill-name>] [--dry-run]",
    );
  }
  const assetId = AssetIdSchema.parse(rawId);
  let targetName: string | undefined;

  for (let i = 1; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;
    if (token === "--name") {
      const next = args[++i];
      if (!next) {
        throw new StudioError("INVALID_ARGUMENT", "`--name` 缺少目标 Skill 名称");
      }
      targetName = SkillNameSchema.parse(next);
      continue;
    }
    if (token.startsWith("--name=")) {
      targetName = SkillNameSchema.parse(token.slice("--name=".length));
      continue;
    }
    throw new StudioError("INVALID_ARGUMENT", `asset fork 不支持参数: "${token}"`);
  }

  const res = forkToAdaptedAsset(ctx, {
    assetId,
    ...(targetName ? { skillName: targetName } : {}),
  });

  return {
    command: "asset fork",
    data: res,
    humanText: flags.dryRun
      ? `派生本地改编副本预览: ${res.asset.skillName} (${res.asset.assetId}) -> ${res.asset.sourceRef}`
      : `已派生本地改编副本: ${res.asset.skillName} (${res.asset.assetId}) -> ${res.asset.sourceRef}`,
  };
}

export function handleSnapshotCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): CliCommandResult {
  const sub = args[0];

  if (sub === "publish") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-")) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio snapshot publish <asset-id> [--label <ver>] [--note <text>] [--dry-run]",
      );
    }
    const assetId = AssetIdSchema.parse(rawId);
    let versionLabel: string | undefined;
    let note: string | undefined;
    let allowCompatWarnings: boolean | undefined;

    for (let i = 2; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--allow-compat-warnings") {
        allowCompatWarnings = true;
        continue;
      }
      if (token === "--strict-warnings") {
        allowCompatWarnings = false;
        continue;
      }
      if (token === "--label") {
        const next = args[++i];
        if (!next) {
          throw new StudioError("INVALID_ARGUMENT", "`--label` 缺少版本标签参数");
        }
        versionLabel = next;
        continue;
      }
      if (token.startsWith("--label=")) {
        versionLabel = token.slice("--label=".length);
        continue;
      }
      if (token === "--note") {
        const next = args[++i];
        if (next === undefined) {
          throw new StudioError("INVALID_ARGUMENT", "`--note` 缺少发布说明参数");
        }
        note = next;
        continue;
      }
      if (token.startsWith("--note=")) {
        note = token.slice("--note=".length);
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `snapshot publish 不支持参数: "${token}"`);
    }

    const res = publishStableSnapshot(ctx, {
      assetId,
      ...(versionLabel !== undefined ? { versionLabel } : {}),
      ...(note !== undefined ? { note } : {}),
      ...(allowCompatWarnings !== undefined ? { allowCompatWarnings } : {}),
    });

    return {
      command: "snapshot publish",
      data: res,
      humanText: flags.dryRun
        ? `保存正式版预览：${res.asset.skillName} ${res.snapshot.versionLabel}`
        : `已将当前草稿保存为正式版：${res.asset.skillName} ${res.snapshot.versionLabel}`,
    };
  }

  if (sub === "list") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-")) {
      throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio snapshot list <asset-id>");
    }
    if (args.length > 2) {
      throw new StudioError("INVALID_ARGUMENT", `snapshot list 不支持参数: "${args[2] ?? ""}"`);
    }
    const assetId = AssetIdSchema.parse(rawId);
    const res = listStableSnapshots(ctx, { assetId });

    const table = formatHumanTable(
      ["SNAPSHOT_ID", "LABEL", "ACTIVE", "TREE_SHA256", "PUBLISHED_AT", "PROTECTION"],
      res.snapshots.map((item) => [
        item.snapshot.snapshotId,
        item.snapshot.versionLabel,
        item.isActive ? "yes" : "no",
        item.snapshot.treeSha256.slice(0, 12),
        item.snapshot.publishedAt,
        item.protectedReason ?? "prunable",
      ]),
    );

    return {
      command: "snapshot list",
      data: res,
      humanText: `稳定快照列表 (${res.skillName}, 当前生效: ${res.activeStableSnapshotId ?? "未发布"}):\n${table}`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 snapshot 子命令: "${sub ?? ""}"（支持 publish | list）`,
  );
}
