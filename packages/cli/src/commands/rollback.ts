import { executeRollback, planRollback, type StudioEngineContext } from "@skill-studio/engine";
import { AssetIdSchema, StudioError } from "@skill-studio/shared";
import type { CliCommandResult, GlobalCliFlags } from "../runner.js";

export function handleRollbackCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): CliCommandResult {
  let rawAssetId: string | undefined;
  let targetRev: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;
    if (token === "--to") {
      const next = args[++i];
      if (!next || next.startsWith("-")) {
        throw new StudioError(
          "INVALID_ARGUMENT",
          "`--to` 参数必须指定目标历史版本 SHA 或稳定快照 ID",
        );
      }
      targetRev = next;
      continue;
    }
    if (token.startsWith("--to=")) {
      targetRev = token.slice("--to=".length);
      continue;
    }
    if (token.startsWith("-")) {
      throw new StudioError("INVALID_ARGUMENT", `rollback 不支持参数: "${token}"`);
    }
    if (!rawAssetId) {
      rawAssetId = token;
      continue;
    }
    throw new StudioError("INVALID_ARGUMENT", `rollback 仅接受单个 <asset-id>: "${token}"`);
  }

  if (!rawAssetId || !targetRev) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "用法: skill-studio rollback <asset-id> --to <revision-sha-or-snapshot-id> [--dry-run]",
    );
  }

  const assetId = AssetIdSchema.parse(rawAssetId);
  const plan = planRollback(ctx, {
    assetId,
    targetRevisionOrSnapshotId: targetRev,
  });
  const result = executeRollback(ctx, {
    assetId,
    targetRevisionOrSnapshotId: targetRev,
    planDigest: plan.planDigest,
  });

  return {
    command: "rollback",
    data: result,
    humanText: flags.dryRun
      ? `版本回退预览通过: ${plan.skillName} (${assetId}) ${plan.fromRevisionId ?? "-"} -> ${plan.targetRevisionId}`
      : `已精确回退资产 ${plan.skillName} (${assetId}) 至历史版本 ${plan.targetRevisionId}`,
  };
}
