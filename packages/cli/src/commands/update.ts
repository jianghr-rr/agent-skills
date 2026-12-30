import {
  checkAssetUpdates,
  executeUpdate,
  planUpdate,
  type StudioEngineContext,
  setUpdatePolicy,
  skipUpdateCandidate,
  snoozeUpdateAlert,
} from "@skill-studio/engine";
import {
  type AssetId,
  AssetIdSchema,
  StudioError,
  type UpdatePolicy,
  UpdatePolicySchema,
} from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, GlobalCliFlags } from "../runner.js";

export async function handleUpdateCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
): Promise<CliCommandResult> {
  const sub = args[0];

  if (sub === "check") {
    const assetIds: AssetId[] = [];
    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `update check 不支持参数: "${token}"`);
      }
      assetIds.push(AssetIdSchema.parse(token));
    }

    const checkRes = await checkAssetUpdates(ctx, {
      ...(assetIds.length > 0 ? { assetIds } : {}),
    });

    const table = formatHumanTable(
      ["ASSET_ID", "SKILL_NAME", "POLICY", "STATUS", "CURRENT_SHA", "CANDIDATE_SHA", "ALERT"],
      checkRes.results.map((r) => [
        r.assetId,
        r.skillName,
        r.effectivePolicy,
        r.status,
        r.currentTreeSha256.slice(0, 12),
        r.candidateTreeSha256 ? r.candidateTreeSha256.slice(0, 12) : "-",
        r.shouldAlert ? "yes" : "no",
      ]),
    );

    const warnings = checkRes.results
      .filter((r) => r.status === "check-failed")
      .map(
        (r) =>
          `资产 ${r.skillName} (${r.assetId}) 检查失败 [${r.errorCategory ?? "UNKNOWN"}]: ${r.errorMessage ?? ""}`,
      );

    return {
      command: "update check",
      data: checkRes,
      warnings,
      humanText: `更新检查完成（共检查 ${checkRes.results.length} 项，暂停跳过 ${checkRes.skippedPausedAssetIds.length} 项）：\n${table}`,
    };
  }

  if (sub === "policy") {
    const rawTarget = args[1];
    if (!rawTarget || rawTarget.startsWith("-")) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio update policy <asset-id|global> [<standard|cautious|locked|paused|inherit>] [--skip-candidate <sha|clear>] [--snooze <hours>]",
      );
    }

    const target: AssetId | "global" =
      rawTarget === "global" ? "global" : AssetIdSchema.parse(rawTarget);
    let policyValue: UpdatePolicy | undefined;
    let skipShaRaw: string | undefined;
    let snoozeHours: number | undefined;

    for (let i = 2; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--skip-candidate") {
        const next = args[++i];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--skip-candidate` 缺少候选版本 SHA");
        skipShaRaw = next;
        continue;
      }
      if (token.startsWith("--skip-candidate=")) {
        skipShaRaw = token.slice("--skip-candidate=".length);
        continue;
      }
      if (token === "--snooze") {
        const next = args[++i];
        const parsed = Number(next);
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new StudioError("INVALID_ARGUMENT", "`--snooze` 必须指定非负小时数");
        }
        snoozeHours = parsed;
        continue;
      }
      if (token.startsWith("--snooze=")) {
        const parsed = Number(token.slice("--snooze=".length));
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new StudioError("INVALID_ARGUMENT", "`--snooze` 必须指定非负小时数");
        }
        snoozeHours = parsed;
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `update policy 不支持参数: "${token}"`);
      }
      if (!policyValue) {
        policyValue = UpdatePolicySchema.parse(token);
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `update policy 多余参数: "${token}"`);
    }

    if (!policyValue && skipShaRaw === undefined && snoozeHours === undefined) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "update policy 必须指定策略等级或 `--skip-candidate` / `--snooze` 参数",
      );
    }

    const summaryParts: string[] = [];
    let policyResult: ReturnType<typeof setUpdatePolicy> | null = null;
    let candidateResult: unknown = null;

    if (policyValue) {
      policyResult = setUpdatePolicy(ctx, { target, policy: policyValue });
      summaryParts.push(`更新策略已设为 "${policyValue}"`);
    }

    if (skipShaRaw !== undefined) {
      if (target === "global") {
        throw new StudioError("INVALID_ARGUMENT", "`--skip-candidate` 仅适用于具体 <asset-id>");
      }
      const candidateSha = skipShaRaw === "clear" ? null : skipShaRaw;
      candidateResult = skipUpdateCandidate(ctx, {
        assetId: target,
        candidateTreeSha256: candidateSha,
      });
      summaryParts.push(
        candidateSha ? `已跳过候选版本 ${candidateSha.slice(0, 12)}` : "已清除跳过候选版本标记",
      );
    }

    if (snoozeHours !== undefined) {
      if (target === "global") {
        throw new StudioError("INVALID_ARGUMENT", "`--snooze` 仅适用于具体 <asset-id>");
      }
      candidateResult = snoozeUpdateAlert(ctx, {
        assetId: target,
        snoozeHours,
      });
      summaryParts.push(
        snoozeHours > 0 ? `已延后更新提醒 ${snoozeHours} 小时` : "已解除更新提醒延后",
      );
    }

    return {
      command: "update policy",
      data: {
        target,
        ...(policyResult ? { policyResult } : {}),
        ...(candidateResult ? { candidate: candidateResult } : {}),
      },
      humanText: `[${target}] ${summaryParts.join("；")}`,
    };
  }

  if (sub === "apply") {
    const assetIds: AssetId[] = [];
    let explicitBatch = false;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--batch") {
        explicitBatch = true;
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `update apply 不支持参数: "${token}"`);
      }
      assetIds.push(AssetIdSchema.parse(token));
    }

    const batch = explicitBatch || assetIds.length === 0;
    const plan = await planUpdate(ctx, {
      ...(assetIds.length > 0 ? { assetIds } : {}),
      batch,
    });
    const result = await executeUpdate(ctx, {
      ...(assetIds.length > 0 ? { assetIds } : {}),
      batch,
      planDigest: plan.planDigest,
    });

    if (result.failed.length > 0) {
      throw new StudioError(
        "UPSTREAM_UNREACHABLE",
        `部分或全部资产更新失败（成功 ${result.succeeded.length} 项，失败 ${result.failed.length} 项，失败项均已保留原有可用版本）`,
        {
          details: {
            ...result,
          },
        },
      );
    }

    const table = flags.dryRun
      ? formatHumanTable(
          ["ASSET_ID", "SKILL_NAME", "POLICY", "FROM_SHA", "TO_SHA"],
          plan.eligibleItems.map((i) => [
            i.assetId,
            i.skillName,
            i.effectivePolicy,
            i.currentTreeSha256.slice(0, 12),
            i.candidateTreeSha256.slice(0, 12),
          ]),
        )
      : formatHumanTable(
          ["ASSET_ID", "SKILL_NAME", "FROM_SHA", "TO_SHA", "PRESERVED_ENABLEMENTS"],
          result.succeeded.map((i) => [
            i.assetId,
            i.skillName,
            i.previousTreeSha256.slice(0, 12),
            i.newTreeSha256.slice(0, 12),
            String(i.preservedEnablementPaths.length),
          ]),
        );

    const warnings: string[] = [
      ...result.needsManualReview.map((m) => `需人工处理 (${m.skillName}): ${m.message}`),
      ...result.affectedWorkflows.map(
        (wf) =>
          `受影响组合工作流 (${wf.relationDepth}): ${wf.workflowSkillName} <- ${wf.triggeredBySkillName}`,
      ),
    ];

    return {
      command: "update apply",
      data: result,
      warnings,
      humanText: flags.dryRun
        ? `更新预览（可升级 ${plan.eligibleItems.length} 项，策略跳过 ${plan.skippedItems.length} 项，本地修改暂停 ${plan.needsManualReviewItems.length} 项）：\n${table}`
        : `更新执行完成（成功 ${result.succeeded.length} 项，跳过 ${result.skipped.length} 项，需人工处理 ${result.needsManualReview.length} 项）：\n${table}`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 update 子命令: "${sub ?? ""}"（支持 check | policy | apply）`,
  );
}
