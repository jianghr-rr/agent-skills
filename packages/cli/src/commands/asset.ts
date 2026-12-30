import {
  archiveAsset,
  executeRemoveAsset,
  listLibraryAssets,
  listPeriodicReviewQueue,
  markAssetReviewed,
  planRemoveAsset,
  type StudioEngineContext,
  unarchiveAsset,
  updatePersonalMetadata,
} from "@skill-studio/engine";
import { AssetIdSchema, type AssetKind, AssetKindSchema, StudioError } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, GlobalCliFlags } from "../runner.js";
import { handleAssetCreateSubcommand, handleAssetForkSubcommand } from "./snapshot.js";

export function handleAssetCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): CliCommandResult {
  const sub = args[0];

  if (sub === "create") {
    return handleAssetCreateSubcommand(ctx, args.slice(1), flags);
  }
  if (sub === "fork") {
    return handleAssetForkSubcommand(ctx, args.slice(1), flags);
  }

  if (!sub || sub === "list") {
    let kind: AssetKind | undefined;
    let search: string | undefined;
    let category: string | undefined;
    let includeArchived = false;

    const startIdx = sub === "list" ? 1 : 0;
    for (let i = startIdx; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--include-archived") {
        includeArchived = true;
        continue;
      }
      if (token === "--kind") {
        const next = args[i + 1];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--kind` 缺少资产类型参数");
        kind = AssetKindSchema.parse(next);
        i++;
        continue;
      }
      if (token.startsWith("--kind=")) {
        kind = AssetKindSchema.parse(token.slice("--kind=".length));
        continue;
      }
      if (token === "--search") {
        const next = args[i + 1];
        if (next === undefined) throw new StudioError("INVALID_ARGUMENT", "`--search` 缺少检索词");
        search = next;
        i++;
        continue;
      }
      if (token.startsWith("--search=")) {
        search = token.slice("--search=".length);
        continue;
      }
      if (token === "--category") {
        const next = args[i + 1];
        if (next === undefined)
          throw new StudioError("INVALID_ARGUMENT", "`--category` 缺少分类名称");
        category = next;
        i++;
        continue;
      }
      if (token.startsWith("--category=")) {
        category = token.slice("--category=".length);
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `asset list 不支持参数: "${token}"`);
    }

    const assets = listLibraryAssets(ctx, {
      ...(kind ? { kind } : {}),
      ...(search !== undefined ? { search } : {}),
      ...(category !== undefined ? { category } : {}),
      includeArchived,
    });

    const table = formatHumanTable(
      ["ASSET_ID", "SKILL_NAME", "KIND", "ZH_NAME", "CATEGORY", "TAGS", "ARCHIVED"],
      assets.map(({ asset, personalMeta }) => [
        asset.assetId,
        asset.skillName,
        asset.kind,
        personalMeta.zhName ?? "-",
        personalMeta.category ?? "-",
        personalMeta.tags.join(",") || "-",
        personalMeta.isArchived ? "yes" : "no",
      ]),
    );

    return {
      command: "asset list",
      data: { assets },
      humanText: table,
    };
  }

  if (sub === "meta") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-")) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio asset meta <asset-id> [--zh-name <str>] ...",
      );
    }
    const assetId = AssetIdSchema.parse(rawId);

    let zhName: string | undefined;
    let purposeSummary: string | undefined;
    let category: string | undefined;
    let notesMarkdown: string | undefined;
    const tags: string[] = [];
    let hasTagFlag = false;

    for (let i = 2; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--zh-name") {
        zhName = args[++i];
        if (zhName === undefined)
          throw new StudioError("INVALID_ARGUMENT", "`--zh-name` 缺少参数值");
        continue;
      }
      if (token === "--purpose") {
        purposeSummary = args[++i];
        if (purposeSummary === undefined)
          throw new StudioError("INVALID_ARGUMENT", "`--purpose` 缺少参数值");
        continue;
      }
      if (token === "--category") {
        category = args[++i];
        if (category === undefined)
          throw new StudioError("INVALID_ARGUMENT", "`--category` 缺少参数值");
        continue;
      }
      if (token === "--tag") {
        const tagVal = args[++i];
        if (tagVal === undefined) throw new StudioError("INVALID_ARGUMENT", "`--tag` 缺少标签值");
        hasTagFlag = true;
        tags.push(tagVal);
        continue;
      }
      if (token === "--notes") {
        notesMarkdown = args[++i];
        if (notesMarkdown === undefined)
          throw new StudioError("INVALID_ARGUMENT", "`--notes` 缺少备注值");
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `asset meta 不支持参数: "${token}"`);
    }

    const personalMeta = updatePersonalMetadata(ctx, {
      assetId,
      ...(zhName !== undefined ? { zhName } : {}),
      ...(purposeSummary !== undefined ? { purposeSummary } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(hasTagFlag ? { tags } : {}),
      ...(notesMarkdown !== undefined ? { notesMarkdown } : {}),
    });

    return {
      command: "asset meta",
      data: { personalMeta },
      humanText: `已更新资产 ${assetId} 个人知识元数据（中文名: ${personalMeta.zhName ?? "-"}）`,
    };
  }

  if (sub === "review") {
    let markAssetIdRaw: string | undefined;
    let thresholdDays: number | undefined;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--mark-reviewed") {
        markAssetIdRaw = args[++i];
        if (!markAssetIdRaw)
          throw new StudioError("INVALID_ARGUMENT", "`--mark-reviewed` 缺少 assetId");
        continue;
      }
      if (token === "--threshold-days") {
        const rawDays = args[++i];
        if (rawDays === undefined || rawDays.trim().length === 0) {
          throw new StudioError("INVALID_ARGUMENT", "`--threshold-days` 必须为非负整数");
        }
        const parsed = Number(rawDays);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new StudioError("INVALID_ARGUMENT", "`--threshold-days` 必须为非负整数");
        }
        thresholdDays = parsed;
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `asset review 不支持参数: "${token}"`);
    }

    if (markAssetIdRaw) {
      const assetId = AssetIdSchema.parse(markAssetIdRaw);
      const record = markAssetReviewed(ctx, { assetId });
      return {
        command: "asset review",
        data: { reviewRecord: record },
        humanText: `已标记资产 ${assetId} 为已复核 (${record.lastReviewedAt ?? ""})`,
      };
    }

    const items = listPeriodicReviewQueue(ctx, {
      ...(thresholdDays !== undefined ? { thresholdDays } : {}),
    });
    const table = formatHumanTable(
      ["ASSET_ID", "SKILL_NAME", "ZH_NAME", "IDLE_DAYS", "INVOCATION_STATE", "REASONS"],
      items.map((item) => [
        item.assetId,
        item.skillName,
        item.zhName ?? "-",
        String(item.daysSinceLastActivity),
        item.verifiedInvocationState,
        item.reviewReasons.join(","),
      ]),
    );

    return {
      command: "asset review",
      data: { items },
      humanText: `定期回顾清单（共 ${items.length} 项待复核）：\n${table}`,
    };
  }

  if (sub === "archive") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-")) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio asset archive <asset-id> [--disable]",
      );
    }
    const assetId = AssetIdSchema.parse(rawId);
    let disableEnablements = false;
    for (const token of args.slice(2)) {
      if (token === "--disable") {
        disableEnablements = true;
      } else {
        throw new StudioError("INVALID_ARGUMENT", `asset archive 不支持参数: "${token}"`);
      }
    }

    const res = archiveAsset(ctx, { assetId, disableEnablements });
    return {
      command: "asset archive",
      data: res,
      humanText: `已归档资产 ${assetId}（同时停用宿主链接数: ${res.disabledPaths.length}）`,
    };
  }

  if (sub === "unarchive") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-")) {
      throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio asset unarchive <asset-id>");
    }
    if (args.length > 2) {
      throw new StudioError("INVALID_ARGUMENT", `asset unarchive 不支持参数: "${args[2] ?? ""}"`);
    }
    const assetId = AssetIdSchema.parse(rawId);
    const res = unarchiveAsset(ctx, { assetId });
    return {
      command: "asset unarchive",
      data: res,
      humanText: `已恢复资产 ${assetId} 至日常维护视图`,
    };
  }

  if (sub === "remove") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-")) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio asset remove <asset-id> [--dry-run]",
      );
    }
    if (args.length > 2) {
      throw new StudioError("INVALID_ARGUMENT", `asset remove 不支持参数: "${args[2] ?? ""}"`);
    }
    const assetId = AssetIdSchema.parse(rawId);
    const plan = planRemoveAsset(ctx, { assetId });
    const res = executeRemoveAsset(ctx, { assetId, planDigest: plan.planDigest });
    return {
      command: "asset remove",
      data: res,
      humanText: flags.dryRun
        ? `资产移除预览通过: ${plan.skillName} (${assetId})`
        : `已移除受管资产: ${plan.skillName} (${assetId})`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 asset 子命令: "${sub}"（支持 list | meta | review | archive | unarchive | remove | create | fork）`,
  );
}
