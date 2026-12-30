import {
  bindWorkflowDependency,
  compileVisualWorkflow,
  getWorkflowImpact,
  type StudioEngineContext,
  validateWorkflowDag,
} from "@skill-studio/engine";
import { AssetIdSchema, StudioError, WorkflowSlotKeySchema } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, GlobalCliFlags } from "../runner.js";

export function handleWorkflowCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): CliCommandResult {
  const sub = args[0];

  if (sub === "validate") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-") || args.length > 2) {
      throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio workflow validate <asset-id>");
    }
    const assetId = AssetIdSchema.parse(rawId);
    const report = validateWorkflowDag(ctx, { assetId });

    if (!report.valid) {
      const msg = report.issues.map((i) => `[${i.code}] ${i.message}`).join("；");
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `组合工作流 "${report.skillName}" (${assetId}) 校验未通过：${msg}`,
        { details: { ...report } },
      );
    }

    return {
      command: "workflow validate",
      data: report,
      humanText: `组合工作流校验通过：${report.skillName} (${report.assetId}) · 组合层级 ${report.compositeLayer} 层 · 展开依赖 ${report.expandedDependencies.length} 项`,
    };
  }

  if (sub === "compile") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-") || args.length > 2) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio workflow compile <asset-id> [--dry-run]",
      );
    }
    const assetId = AssetIdSchema.parse(rawId);
    const res = compileVisualWorkflow(ctx, { assetId });

    const humanText = res.preservedHandwritten
      ? `手写模式工作流 "${res.skillName}" 原样保留 SKILL.md（SHA-256: ${res.generatedSkillMdSha256.slice(0, 12)}）`
      : flags.dryRun
        ? `可视化工作流编译预览通过："${res.skillName}"（预计 SHA-256: ${res.generatedSkillMdSha256.slice(0, 12)}，0 文件写入）`
        : `已完成可视化工作流编译："${res.skillName}" -> SKILL.md（SHA-256: ${res.generatedSkillMdSha256.slice(0, 12)}）`;

    return {
      command: "workflow compile",
      data: res,
      humanText,
    };
  }

  if (sub === "bind") {
    let rawWorkflowId: string | undefined;
    let rawSlot: string | undefined;
    let rawTargetAsset: string | undefined;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--slot") {
        rawSlot = args[++i];
        if (!rawSlot || rawSlot.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--slot` 必须指定依赖槽位标识");
        }
        continue;
      }
      if (token.startsWith("--slot=")) {
        rawSlot = token.slice("--slot=".length);
        continue;
      }
      if (token === "--target-asset") {
        rawTargetAsset = args[++i];
        if (!rawTargetAsset || rawTargetAsset.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--target-asset` 必须指定目标资产 assetId");
        }
        continue;
      }
      if (token.startsWith("--target-asset=")) {
        rawTargetAsset = token.slice("--target-asset=".length);
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `workflow bind 不支持参数: "${token}"`);
      }
      if (!rawWorkflowId) {
        rawWorkflowId = token;
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `workflow bind 多余参数: "${token}"`);
    }

    if (!rawWorkflowId || !rawSlot || !rawTargetAsset) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio workflow bind <workflow-asset-id> --slot <slot-key> --target-asset <asset-id>",
      );
    }

    const workflowAssetId = AssetIdSchema.parse(rawWorkflowId);
    const slotKey = WorkflowSlotKeySchema.parse(rawSlot);
    const targetAssetId = AssetIdSchema.parse(rawTargetAsset);

    const result = bindWorkflowDependency(ctx, {
      workflowAssetId,
      slotKey,
      targetAssetId,
    });

    return {
      command: "workflow bind",
      data: result,
      humanText: flags.dryRun
        ? `依赖绑定预览通过：${workflowAssetId} [${slotKey}] -> ${targetAssetId}（组合层级 ${result.dagReport.compositeLayer} 层）`
        : `已建立本机依赖绑定：${workflowAssetId} [${slotKey}] -> ${targetAssetId}（组合层级 ${result.dagReport.compositeLayer} 层）`,
    };
  }

  if (sub === "impact") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-") || args.length > 2) {
      throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio workflow impact <asset-id>");
    }
    const assetId = AssetIdSchema.parse(rawId);
    const impact = getWorkflowImpact(ctx, { assetId });
    const table = formatHumanTable(
      ["RELATION", "WORKFLOW_SKILL", "WORKFLOW_ASSET_ID", "SLOT_KEY", "VIA_WORKFLOW"],
      impact.allReferrers.map((r) => [
        r.relationDepth,
        r.workflowSkillName,
        r.workflowAssetId,
        r.slotKey,
        r.viaWorkflowSkillName ?? "-",
      ]),
    );

    return {
      command: "workflow impact",
      data: impact,
      humanText: `资产 "${impact.targetSkillName}" (${impact.targetAssetId}) 工作流引用树（直接 ${impact.directReferrers.length} 项，间接 ${impact.indirectReferrers.length} 项）：\n${table}`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 workflow 子命令: "${sub ?? ""}"（支持 validate | compile | bind | impact）`,
  );
}
