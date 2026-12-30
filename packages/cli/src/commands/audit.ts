import path from "node:path";
import {
  auditLibraryAsset,
  auditSkillDirectory,
  readLibraryAssetsFile,
  type StudioEngineContext,
} from "@skill-studio/engine";
import { AssetIdSchema, type SkillAuditReport, StudioError } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

const LEVEL_HUMAN_LABELS: Readonly<Record<SkillAuditReport["highestLevel"], string>> = {
  pass: "通过（无隐患）",
  compat: "可用（含兼容或写法提醒）",
  security: "含安全风险（需重点核查）",
  fatal: "无法使用（文件损坏或越界）",
};

export function handleAuditCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  _flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  const cwd = execEnv.cwd ?? process.cwd();
  let rawAssetId: string | undefined;
  let explicitDir: string | undefined;
  let strict = false;

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;
    if (token === "--strict") {
      strict = true;
      continue;
    }
    if (token === "--dir") {
      const next = args[++i];
      if (!next || next.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", "`--dir` 参数必须指定待体检的技能目录路径");
      }
      explicitDir = path.resolve(cwd, next);
      continue;
    }
    if (token.startsWith("--dir=")) {
      explicitDir = path.resolve(cwd, token.slice("--dir=".length));
      continue;
    }
    if (token.startsWith("-")) {
      throw new StudioError("INVALID_ARGUMENT", `audit 不支持参数: "${token}"`);
    }
    if (!rawAssetId) {
      rawAssetId = token;
      continue;
    }
    throw new StudioError("INVALID_ARGUMENT", `audit 仅接受单个技能 ID: "${token}"`);
  }

  if (explicitDir && rawAssetId) {
    throw new StudioError("INVALID_ARGUMENT", "不能同时指定技能 ID 与 `--dir` 目录路径");
  }

  const reports: Array<{ assetId: string | null; report: SkillAuditReport }> = [];

  if (explicitDir) {
    reports.push({
      assetId: null,
      report: auditSkillDirectory(explicitDir, { isExternal: false }),
    });
  } else if (rawAssetId) {
    const assetId = AssetIdSchema.parse(rawAssetId);
    reports.push({
      assetId,
      report: auditLibraryAsset(ctx, { assetId }),
    });
  } else {
    const library = ctx.resolveEffectiveLibrary({ requireActive: true });
    if (!library) {
      throw new StudioError(
        "NO_ACTIVE_LIBRARY",
        "请先创建或打开一个个人技能库，或使用 --dir 指定目录",
      );
    }
    const assets = readLibraryAssetsFile(library.rootPath).assets;
    for (const asset of assets) {
      reports.push({
        assetId: asset.assetId,
        report: auditLibraryAsset(ctx, { assetId: asset.assetId }),
      });
    }
  }

  const blockingCount = reports.filter(
    (r) => r.report.highestLevel === "fatal" || r.report.highestLevel === "security",
  ).length;
  if (strict && blockingCount > 0) {
    throw new StudioError(
      "HEALTH_ISSUES_FOUND",
      `安全与质量体检未通过：共 ${blockingCount} 项技能存在损坏或安全风险`,
      { details: { reports } },
    );
  }

  const table = formatHumanTable(
    ["技能名称", "体检结论", "提醒项数量", "主要提示"],
    reports.map(({ report }) => [
      report.skillName,
      LEVEL_HUMAN_LABELS[report.highestLevel],
      String(report.issues.length),
      report.issues[0] ? `${report.issues[0].title} (${report.issues[0].file})` : "一切正常",
    ]),
  );

  return {
    command: "audit",
    data: {
      totalChecked: reports.length,
      blockingCount,
      reports,
    },
    humanText: `安全与质量体检完成（共检查 ${reports.length} 项技能，需重点处理 ${blockingCount} 项）：\n${table}`,
  };
}
