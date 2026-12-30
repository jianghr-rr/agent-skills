import path from "node:path";
import { runHealthDoctor, type StudioEngineContext } from "@skill-studio/engine";
import { HostIdSchema, StudioError, type StudioHostId } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export function handleDoctorCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  _flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  const targets: StudioHostId[] = [];
  const projectDirs: string[] = [];
  let allTargets = false;
  let failOnIssues = false;
  const cwd = execEnv.cwd ?? process.cwd();

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;
    if (token === "--all-targets") {
      allTargets = true;
      continue;
    }
    if (token === "--fail-on-issues") {
      failOnIssues = true;
      continue;
    }
    if (token === "--target") {
      const next = args[++i];
      if (!next) throw new StudioError("INVALID_ARGUMENT", "`--target` 缺少宿主参数");
      for (const part of next
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)) {
        targets.push(HostIdSchema.parse(part));
      }
      continue;
    }
    if (token.startsWith("--target=")) {
      const raw = token.slice("--target=".length);
      for (const part of raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)) {
        targets.push(HostIdSchema.parse(part));
      }
      continue;
    }
    if (token === "--project") {
      const next = args[++i];
      if (!next) throw new StudioError("INVALID_ARGUMENT", "`--project` 缺少目录路径");
      projectDirs.push(path.resolve(cwd, next));
      continue;
    }
    if (token.startsWith("--project=")) {
      const val = token.slice("--project=".length);
      projectDirs.push(path.resolve(cwd, val));
      continue;
    }
    throw new StudioError("INVALID_ARGUMENT", `doctor 不支持参数: "${token}"`);
  }

  const report = runHealthDoctor(ctx, {
    ...(targets.length > 0 ? { targets } : {}),
    allTargets: allTargets || targets.length === 0,
    ...(projectDirs.length > 0 ? { projectDirs } : {}),
  });

  if (failOnIssues && report.totalIssues > 0) {
    throw new StudioError(
      "HEALTH_ISSUES_FOUND",
      `健康检查检出 ${report.totalIssues} 项环境或依赖异常（只读巡检，未做任何自动清理）`,
      {
        details: { ...report },
      },
    );
  }

  const table = formatHumanTable(
    ["ISSUE_ID", "CATEGORY", "SEVERITY", "SKILL_NAME", "SUMMARY"],
    report.issues.map((issue) => [
      issue.issueId,
      issue.category,
      issue.severity,
      issue.skillName,
      issue.summary,
    ]),
  );

  return {
    command: "doctor",
    data: report,
    humanText:
      report.totalIssues === 0
        ? "环境健康检查通过（0 项异常，只读模式）"
        : `环境健康检查报告（共 ${report.totalIssues} 项异常，只读模式）：\n${table}`,
  };
}
