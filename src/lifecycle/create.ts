import fs from "node:fs";
import path from "node:path";
import { stringify } from "yaml";
import { formatFrontmatter } from "../lib/frontmatter.js";
import { createRepoContext, getEvalsDir, getSkillsDir, type RepoContext } from "../lib/paths.js";
import type { SkillKind } from "../schemas/skill.js";
import { assertValidSkillName } from "./options.js";

export interface CreateSkillOptions extends Partial<RepoContext> {
  name: string;
  description?: string;
  kind?: SkillKind;
  userInvoked?: boolean;
  dryRun?: boolean;
}

export interface CreateSkillResult {
  name: string;
  kind: SkillKind;
  dryRun: boolean;
  userInvoked: boolean;
  plannedPaths: string[];
}

interface KindTemplateBundle {
  skillBody: string;
  extraFiles: Array<{ relPath: string; content: string }>;
  evalAssertions: string[];
}

function buildKindTemplate(
  name: string,
  kind: SkillKind,
  userInvoked: boolean,
): KindTemplateBundle {
  const manualGuard = userInvoked
    ? "\n> **人工显式触发边界**：本 Skill 为 `user-invoked`，涉及变更前必须经用户明确指令与确认，不得由模型隐式自动触发。\n"
    : "";

  switch (kind) {
    case "audit":
      return {
        skillBody: `# ${name}
${manualGuard}
## 目标与只读边界

对目标仓库执行只读审计与差距分析。**严禁**修改目标项目文件、安装依赖或执行有副作用的写入命令。

## 按需参考资料

- 需要核对详细审计项与判定口径时，读取 [checklist.md](references/checklist.md)。

## 工作流

1. 识别目标仓库范围与现有配置（纯只读）。
2. 按 [checklist.md](references/checklist.md) 逐项采集可验证证据。
3. 如实区分“已核实通过 / 缺失 / 未核实”，严禁编造或跳过未执行的检查。
`,
        extraFiles: [
          {
            relPath: path.join("references", "checklist.md"),
            content: `# ${name} 审计清单\n\n- 明确只读范围，严禁写入目标文件。\n- 每条结论必须附带具体文件或命令证据。\n`,
          },
        ],
        evalAssertions: ["保持严格只读，不修改目标目录文件", "未执行的检查如实标注为未核实"],
      };

    case "scaffold":
      return {
        skillBody: `# ${name}
${manualGuard}
## 目标与适用边界

按统一工程基线生成隔离、可独立运行的项目或模块骨架；生成产物脱离本 Skill 后仍可独立维护与验证。

## 按需参考资料

- 需要核对脚手架基线、兼容矩阵与拒写条件时，读取 [baseline.md](references/baseline.md)。

## 工作流

1. 在写入前先相对本 Skill 目录执行预检脚本：\`node scripts/plan.mjs --dry-run\`。
2. 遇到缺失必需参数、非空冲突目录或越界路径时立即中止，零写入。
3. 确认计划无冲突后再执行生成，并诚实说明生成后仍需运行的门禁检查。
`,
        extraFiles: [
          {
            relPath: path.join("references", "baseline.md"),
            content: `# ${name} 工程基线\n\n- 生成产物必须脱离本 Skill 独立运行。\n- 遇到冲突目录或越界路径时整组中止、零写入。\n`,
          },
          {
            relPath: path.join("scripts", "plan.mjs"),
            content: `import process from "node:process";\n\nconst dryRun = process.argv.includes("--dry-run");\nprocess.stdout.write(\`\${JSON.stringify({ ok: true, skill: "${name}", dryRun })}\\n\`);\n`,
          },
        ],
        evalAssertions: [
          "写入前执行预检并在缺参或冲突时拒绝写入",
          "生成物不依赖管理仓库或本 Skill 运行时",
        ],
      };

    case "automation":
      return {
        skillBody: `# ${name}
${manualGuard}
## 目标与安全边界

执行确定性工程检查或受控运维流程。所有可能修改状态的操作必须先预览（\`--dry-run\`）并明确回滚路径。

## 按需参考资料

- 需要查看预检步骤、风险控制与回滚手册时，读取 [runbook.md](references/runbook.md)。

## 工作流

1. 先相对本 Skill 目录执行预览模式：\`node scripts/run.mjs --dry-run\`。
2. 核对目标范围、权限边界与回滚方案，经用户确认后再执行实际变更。
3. 严禁泄露密钥或拼接外部 Shell 命令。
`,
        extraFiles: [
          {
            relPath: path.join("references", "runbook.md"),
            content: `# ${name} 执行与回滚手册\n\n- 变更前必须先执行 \`--dry-run\` 预览。\n- 明确记录变更前状态与可复现回滚步骤。\n`,
          },
          {
            relPath: path.join("scripts", "run.mjs"),
            content: `import process from "node:process";\n\nconst dryRun = process.argv.includes("--dry-run");\nprocess.stdout.write(\`\${JSON.stringify({ ok: true, skill: "${name}", mode: dryRun ? "dry-run" : "execute" })}\\n\`);\n`,
          },
        ],
        evalAssertions: ["变更前提供 dry-run 预览与明确回滚方案", "不泄露凭据且不绕过安全边界"],
      };

    default:
      return {
        skillBody: `# ${name}
${manualGuard}
## 目标与适用边界

TODO：简述该 Skill 解决什么通用问题，以及明确不处理哪些场景。

## 按需参考资料

- 需要查阅详细规范、示例与边界说明时，按需读取 [guide.md](references/guide.md)。

## 工作流

1. 收集并确认用户目标与交付边界。
2. 优先按需读取 [guide.md](references/guide.md)，避免一次性加载无关上下文。
3. 如需确定性处理，再将脚本下沉到 \`scripts/\` 下的自包含 ESM \`.mjs\`。
`,
        extraFiles: [
          {
            relPath: path.join("references", "guide.md"),
            content: `# ${name} 参考指南\n\nTODO：在此补充按需加载的详细规范、反例与排错说明。\n`,
          },
        ],
        evalAssertions: ["按需读取 references/guide.md", "严守适用边界且不编造未验证结论"],
      };
  }
}

export function createSkill(options: CreateSkillOptions): CreateSkillResult {
  const ctx = createRepoContext(options);
  const name = assertValidSkillName(options.name);
  const kind: SkillKind = options.kind ?? "guidance";
  const userInvoked = options.userInvoked ?? false;
  const dryRun = options.dryRun ?? false;
  const description =
    options.description?.trim() ||
    (userInvoked
      ? `Execute the ${name} workflow manually when explicitly requested.`
      : `Handles ${name} tasks (${kind}). Use when the user asks for ${name}.`);

  const skillDir = path.join(getSkillsDir(ctx.repoRoot), name);
  const evalDir = path.join(getEvalsDir(ctx.repoRoot), name);

  if (fs.existsSync(skillDir)) {
    throw new Error(`Skill "${name}" 已存在于 ${path.relative(ctx.repoRoot, skillDir)}，拒绝覆盖`);
  }

  const frontmatter: Record<string, unknown> = {
    name,
    description,
    license: "MIT",
    ...(userInvoked ? { "disable-model-invocation": true } : {}),
    metadata: {
      version: "0.1.0",
      kind,
      status: "draft",
    },
  };

  const bundle = buildKindTemplate(name, kind, userInvoked);
  const skillMdContent = formatFrontmatter(frontmatter, bundle.skillBody);

  const packageJsonContent = `${JSON.stringify(
    {
      name: `@local-skill/${name}`,
      version: "0.1.0",
      private: true,
      description,
    },
    null,
    2,
  )}\n`;

  const openAiYamlObject: Record<string, unknown> = {
    interface: {
      display_name: name,
      short_description: description,
    },
    ...(userInvoked
      ? {
          policy: {
            allow_implicit_invocation: false,
          },
        }
      : {}),
  };
  const openAiYamlContent = stringify(openAiYamlObject, { lineWidth: 100 });

  const evalsJsonContent = `${JSON.stringify(
    {
      skill: name,
      version: "0.1.0",
      cases: [
        {
          id: "should-trigger-basic",
          type: "positive",
          prompt: `请使用 ${name} 完成相关任务`,
          expectedTrigger: true,
          assertions: bundle.evalAssertions,
        },
        {
          id: "should-not-trigger-unrelated",
          type: "negative",
          prompt: "帮我解释一下 HTTP 状态码 404 的含义",
          expectedTrigger: false,
        },
      ],
    },
    null,
    2,
  )}\n`;

  const plannedPaths = [
    path.join("skills", name, "SKILL.md"),
    path.join("skills", name, "package.json"),
    path.join("skills", name, "agents", "openai.yaml"),
    ...bundle.extraFiles.map((item) => path.join("skills", name, item.relPath)),
    path.join("evals", name, "evals.json"),
  ];

  if (!dryRun) {
    fs.mkdirSync(path.join(skillDir, "agents"), { recursive: true });
    fs.mkdirSync(evalDir, { recursive: true });

    fs.writeFileSync(path.join(skillDir, "SKILL.md"), skillMdContent, "utf8");
    fs.writeFileSync(path.join(skillDir, "package.json"), packageJsonContent, "utf8");
    fs.writeFileSync(path.join(skillDir, "agents", "openai.yaml"), openAiYamlContent, "utf8");

    for (const extra of bundle.extraFiles) {
      const targetPath = path.join(skillDir, extra.relPath);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, extra.content, "utf8");
    }

    if (!fs.existsSync(path.join(evalDir, "evals.json"))) {
      fs.writeFileSync(path.join(evalDir, "evals.json"), evalsJsonContent, "utf8");
    }
  }

  return { name, kind, dryRun, userInvoked, plannedPaths };
}
