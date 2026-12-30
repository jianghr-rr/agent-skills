import path from "node:path";
import {
  executeImportPackageOrLock,
  exportShareArchive,
  planImportPackageOrLock,
  type StudioEngineContext,
} from "@skill-studio/engine";
import {
  type AssetId,
  AssetIdSchema,
  type PresetId,
  PresetIdSchema,
  SkillNameSchema,
  StudioError,
} from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export async function handleShareCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): Promise<CliCommandResult> {
  const sub = args[0];
  const cwd = execEnv.cwd ?? process.cwd();

  if (sub === "export") {
    let outPath: string | undefined;
    let presetId: PresetId | undefined;
    const assetIds: AssetId[] = [];

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--out") {
        const next = args[++i];
        if (!next)
          throw new StudioError("INVALID_ARGUMENT", "`--out` 必须指定导出的 .zip 文件路径");
        outPath = path.resolve(cwd, next);
        continue;
      }
      if (token.startsWith("--out=")) {
        outPath = path.resolve(cwd, token.slice("--out=".length));
        continue;
      }
      if (token === "--preset") {
        const next = args[++i];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--preset` 必须指定常用组合 ID");
        presetId = PresetIdSchema.parse(next);
        continue;
      }
      if (token.startsWith("--preset=")) {
        presetId = PresetIdSchema.parse(token.slice("--preset=".length));
        continue;
      }
      if (token === "--asset") {
        const next = args[++i];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--asset` 必须指定技能 ID");
        for (const part of next
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          assetIds.push(AssetIdSchema.parse(part));
        }
        continue;
      }
      if (token.startsWith("--asset=")) {
        for (const part of token
          .slice("--asset=".length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          assetIds.push(AssetIdSchema.parse(part));
        }
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `share export 不支持参数: "${token}"`);
    }

    if (!outPath || (assetIds.length === 0 && !presetId)) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio share export --out <file.zip> (--asset <asset-id>... | --preset <preset-id>)",
      );
    }

    const res = exportShareArchive(ctx, {
      outputZipPath: outPath,
      ...(assetIds.length > 0 ? { assetIds } : {}),
      ...(presetId ? { presetId } : {}),
    });

    return {
      command: "share export",
      data: res,
      humanText: flags.dryRun
        ? `分享包导出预览：将打包 ${res.skillCount} 项干净技能至 "${res.outputZipPath}"（自动剔除私人备注与本机路径）`
        : `已导出干净分享包 "${res.outputZipPath}"（共 ${res.skillCount} 项技能：${res.exportedSkills.map((s) => s.skillName).join("、")}，不含任何私人备注或本机路径）`,
    };
  }

  if (sub === "import") {
    let sourcePath: string | undefined;
    const skillNames: string[] = [];
    let acknowledgeSecurityRisks = false;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--acknowledge-security-risks") {
        acknowledgeSecurityRisks = true;
        continue;
      }
      if (token === "--skill") {
        const next = args[++i];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--skill` 必须指定技能名称");
        for (const part of next
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          skillNames.push(SkillNameSchema.parse(part));
        }
        continue;
      }
      if (token.startsWith("--skill=")) {
        for (const part of token
          .slice("--skill=".length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          skillNames.push(SkillNameSchema.parse(part));
        }
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `share import 不支持参数: "${token}"`);
      }
      if (!sourcePath) {
        sourcePath = path.resolve(cwd, token);
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `share import 仅接受单个导入文件路径: "${token}"`);
    }

    if (!sourcePath) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio share import <file.zip|skills-lock.json> [--skill <name>...] [--acknowledge-security-risks] [--dry-run]",
      );
    }

    const plan = await planImportPackageOrLock(ctx, {
      sourcePath,
      ...(skillNames.length > 0 ? { skillNames } : {}),
      acknowledgeSecurityRisks,
      cwd,
    });

    const result = await executeImportPackageOrLock(ctx, {
      sourcePath,
      ...(skillNames.length > 0 ? { skillNames } : {}),
      acknowledgeSecurityRisks,
      cwd,
      planDigest: plan.planDigest,
    });

    const table = formatHumanTable(
      ["技能名称", "来源说明", "安全体检结论"],
      plan.candidates.map((c) => [
        c.skillName,
        c.originLocator,
        c.audit.highestLevel === "pass"
          ? "通过"
          : c.audit.highestLevel === "compat"
            ? `可用 (${c.audit.compatLabels.join(" / ") || "温和提示"})`
            : c.audit.highestLevel === "security"
              ? "含安全风险（只读收藏）"
              : "文件损坏或越界",
      ]),
    );

    return {
      command: "share import",
      data: result,
      warnings: plan.warnings,
      humanText: flags.dryRun
        ? `导入预览（共 ${plan.candidates.length} 项技能，仅收入技能库，不会自动在任何 AI 工具中开启）：\n${table}`
        : `已将 ${result.assets.length} 项技能安全收入我的技能库（所有 AI 工具开启状态保持不变）：\n${table}`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 share 子命令: "${sub ?? ""}"（支持 export | import）`,
  );
}
