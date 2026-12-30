import path from "node:path";
import { buildLegacyRepoCutoverPlan, type StudioEngineContext } from "@skill-studio/engine";
import { StudioError } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export function handleCutoverPlanCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  _flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  const cwd = execEnv.cwd ?? process.cwd();
  let fromRepoDir: string | undefined;
  let toLibraryDir: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;

    if (token === "--from-repo") {
      const next = args[++i];
      if (!next || next.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", "`--from-repo` 必须指定存量仓库根目录路径");
      }
      fromRepoDir = path.resolve(cwd, next);
      continue;
    }
    if (token.startsWith("--from-repo=")) {
      fromRepoDir = path.resolve(cwd, token.slice("--from-repo=".length));
      continue;
    }
    if (token === "--to-library") {
      const next = args[++i];
      if (!next || next.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", "`--to-library` 必须指定目标个人资产库目录路径");
      }
      toLibraryDir = path.resolve(cwd, next);
      continue;
    }
    if (token.startsWith("--to-library=")) {
      toLibraryDir = path.resolve(cwd, token.slice("--to-library=".length));
      continue;
    }

    throw new StudioError(
      "INVALID_ARGUMENT",
      `cutover-plan 不支持参数: "${token}"（用法: skill-studio cutover-plan --from-repo <dir> --to-library <dir> [--dry-run]）`,
    );
  }

  if (!fromRepoDir || !toLibraryDir) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "用法: skill-studio cutover-plan --from-repo <dir> --to-library <dir> [--dry-run]",
    );
  }

  const plan = buildLegacyRepoCutoverPlan(ctx, {
    fromRepoDir,
    toLibraryDir,
  });

  const skillTable = formatHumanTable(
    ["SKILL_NAME", "KIND", "VERSION", "TREE_SHA256", "EVALS"],
    plan.skillsToMigrate.map((s) => [
      s.skillName,
      s.recommendedKind,
      s.version ?? "-",
      s.treeSha256.slice(0, 12),
      s.hasEvalsBaseline ? "yes" : "no",
    ]),
  );

  const linkTable =
    plan.symlinkSwitchMappings.length > 0
      ? formatHumanTable(
          ["HOST", "SCOPE", "INSTALL_PATH", "ROLLBACK_TARGET"],
          plan.symlinkSwitchMappings.map((m) => [
            m.hostId,
            m.scope,
            m.installPath,
            m.rollbackLinkTarget,
          ]),
        )
      : "（当前宿主目录未检出指向该存量仓库的已启用软链接）";

  const humanText = [
    `只读迁出预演清单（0 文件改动 · planDigest: ${plan.planDigest.slice(0, 12)}）`,
    `源存量仓库: ${plan.fromRepoDir}`,
    `目标独立个人资产库: ${plan.toLibraryDir}`,
    `已严格排除研发工具技能 (${plan.excludedToolSkills.length} 项): ${plan.excludedToolSkills.join(", ") || "无"}`,
    "",
    `待无损迁出通用 Skill (${plan.skillsToMigrate.length} 项):`,
    skillTable,
    "",
    `受影响历史受管软链接映射 (${plan.symlinkSwitchMappings.length} 条):`,
    linkTable,
    "",
    "分步回滚保障:",
    ...plan.rollbackSteps.map((step) => `  ${step}`),
  ].join("\n");

  return {
    command: "cutover-plan",
    data: plan,
    humanText,
    activeLibraryId: null,
  };
}
