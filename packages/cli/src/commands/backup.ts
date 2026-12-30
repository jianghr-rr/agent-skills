import path from "node:path";
import {
  executeRestore,
  exportOfflineBackup,
  planRestore,
  type StudioEngineContext,
} from "@skill-studio/engine";
import { type AssetId, AssetIdSchema, StudioError } from "@skill-studio/shared";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export async function handleBackupCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): Promise<CliCommandResult> {
  const sub = args[0];
  const cwd = execEnv.cwd ?? process.cwd();

  if (sub === "export") {
    let outPath: string | undefined;
    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--out") {
        const next = args[++i];
        if (!next || next.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--out` 必须指定导出备份包路径");
        }
        outPath = path.resolve(cwd, next);
        continue;
      }
      if (token.startsWith("--out=")) {
        outPath = path.resolve(cwd, token.slice("--out=".length));
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `backup export 不支持参数: "${token}"`);
    }

    if (!outPath) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio backup export --out <archive-path>",
      );
    }

    const res = exportOfflineBackup(ctx, { archivePath: outPath });
    return {
      command: "backup export",
      data: res,
      humanText: flags.dryRun
        ? `离线备份导出预览通过（资产数: ${res.manifest.assetCount}, 零凭据校验文件数: ${res.manifest.files.length}）`
        : `已导出零凭据离线备份包: ${res.archivePath}（资产数: ${res.manifest.assetCount}）`,
    };
  }

  if (sub === "restore") {
    let fromArchive: string | undefined;
    let fromLock = false;
    let rebindHosts = false;
    const assetIds: AssetId[] = [];

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--from-lock") {
        fromLock = true;
        continue;
      }
      if (token === "--rebind-hosts") {
        rebindHosts = true;
        continue;
      }
      if (token === "--from") {
        const next = args[++i];
        if (!next || next.startsWith("-")) {
          throw new StudioError("INVALID_ARGUMENT", "`--from` 必须指定离线备份包路径");
        }
        fromArchive = path.resolve(cwd, next);
        continue;
      }
      if (token.startsWith("--from=")) {
        fromArchive = path.resolve(cwd, token.slice("--from=".length));
        continue;
      }
      if (token === "--asset") {
        const next = args[++i];
        if (!next) {
          throw new StudioError("INVALID_ARGUMENT", "`--asset` 必须指定 <asset-id>");
        }
        assetIds.push(AssetIdSchema.parse(next));
        continue;
      }
      if (token.startsWith("--asset=")) {
        assetIds.push(AssetIdSchema.parse(token.slice("--asset=".length)));
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `backup restore 不支持参数: "${token}"`);
    }

    const req = {
      ...(fromArchive ? { archivePath: fromArchive } : {}),
      fromLock,
      ...(flags.libraryDir ? { targetLibraryDir: flags.libraryDir } : {}),
      ...(assetIds.length > 0 ? { assetIds } : {}),
      rebindHosts,
    };

    const plan = await planRestore(ctx, req);
    const res = await executeRestore(ctx, {
      ...req,
      planDigest: plan.planDigest,
    });

    return {
      command: "backup restore",
      data: res,
      warnings: plan.warnings,
      humanText: flags.dryRun
        ? `备份恢复预览通过（模式: ${plan.mode}, 目标资产数: ${plan.targetAssetIds.length}）`
        : `已完成恢复（模式: ${plan.mode}, 恢复资产数: ${res.restoredAssetIds.length}, 重建宿主链接数: ${res.reboundHostInstallPaths.length}）`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 backup 子命令: "${sub ?? ""}"（支持 export | restore）`,
  );
}
