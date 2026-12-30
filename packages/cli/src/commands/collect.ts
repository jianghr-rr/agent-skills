import { executeCollect, planCollect, type StudioEngineContext } from "@skill-studio/engine";
import { StudioError } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export async function handleCollectCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): Promise<CliCommandResult> {
  const cwd = execEnv.cwd ?? process.cwd();
  let sourceIdOrLocator: string | undefined;
  const skillNames: string[] = [];
  const skillSubPaths: string[] = [];
  let acknowledgeSecurityRisks = false;

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;
    if (token === "--acknowledge-security-risks") {
      acknowledgeSecurityRisks = true;
      continue;
    }
    if (token === "--subpath") {
      const next = args[++i];
      if (!next || next.startsWith("-")) {
        throw new StudioError(
          "INVALID_ARGUMENT",
          "`--subpath` 参数必须指定 Skill 在来源中的相对目录",
        );
      }
      skillSubPaths.push(next);
      continue;
    }
    if (token.startsWith("--subpath=")) {
      skillSubPaths.push(token.slice("--subpath=".length));
      continue;
    }
    if (token === "--skill") {
      const next = args[++i];
      if (!next || next.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", "`--skill` 参数必须指定 Skill 名称");
      }
      for (const part of next
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)) {
        skillNames.push(part);
      }
      continue;
    }
    if (token.startsWith("--skill=")) {
      for (const part of token
        .slice("--skill=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)) {
        skillNames.push(part);
      }
      continue;
    }
    if (token.startsWith("-")) {
      throw new StudioError("INVALID_ARGUMENT", `collect 不支持参数: "${token}"`);
    }
    if (!sourceIdOrLocator) {
      sourceIdOrLocator = token;
      continue;
    }
    throw new StudioError("INVALID_ARGUMENT", `collect 仅接受单个来源标识或路径: "${token}"`);
  }

  if (!sourceIdOrLocator || (skillNames.length === 0 && skillSubPaths.length === 0)) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "用法: skill-studio collect <source-id-or-locator> (--skill <skill-name> | --subpath <skill-dir>)... [--dry-run]",
    );
  }

  const plan = await planCollect(ctx, {
    sourceIdOrLocator,
    skillNames,
    skillSubPaths,
    acknowledgeSecurityRisks,
    cwd,
  });

  const result = await executeCollect(ctx, {
    sourceIdOrLocator,
    skillNames,
    skillSubPaths,
    acknowledgeSecurityRisks,
    cwd,
    planDigest: plan.planDigest,
  });

  const table = flags.dryRun
    ? formatHumanTable(
        ["SKILL_NAME", "SUBPATH", "TREE_SHA256", "SAME_NAME_COEXISTENCE"],
        plan.items.map((item) => [
          item.skillName,
          item.skillSubPath,
          item.treeSha256.slice(0, 12),
          item.sameNameExistingAssetIds.length > 0
            ? `coexists (${item.sameNameExistingAssetIds.join(",")})`
            : "unique",
        ]),
      )
    : formatHumanTable(
        ["ASSET_ID", "SKILL_NAME", "LOCK_ID", "TREE_SHA256"],
        result.assets.map((asset, idx) => [
          asset.assetId,
          asset.skillName,
          result.locks[idx]?.lockEntryId ?? "-",
          result.locks[idx]?.lockedTreeSha256.slice(0, 12) ?? "-",
        ]),
      );

  return {
    command: "collect",
    data: result,
    warnings: plan.warnings,
    humanText: flags.dryRun
      ? `收藏预览（共 ${plan.items.length} 项技能，仅收进我的技能库，不会自动开启到任何 AI 工具）：\n${table}`
      : `已将 ${result.assets.length} 项技能收藏进我的技能库（各 AI 工具开启状态保持不变）：\n${table}`,
  };
}
