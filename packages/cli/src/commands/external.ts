import path from "node:path";
import {
  checkExternalUpstreamReadonly,
  executeAdopt,
  importExternalCopy,
  inspectExternalProvenance,
  planAdopt,
  type StudioEngineContext,
} from "@skill-studio/engine";
import { SkillNameSchema, StudioError } from "@skill-studio/shared";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

function resolveInstallPathArg(args: readonly string[], usage: string): string {
  const raw = args[0];
  if (!raw || raw.startsWith("-")) {
    throw new StudioError("INVALID_ARGUMENT", usage);
  }
  return raw;
}

export async function handleExternalCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): Promise<CliCommandResult> {
  const sub = args[0];
  const rest = args.slice(1);
  const cwd = execEnv.cwd ?? process.cwd();
  const toAbs = (p: string) => path.resolve(cwd, p);

  if (sub === "inspect") {
    const installPath = toAbs(
      resolveInstallPathArg(
        rest,
        "用法: skill-studio external inspect <install-path> [--check-upstream]",
      ),
    );
    let checkUpstream = false;
    for (const token of rest.slice(1)) {
      if (token === "--check-upstream") {
        checkUpstream = true;
      } else {
        throw new StudioError("INVALID_ARGUMENT", `external inspect 不支持参数: "${token}"`);
      }
    }
    const info = await inspectExternalProvenance(ctx, { installPath });
    const upstreamCheck = checkUpstream
      ? await checkExternalUpstreamReadonly(ctx, { installPath })
      : null;
    const lines = [
      `外部安装: ${info.installPath} (${info.entryKind})`,
      `Skill 名称: ${info.detectedSkillName}`,
      `来源可信度: ${info.provenanceConfidence}`,
      `接管准入: ${info.adoptableStatus}${info.blockReason ? `（${info.blockReason}）` : ""}`,
      ...info.provenanceEvidence.map((e) => `  · ${e}`),
      ...(upstreamCheck ? [`只读上游检查: ${upstreamCheck.status}`] : []),
    ];
    return {
      command: "external inspect",
      data: { ...info, ...(upstreamCheck ? { upstreamCheck } : {}) },
      humanText: lines.join("\n"),
    };
  }

  if (sub === "import") {
    const installPath = toAbs(
      resolveInstallPathArg(
        rest,
        "用法: skill-studio external import <install-path> [--name <skill-name>] [--acknowledge-security-risks] [--dry-run]",
      ),
    );
    let skillName: string | undefined;
    let acknowledgeSecurityRisks = false;
    for (let i = 1; i < rest.length; i++) {
      const token = rest[i];
      if (token === "--name") {
        skillName = SkillNameSchema.parse(rest[++i] ?? "");
        continue;
      }
      if (token === "--acknowledge-security-risks") {
        acknowledgeSecurityRisks = true;
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `external import 不支持参数: "${token ?? ""}"`);
    }
    const res = await importExternalCopy(ctx, {
      installPath,
      ...(skillName ? { skillName } : {}),
      acknowledgeSecurityRisks,
    });
    return {
      command: "external import",
      data: res,
      humanText: flags.dryRun
        ? `导入预览: ${res.asset.skillName} -> 新独立资产 (${res.asset.kind})，原安装保持不变`
        : `已导入独立副本: ${res.asset.skillName} (${res.asset.assetId}, ${res.asset.kind})，原安装保持不变`,
    };
  }

  if (sub === "adopt") {
    const installPath = toAbs(
      resolveInstallPathArg(
        rest,
        "用法: skill-studio external adopt <install-path> [--confirm-plan] [--dry-run]",
      ),
    );
    let confirmPlan = false;
    for (const token of rest.slice(1)) {
      if (token === "--confirm-plan") {
        confirmPlan = true;
      } else {
        throw new StudioError("INVALID_ARGUMENT", `external adopt 不支持参数: "${token}"`);
      }
    }
    const plan = await planAdopt(ctx, { installPath });
    if (!plan.canExecute) {
      throw new StudioError(
        plan.installation.adoptableStatus === "blocked-protected"
          ? "PROTECTED_TARGET"
          : "CONFLICT_BLOCKED",
        `拒绝接管 "${plan.installPath}"（${plan.installation.adoptableStatus}）：${plan.blockReason ?? ""}`,
        { details: { plan } },
      );
    }
    const planText = [
      `接管迁移计划: ${plan.installPath} -> ${plan.resultingKind}`,
      ...plan.steps.map((s, i) => `  ${i + 1}. ${s}`),
    ].join("\n");

    if (!confirmPlan || flags.dryRun) {
      return {
        command: "external adopt",
        data: { executed: false, plan },
        humanText: `${planText}\n（未传入 --confirm-plan，仅预览，未做任何变更）`,
      };
    }
    const res = await executeAdopt(ctx, { installPath, planDigest: plan.planDigest });
    return {
      command: "external adopt",
      data: { executed: res.adopted, plan, asset: res.asset, hostLinkTarget: res.hostLinkTarget },
      humanText: `${planText}\n已完成显式接管: ${res.asset.skillName} (${res.asset.assetId}, ${res.asset.kind})`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 external 子命令: "${sub ?? ""}"（支持 inspect | import | adopt）`,
  );
}
