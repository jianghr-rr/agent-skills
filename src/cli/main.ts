import { parseArgs } from "node:util";
import {
  createSkill,
  doctorSkills,
  installSkills,
  listSkills,
  parseTargets,
  uninstallSkills,
  validateSkills,
} from "./commands.js";

function writeOut(line: string): void {
  process.stdout.write(`${line}\n`);
}

function writeErr(line: string): void {
  process.stderr.write(`${line}\n`);
}

function printHelp(): void {
  writeOut(`agent-skills CLI

用法:
  skills <command> [names...] [options]

命令:
  create <name>       创建新 Skill 骨架（同时在 evals/ 创建评估骨架）
  list                列出 skills/ 下所有 Skill 及安装状态
  install [names...]  软链接安装到目标目录（默认 codex,claude）
  uninstall [names...] 仅卸载指向本仓库的受管软链接
  validate [names...] 校验 Skill 结构、双端调用策略与版本同步
  doctor              只读巡检目标目录中的受管链接、失效链接与冲突

选项:
  --all               作用于全部 Skill（install / uninstall）
  --target <list>     逗号分隔的目标：codex,claude,agents
  --dry-run           仅预览，不写入磁盘
  --user-invoked      将新 Skill 设为仅人工调用（create）
  --description <txt> 指定新 Skill 描述（create）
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

  const parsed = parseArgs({
    args: args.slice(1),
    allowPositionals: true,
    options: {
      all: { type: "boolean", default: false },
      target: { type: "string", multiple: true },
      "dry-run": { type: "boolean", default: false },
      "user-invoked": { type: "boolean", default: false },
      description: { type: "string" },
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
  const positionals = parsed.positionals;

  switch (command) {
    case "create": {
      const name = positionals[0];
      if (!name) {
        writeErr("错误: create 命令需要提供 Skill 名称");
        return 1;
      }
      const result = createSkill({
        name,
        description: parsed.values.description,
        userInvoked: parsed.values["user-invoked"],
        dryRun,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(result, null, 2));
      } else {
        writeOut(
          `${dryRun ? "[dry-run] 计划创建" : "已创建"} Skill "${result.name}" (${result.userInvoked ? "user-invoked" : "model-invoked"}):`,
        );
        for (const file of result.plannedPaths) {
          writeOut(`  - ${file}`);
        }
      }
      return 0;
    }

    case "list": {
      const targets = parseTargets(parsed.values.target);
      const items = listSkills({ targets });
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
            `- ${item.name} (v${item.version}, ${item.invocation}) [${targetSummary}]${item.parseError ? ` ! ${item.parseError}` : ""}`,
          );
        }
      }
      return 0;
    }

    case "install": {
      const targets = parseTargets(parsed.values.target);
      const result = installSkills({
        names: positionals,
        all: parsed.values.all,
        targets,
        dryRun,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(result, null, 2));
      } else if (result.actions.length === 0) {
        writeOut("无可安装的 Skill。");
      } else {
        for (const action of result.actions) {
          writeOut(
            `[${action.status}] ${action.skill} -> ${action.target} (${action.entryPath})${action.reason ? `: ${action.reason}` : ""}`,
          );
        }
      }
      return result.hasConflicts ? 1 : 0;
    }

    case "uninstall": {
      const targets = parseTargets(parsed.values.target);
      const result = uninstallSkills({
        names: positionals,
        all: parsed.values.all,
        targets,
        dryRun,
      });
      if (jsonOutput) {
        writeOut(JSON.stringify(result, null, 2));
      } else if (result.actions.length === 0) {
        writeOut("无可卸载的受管链接。");
      } else {
        for (const action of result.actions) {
          writeOut(
            `[${action.status}] ${action.skill} -> ${action.target} (${action.entryPath})${action.reason ? `: ${action.reason}` : ""}`,
          );
        }
      }
      return result.hasConflicts ? 1 : 0;
    }

    case "validate": {
      const result = validateSkills({ names: positionals });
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
          `校验完成：共 ${result.checkedSkills.length} 个 Skill，${result.issues.filter((i) => i.severity === "error").length} 个错误，${result.issues.filter((i) => i.severity === "warning").length} 个警告。`,
        );
      }
      return result.ok ? 0 : 1;
    }

    case "doctor": {
      const targets =
        parsed.values.target && parsed.values.target.length > 0
          ? parseTargets(parsed.values.target)
          : undefined;
      const report = doctorSkills({ targets });
      if (jsonOutput) {
        writeOut(JSON.stringify(report, null, 2));
      } else {
        writeOut(`巡检目标: ${report.targets.join(", ")}`);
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
      return 0;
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
