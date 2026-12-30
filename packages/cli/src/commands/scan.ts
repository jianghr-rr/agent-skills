import path from "node:path";
import { type StudioEngineContext, scanInstallations } from "@skill-studio/engine";
import { HostIdSchema, StudioError, type StudioHostId } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export function handleScanCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  _flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): CliCommandResult {
  const cwd = execEnv.cwd ?? process.cwd();
  const targets: StudioHostId[] = [];
  let allTargets = false;
  const projectDirs: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;
    if (token === "--all-targets") {
      allTargets = true;
      continue;
    }
    if (token === "--target") {
      const next = args[i + 1];
      if (!next || next.startsWith("-")) {
        throw new StudioError(
          "INVALID_ARGUMENT",
          "`--target` 必须指定宿主列表（codex,claude,antigravity,agents）",
        );
      }
      for (const raw of next
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)) {
        targets.push(HostIdSchema.parse(raw));
      }
      i++;
      continue;
    }
    if (token.startsWith("--target=")) {
      const rawList = token.slice("--target=".length);
      for (const raw of rawList
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)) {
        targets.push(HostIdSchema.parse(raw));
      }
      continue;
    }
    if (token === "--project") {
      const next = args[i + 1];
      if (!next || next.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", "`--project` 必须指定项目目录路径");
      }
      projectDirs.push(path.resolve(cwd, next));
      i++;
      continue;
    }
    if (token.startsWith("--project=")) {
      projectDirs.push(path.resolve(cwd, token.slice("--project=".length)));
      continue;
    }
    throw new StudioError("INVALID_ARGUMENT", `scan 不支持参数: "${token}"`);
  }

  const scanResult = scanInstallations(ctx, {
    ...(targets.length > 0 ? { targets } : {}),
    allTargets: allTargets || targets.length === 0,
    ...(projectDirs.length > 0 ? { projectDirs } : {}),
  });

  const table = formatHumanTable(
    ["HOST", "SCOPE", "SKILL", "OWNERSHIP", "LOAD_STATE", "INSTALL_PATH"],
    scanResult.evaluations.map((ev) => [
      ev.sharedHosts.length > 1 ? ev.sharedHosts.join("+") : ev.hostId,
      ev.scope,
      ev.skillName,
      ev.ownership,
      ev.hostLoadState,
      ev.installPath,
    ]),
  );

  return {
    command: "scan",
    activeLibraryId: scanResult.activeLibraryId,
    data: scanResult,
    humanText: `只读扫描完成（共检出 ${scanResult.summary.total} 项安装，0 文件改动）：\n${table}`,
  };
}
