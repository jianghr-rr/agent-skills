import {
  addSource,
  listSources,
  refreshSourceDiscoveries,
  type StudioEngineContext,
  setSourceFollowedWithDiscovery,
} from "@skill-studio/engine";
import { SourceIdSchema, StudioError } from "@skill-studio/shared";
import { formatHumanTable } from "../formatters/output.js";
import type { CliCommandResult, CliExecutionEnv, GlobalCliFlags } from "../runner.js";

export async function handleSourceCommand(
  ctx: StudioEngineContext,
  args: readonly string[],
  _flags: GlobalCliFlags,
  execEnv: CliExecutionEnv,
): Promise<CliCommandResult> {
  const sub = args[0];
  const cwd = execEnv.cwd ?? process.cwd();

  if (sub === "add") {
    let locator: string | undefined;
    let followed = true;
    let defaultRef: string | undefined;
    let rootSubPath: string | undefined;

    for (let i = 1; i < args.length; i++) {
      const token = args[i];
      if (!token) continue;
      if (token === "--follow") {
        followed = true;
        continue;
      }
      if (token === "--no-follow") {
        followed = false;
        continue;
      }
      if (token === "--ref") {
        const next = args[++i];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--ref` 缺少分支或 Tag 名称");
        defaultRef = next;
        continue;
      }
      if (token.startsWith("--ref=")) {
        defaultRef = token.slice("--ref=".length);
        continue;
      }
      if (token === "--subpath") {
        const next = args[++i];
        if (!next) throw new StudioError("INVALID_ARGUMENT", "`--subpath` 缺少子目录路径");
        rootSubPath = next;
        continue;
      }
      if (token.startsWith("--subpath=")) {
        rootSubPath = token.slice("--subpath=".length);
        continue;
      }
      if (token.startsWith("-")) {
        throw new StudioError("INVALID_ARGUMENT", `source add 不支持参数: "${token}"`);
      }
      if (!locator) {
        locator = token;
        continue;
      }
      throw new StudioError("INVALID_ARGUMENT", `source add 仅接受单个来源地址: "${token}"`);
    }

    if (!locator) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        "用法: skill-studio source add <github-url-or-local-dir> [--follow | --no-follow] [--ref <branch-or-tag>]",
      );
    }

    const added = await addSource(ctx, {
      locator,
      followed,
      ...(defaultRef ? { defaultRef } : {}),
      ...(rootSubPath ? { rootSubPath } : {}),
      cwd,
    });

    const table = formatHumanTable(
      ["SKILL_NAME", "SUBPATH", "TREE_SHA256", "DESCRIPTION"],
      added.discoveredSkills.map((s) => [
        s.skillName,
        s.skillSubPath,
        s.treeSha256.slice(0, 12),
        s.description.slice(0, 60) || "-",
      ]),
    );

    return {
      command: "source add",
      data: added,
      humanText: `已登记来源 ${added.source.sourceId} (${added.source.locator}, followed=${added.source.followed})，共发现 ${added.discoveredSkills.length} 项可用 Skill（尚未收藏或启用）：\n${table}`,
    };
  }

  if (!sub || sub === "list") {
    const sources = listSources(ctx);
    const table = formatHumanTable(
      ["SOURCE_ID", "TYPE", "FOLLOWED", "REF", "LOCATOR"],
      sources.map((s) => [
        s.sourceId,
        s.type,
        s.followed ? "yes" : "no",
        s.defaultRef ?? "-",
        s.locator,
      ]),
    );

    return {
      command: "source list",
      data: { sources },
      humanText: table,
    };
  }

  if (sub === "refresh") {
    const rawId = args[1];
    if (args.length > 2 || rawId?.startsWith("-")) {
      throw new StudioError("INVALID_ARGUMENT", "用法: skill-studio source refresh [<source-id>]");
    }
    const sourceId = rawId ? SourceIdSchema.parse(rawId) : undefined;
    const res = await refreshSourceDiscoveries(ctx, {
      ...(sourceId ? { sourceId } : {}),
    });

    const table = formatHumanTable(
      ["SOURCE_ID", "SKILL_NAME", "SUBPATH", "LOCATOR"],
      res.uncollectedDiscoveries.map((d) => [
        d.sourceId,
        d.skillName,
        d.skillSubPath,
        d.sourceLocator,
      ]),
    );

    const warnings = res.errors.map(
      (err) =>
        `来源 ${err.sourceId} (${err.locator}) 刷新失败 [${err.errorCategory}]: ${err.message}`,
    );

    return {
      command: "source refresh",
      data: res,
      warnings,
      humanText: `已刷新 ${res.refreshedSourceIds.length} 个关注来源，发现 ${res.uncollectedDiscoveries.length} 项未收藏新增 Skill：\n${table}`,
    };
  }

  if (sub === "unfollow" || sub === "follow") {
    const rawId = args[1];
    if (!rawId || rawId.startsWith("-") || args.length > 2) {
      throw new StudioError("INVALID_ARGUMENT", `用法: skill-studio source ${sub} <source-id>`);
    }
    const sourceId = SourceIdSchema.parse(rawId);
    const followed = sub === "follow";
    const res = await setSourceFollowedWithDiscovery(ctx, { sourceId, followed });
    const source = res.source;
    const discoveredCount = res.refresh?.uncollectedDiscoveries.length ?? 0;
    return {
      command: `source ${sub}`,
      data: res,
      warnings: (res.refresh?.errors ?? []).map(
        (err) => `来源 ${err.sourceId} 刷新失败 [${err.errorCategory}]: ${err.message}`,
      ),
      humanText: followed
        ? `已开启关注来源 ${source.sourceId} (${source.locator})，当前未收藏新发现 ${discoveredCount} 项`
        : `已取消关注来源 ${source.sourceId} (${source.locator})`,
    };
  }

  throw new StudioError(
    "INVALID_ARGUMENT",
    `未知 source 子命令: "${sub}"（支持 add | list | refresh | unfollow | follow）`,
  );
}
