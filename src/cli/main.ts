import { parseArgs } from "node:util";
import {
  createSkill,
  DOCTOR_DEFAULT_TARGETS,
  doctorSkills,
  installSkills,
  listSkills,
  parseScope,
  parseSkillKind,
  resolveCommandTargets,
  syncSkillVersions,
  uninstallSkills,
  validateSkills,
} from "./commands.js";

function writeOut(line: string): void {
  process.stdout.write(`${line}\n`);
}

function writeErr(line: string): void {
  process.stderr.write(`${line}\n`);
}

function formatTargetLabel(target: string, sharedTargets: readonly string[]): string {
  return sharedTargets.length > 1 ? `${target} (shared: ${sharedTargets.join(",")})` : target;
}

function printHelp(): void {
  writeOut(`agent-skills CLI

用法:
  skills <command> [names...] [options]

命令:
  create <name>       创建新 Skill 骨架（同时在 evals/ 创建评估骨架）
  list                列出 skills/ 下所有 Skill 及安装状态
  install [names...]  软链接安装到目标目录（默认 codex,claude，遇冲突整组中止）
  uninstall [names...] 仅卸载指向本仓库的受管软链接
  validate [names...] 校验 Skill 结构、调用策略同步与版本一致性
  doctor              只读巡检目标目录中的受管链接、失效链接、遮蔽与冲突
  version-sync [names...] 将 package.json 版本同步至 SKILL.md 与 evals.json

选项:
  --all               作用于全部 Skill（install / uninstall）
  --target <list>     逗号分隔的目标：codex,claude,antigravity,agents（与 --all-targets 互斥）
  --all-targets       作用于全部一等宿主：codex,claude,antigravity
  --scope <scope>     作用域：global（默认）或 project
  --project <dir>     目标项目目录（仅与 --scope project 配合使用，默认当前目录）
  --dry-run           仅预览，不写入磁盘
  --kind <kind>       指定新 Skill 类型：guidance（默认）、audit、scaffold、automation（create）
  --user-invoked      将新 Skill 设为仅人工调用（create）
  --description <txt> 指定新 Skill 描述（create）
  --skip-validate     安装前跳过静态校验（install）
  --partial           遇单目标冲突时允许继续安装其他无冲突目标（install）
  --strict            严格模式：任何 warning 均视为校验失败（validate）
  --fail-on-issues    巡检发现失效链接或跨目标问题时返回退出码 1（doctor）
  --check             只读检查是否存在版本漂移，失步时返回退出码 1（version-sync）
  --no-sync-evals     仅同步 SKILL.md，不修改 evals/<name>/evals.json（version-sync）
  --json              输出 JSON 格式
  --help              显示帮助
`);
}

function run(): number {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === "--help" || command === "-h") {
    printHelp();
    return 0;
  }

  const subArgs = args.slice(1).filter((token) => token !== "--");
  const parsed = parseArgs({
    args: subArgs,
    allowPositionals: true,
    options: {
      all: { type: "boolean", default: false },
      target: { type: "string", multiple: true },
      "all-targets": { type: "boolean", default: false },
      scope: { type: "string" },
      project: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      kind: { type: "string" },
      "user-invoked": { type: "boolean", default: false },
      description: { type: "string" },
      "skip-validate": { type: "boolean", default: false },
      partial: { type: "boolean", default: false },
      strict: { type: "boolean", default: false },
      "fail-on-issues": { type: "boolean", default: false },
      check: { type: "boolean", default: false },
      "no-sync-evals": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });

  if (parsed.values.help) {
    printHelp();
    return 0;
  }

  const jsonOutput = parsed.values.json;
  const dryRun = parsed.values["dry-run"];
  const allTargets = parsed.values["all-targets"];
  const positionals = parsed.positionals;

  switch (command) {
    case "create": {
      const name = positionals[0];
      if (!name) {
        writeErr("错误: create 命令需要提供 Skill 名称");
        return 1;
      }
      const kind = parseSkillKind(parsed.values.kind);
      const result = createSkill({
        name,
        kind,
        description: parsed.values.description,
        userInvoked: parsed.values["user-invoked"],
        dryRun,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(result, null, 2));
      } else {
        writeOut(
          `${dryRun ? "[dry-run] 计划创建" : "已创建"} Skill "${result.name}" (${result.kind}, ${result.userInvoked ? "user-invoked" : "model-invoked"}):`,
        );
        for (const file of result.plannedPaths) {
          writeOut(`  - ${file}`);
        }
      }
      return 0;
    }

    case "list": {
      const targets = resolveCommandTargets({
        rawTargets: parsed.values.target,
        allTargets,
      });
      const scope = parseScope(parsed.values.scope);
      const items = listSkills({
        targets,
        scope,
        projectDir: parsed.values.project,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(items, null, 2));
      } else if (items.length === 0) {
        writeOut("当前 skills/ 目录尚无 Skill。");
      } else {
        for (const item of items) {
          const targetSummary = Object.entries(item.targets)
            .map(([target, state]) => `${target}:${state}`)
            .join(" ");
          writeOut(
            `- ${item.name} (v${item.version}, ${item.kind}, ${item.invocation}) [${targetSummary}]${item.parseError ? ` ! ${item.parseError}` : ""}`,
          );
        }
      }
      return 0;
    }

    case "install": {
      const targets = resolveCommandTargets({
        rawTargets: parsed.values.target,
        allTargets,
      });
      const scope = parseScope(parsed.values.scope);
      const result = installSkills({
        names: positionals,
        all: parsed.values.all,
        targets,
        scope,
        projectDir: parsed.values.project,
        dryRun,
        skipValidate: parsed.values["skip-validate"],
        allowPartial: parsed.values.partial,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(result, null, 2));
      } else if (result.actions.length === 0) {
        writeOut("无可安装的 Skill。");
      } else {
        for (const action of result.actions) {
          const label = formatTargetLabel(action.target, action.sharedTargets);
          writeOut(
            `[${action.status}] ${action.skill} -> ${label} (${action.entryPath})${action.reason ? `: ${action.reason}` : ""}`,
          );
        }
      }
      return result.hasConflicts ? 1 : 0;
    }

    case "uninstall": {
      const targets = resolveCommandTargets({
        rawTargets: parsed.values.target,
        allTargets,
      });
      const scope = parseScope(parsed.values.scope);
      const result = uninstallSkills({
        names: positionals,
        all: parsed.values.all,
        targets,
        scope,
        projectDir: parsed.values.project,
        dryRun,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(result, null, 2));
      } else if (result.actions.length === 0) {
        writeOut("无可卸载的受管链接。");
      } else {
        for (const action of result.actions) {
          const label = formatTargetLabel(action.target, action.sharedTargets);
          writeOut(
            `[${action.status}] ${action.skill} -> ${label} (${action.entryPath})${action.reason ? `: ${action.reason}` : ""}`,
          );
        }
      }
      return result.hasConflicts ? 1 : 0;
    }

    case "validate": {
      const result = validateSkills({
        names: positionals,
        strict: parsed.values.strict,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(result, null, 2));
      } else if (result.checkedSkills.length === 0) {
        writeOut("当前 skills/ 目录尚无待校验 Skill。");
      } else {
        for (const issue of result.issues) {
          const location = issue.file ? ` [${issue.file}]` : "";
          writeOut(
            `[${issue.severity}] ${issue.skill} (${issue.rule})${location}: ${issue.message}`,
          );
        }
        writeOut(
          `校验完成${result.strict ? " (strict)" : ""}：共 ${result.checkedSkills.length} 个 Skill，${result.issues.filter((i) => i.severity === "error").length} 个错误，${result.issues.filter((i) => i.severity === "warning").length} 个警告。`,
        );
      }
      return result.ok ? 0 : 1;
    }

    case "doctor": {
      const targets = resolveCommandTargets({
        rawTargets: parsed.values.target,
        allTargets,
        defaultTargets: DOCTOR_DEFAULT_TARGETS,
      });
      const scope = parseScope(parsed.values.scope);
      const report = doctorSkills({
        targets,
        scope,
        projectDir: parsed.values.project,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(report, null, 2));
      } else {
        writeOut(`巡检范围 (${report.scope}): ${report.targets.join(", ")}`);
        writeOut(
          `统计: 受管=${report.summary.linkedManaged} 失效受管=${report.summary.staleManaged} 失效外部=${report.summary.brokenExternal} 外部软链=${report.summary.externalSymlinks} 物理目录=${report.summary.realDirs}`,
        );
        for (const issue of report.crossTargetIssues) {
          writeOut(`[${issue.kind}] ${issue.name}: ${issue.details}`);
        }
        for (const entry of report.entries) {
          if (entry.state === "stale-managed" || entry.state === "broken-external") {
            writeOut(
              `[${entry.state}] ${entry.target}/${entry.name} -> ${entry.rawLinkTarget ?? "unknown"}`,
            );
          }
        }
      }
      return parsed.values["fail-on-issues"] && report.hasIssues ? 1 : 0;
    }

    case "version-sync": {
      const result = syncSkillVersions({
        names: positionals,
        dryRun,
        check: parsed.values.check,
        syncEvals: !parsed.values["no-sync-evals"],
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(result, null, 2));
      } else if (result.actions.length === 0) {
        writeOut("当前 skills/ 目录尚无待同步 Skill。");
      } else {
        for (const action of result.actions) {
          const changedParts = [
            action.skillMdChanged ? "SKILL.md" : null,
            action.evalsChanged ? "evals.json" : null,
          ].filter(Boolean);
          const suffix = changedParts.length > 0 ? ` (${changedParts.join(", ")})` : "";
          writeOut(`[${action.status}] ${action.skill} -> v${action.version}${suffix}`);
        }
      }
      return result.inSync ? 0 : 1;
    }

    default:
      writeErr(`错误: 未知命令 "${command}"`);
      printHelp();
      return 1;
  }
}

try {
  process.exitCode = run();
} catch (error) {
  writeErr(`错误: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
