import fs from "node:fs";
import path from "node:path";
import { listAllSkillDirNames } from "../core/discovery.js";
import { parseFrontmatter, parseYamlObject } from "../lib/frontmatter.js";
import { getEvalsDir, getSkillsDir, isPathInside } from "../lib/paths.js";
import { evalsFileSchema } from "../schemas/evals.js";
import {
  openAiYamlSchema,
  skillFrontmatterSchema,
  skillNameSchema,
  skillPackageJsonSchema,
} from "../schemas/skill.js";

export interface ValidationIssue {
  skill: string;
  rule: string;
  severity: "error" | "warning";
  message: string;
  file?: string;
}

export interface ValidateOptions {
  repoRoot: string;
  names?: string[];
  strict?: boolean;
}

export interface ValidateResult {
  checkedSkills: string[];
  issues: ValidationIssue[];
  strict: boolean;
  ok: boolean;
}

const MAX_SKILL_BODY_LINES = 500;
const MIN_DESCRIPTION_LENGTH = 20;
const BINARY_PROBE_BYTES = 8192;

const ABS_PATH_PATTERNS: RegExp[] = [
  /file:\/\/\/(?:Users|home)\/[^\s)"'`]+/g,
  /(?<![A-Za-z0-9._-])\/(?:Users|home)\/[A-Za-z0-9._-]+\/[^\s)"'`]*/g,
  /[A-Za-z]:\\Users\\[^\s)"'`]+/g,
];

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "私钥块",
    regex: /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+|DSA\s+|PGP\s+)?PRIVATE\s+KEY-----/,
  },
  {
    label: "AWS Access Key",
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    label: "GitHub Token",
    regex: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/,
  },
  {
    label: "API Secret Key",
    regex: /\bsk-[A-Za-z0-9_-]{20,}\b/,
  },
];

const UNSAFE_SHELL_REGEX = /\bshell\s*:\s*true\b/;
const XML_TAG_REGEX = /<\/?[A-Za-z][A-Za-z0-9_-]*(?:\s[^>]*)?>/;
const CLAUDE_SKILL_DIR_REGEX = /\$\{CLAUDE_SKILL_DIR\}/;
const STATIC_IMPORT_REGEX =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".svgz",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".mp4",
  ".mov",
  ".wasm",
  ".exe",
  ".bin",
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripMarkdownCode(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
}

function isBinaryFile(fullPath: string): boolean {
  const ext = path.extname(fullPath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) {
    return true;
  }
  const fd = fs.openSync(fullPath, "r");
  try {
    const buffer = Buffer.alloc(BINARY_PROBE_BYTES);
    const bytesRead = fs.readSync(fd, buffer, 0, BINARY_PROBE_BYTES, 0);
    return buffer.subarray(0, bytesRead).includes(0);
  } finally {
    fs.closeSync(fd);
  }
}

interface WalkResult {
  files: string[];
  symlinks: string[];
}

function walkSkillEntries(dir: string): WalkResult {
  if (!fs.existsSync(dir)) {
    return { files: [], symlinks: [] };
  }
  const files: string[] = [];
  const symlinks: string[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      symlinks.push(fullPath);
    } else if (entry.isDirectory()) {
      const nested = walkSkillEntries(fullPath);
      files.push(...nested.files);
      symlinks.push(...nested.symlinks);
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return { files, symlinks };
}

function validateMarkdownLinks(
  skillDir: string,
  skillName: string,
  markdown: string,
  relFile: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const sanitized = stripMarkdownCode(markdown);
  const linkRegex = /\[[^\]]+\]\(([^)#]+)(?:#[^)]*)?\)/g;

  for (const match of sanitized.matchAll(linkRegex)) {
    const rawTarget = match[1]?.trim();
    if (!rawTarget) continue;
    if (
      rawTarget.startsWith("http://") ||
      rawTarget.startsWith("https://") ||
      rawTarget.startsWith("mailto:")
    ) {
      continue;
    }
    if (path.isAbsolute(rawTarget)) {
      issues.push({
        skill: skillName,
        rule: "portability-no-absolute-link",
        severity: "error",
        file: relFile,
        message: `包含绝对路径链接: "${rawTarget}"`,
      });
      continue;
    }
    const baseDir = path.dirname(path.join(skillDir, relFile));
    const resolved = path.resolve(baseDir, rawTarget);
    if (!isPathInside(resolved, skillDir) && resolved !== skillDir) {
      issues.push({
        skill: skillName,
        rule: "portability-escape",
        severity: "error",
        file: relFile,
        message: `相对引用越出 Skill 目录: "${rawTarget}"`,
      });
      continue;
    }
    if (!fs.existsSync(resolved)) {
      issues.push({
        skill: skillName,
        rule: "link-exists",
        severity: "error",
        file: relFile,
        message: `引用的本地路径不存在: "${rawTarget}"`,
      });
    }
  }

  return issues;
}

function validateHostSyntaxPortability(skillName: string, body: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (CLAUDE_SKILL_DIR_REGEX.test(body)) {
    issues.push({
      skill: skillName,
      rule: "portability-no-host-syntax",
      severity: "error",
      file: "SKILL.md",
      message: `SKILL.md 正文严禁硬编码 Claude 专属变量 \${CLAUDE_SKILL_DIR}，请改用相对本 Skill 目录说明`,
    });
  }

  const codexInvokeRegex = new RegExp(
    `(?<![A-Za-z0-9_-])\\$${escapeRegExp(skillName)}(?![a-z0-9-])`,
  );
  if (codexInvokeRegex.test(body)) {
    issues.push({
      skill: skillName,
      rule: "portability-no-host-syntax",
      severity: "warning",
      file: "SKILL.md",
      message: `SKILL.md 正文出现 Codex 专属调用语法 "$${skillName}"，建议保持三端调用语法中立（仅放 agents/openai.yaml）`,
    });
  }

  return issues;
}

function validateAbsPaths(skillName: string, content: string, relFile: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const pattern of ABS_PATH_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(content);
    if (match) {
      issues.push({
        skill: skillName,
        rule: "portability-no-abs-path",
        severity: "error",
        file: relFile,
        message: `检测到硬编码本机绝对路径: "${match[0]}"`,
      });
      break;
    }
  }
  return issues;
}

function validateSecrets(skillName: string, content: string, relFile: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const { label, regex } of SECRET_PATTERNS) {
    if (regex.test(content)) {
      issues.push({
        skill: skillName,
        rule: "secret-scan",
        severity: "error",
        file: relFile,
        message: `检测到疑似敏感信息（${label}），严禁入库`,
      });
    }
  }
  return issues;
}

function validateScriptFile(
  skillDir: string,
  skillName: string,
  fullPath: string,
  relFile: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const ext = path.extname(fullPath);

  if (ext === ".ts" || ext === ".tsx" || ext === ".mts" || ext === ".cts") {
    issues.push({
      skill: skillName,
      rule: "script-no-raw-ts",
      severity: "error",
      file: relFile,
      message: "scripts/ 下禁止直接交付未编译 TypeScript，请打包为自包含 ESM .mjs",
    });
    return issues;
  }

  if (ext !== ".mjs" && ext !== ".js" && ext !== ".cjs") {
    return issues;
  }

  const content = fs.readFileSync(fullPath, "utf8");
  if (UNSAFE_SHELL_REGEX.test(content)) {
    issues.push({
      skill: skillName,
      rule: "unsafe-shell",
      severity: "error",
      file: relFile,
      message: "禁止使用 shell: true，请改用参数数组安全执行外部命令",
    });
  }

  STATIC_IMPORT_REGEX.lastIndex = 0;
  for (const match of content.matchAll(STATIC_IMPORT_REGEX)) {
    const specifier = match[1] ?? match[2] ?? match[3];
    if (!specifier || specifier.startsWith("node:")) continue;

    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const resolved = path.resolve(path.dirname(fullPath), specifier);
      if (!isPathInside(resolved, skillDir)) {
        issues.push({
          skill: skillName,
          rule: "script-portability",
          severity: "error",
          file: relFile,
          message: `脚本引用越出 Skill 目录: "${specifier}"`,
        });
      }
      continue;
    }

    const pkgName = specifier.startsWith("@")
      ? specifier.split("/").slice(0, 2).join("/")
      : (specifier.split("/")[0] ?? specifier);
    issues.push({
      skill: skillName,
      rule: "script-portability",
      severity: "error",
      file: relFile,
      message: `脚本引用了外部未内联 npm 包 "${pkgName}"（自包含脚本仅允许 node:* 与 Skill 内部相对模块）`,
    });
  }

  return issues;
}

function validateEvals(
  repoRoot: string,
  skillName: string,
  expectedVersion: string | undefined,
): ValidationIssue[] {
  const evalsPath = path.join(getEvalsDir(repoRoot), skillName, "evals.json");
  if (!fs.existsSync(evalsPath)) {
    return [
      {
        skill: skillName,
        rule: "evals-baseline",
        severity: "warning",
        file: path.join("evals", skillName, "evals.json"),
        message: "尚未建立模型行为评估基线（evals/<name>/evals.json）",
      },
    ];
  }

  const relFile = path.join("evals", skillName, "evals.json");
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(evalsPath, "utf8"));
    const parsed = evalsFileSchema.safeParse(raw);
    if (!parsed.success) {
      return parsed.error.issues.map((issue) => ({
        skill: skillName,
        rule: "evals-schema",
        severity: "error",
        file: relFile,
        message: `${issue.path.join(".") || "evals"}: ${issue.message}`,
      }));
    }

    const issues: ValidationIssue[] = [];
    if (parsed.data.skill !== skillName) {
      issues.push({
        skill: skillName,
        rule: "evals-schema",
        severity: "error",
        file: relFile,
        message: `evals.json 的 skill ("${parsed.data.skill}") 与目标 Skill ("${skillName}") 不一致`,
      });
    }
    if (expectedVersion && parsed.data.version !== expectedVersion) {
      issues.push({
        skill: skillName,
        rule: "evals-baseline",
        severity: "warning",
        file: relFile,
        message: `evals.json 版本 (${parsed.data.version}) 落后或不同于当前 Skill 版本 (${expectedVersion})`,
      });
    }
    return issues;
  } catch (error) {
    return [
      {
        skill: skillName,
        rule: "evals-schema",
        severity: "error",
        file: relFile,
        message: `evals.json 解析失败: ${error instanceof Error ? error.message : String(error)}`,
      },
    ];
  }
}

export function validateSkillRepository(options: ValidateOptions): ValidateResult {
  const skillsDir = getSkillsDir(options.repoRoot);
  const strict = options.strict ?? false;
  const checkedSkills =
    options.names && options.names.length > 0
      ? [
          ...new Set(
            options.names.map((raw) => {
              const parsed = skillNameSchema.safeParse(raw);
              if (!parsed.success) {
                throw new Error(
                  `${parsed.error.issues[0]?.message ?? "非法 Skill 名称"}: "${raw}"`,
                );
              }
              return parsed.data;
            }),
          ),
        ]
      : listAllSkillDirNames(options.repoRoot);

  const issues: ValidationIssue[] = [];

  for (const name of checkedSkills) {
    const skillDir = path.join(skillsDir, name);
    const skillMdPath = path.join(skillDir, "SKILL.md");

    if (!fs.existsSync(skillMdPath)) {
      issues.push({
        skill: name,
        rule: "skill-md-exists",
        severity: "error",
        file: "SKILL.md",
        message: "缺少 SKILL.md 文件（禁止在 skills/ 下保留孤儿目录）",
      });
      continue;
    }

    if (fs.existsSync(path.join(skillDir, "evals"))) {
      issues.push({
        skill: name,
        rule: "no-evals-in-runtime",
        severity: "error",
        file: "evals",
        message: "禁止在 skills/<name>/ 内放置 evals/，请移至仓库根 evals/<name>/（ADR-0004）",
      });
    }

    let disableModelInvocation = false;
    let frontmatterVersion: string | undefined;
    let packageVersion: string | undefined;

    // 1. SKILL.md frontmatter + size + links + cross-host syntax
    try {
      const skillMdRaw = fs.readFileSync(skillMdPath, "utf8");
      const { data, body } = parseFrontmatter(skillMdRaw);
      const parsed = skillFrontmatterSchema.safeParse(data);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          issues.push({
            skill: name,
            rule: "frontmatter-schema",
            severity: "error",
            file: "SKILL.md",
            message: `${issue.path.join(".") || "frontmatter"}: ${issue.message}`,
          });
        }
      } else {
        if (parsed.data.name !== name) {
          issues.push({
            skill: name,
            rule: "frontmatter-name-match",
            severity: "error",
            file: "SKILL.md",
            message: `Frontmatter name ("${parsed.data.name}") 与目录名 ("${name}") 不一致`,
          });
        }
        if (XML_TAG_REGEX.test(parsed.data.name) || XML_TAG_REGEX.test(parsed.data.description)) {
          issues.push({
            skill: name,
            rule: "frontmatter-no-xml",
            severity: "warning",
            file: "SKILL.md",
            message: "name 或 description 中应避免使用 XML 标签",
          });
        }
        if (parsed.data.description.length < MIN_DESCRIPTION_LENGTH) {
          issues.push({
            skill: name,
            rule: "description-quality",
            severity: "warning",
            file: "SKILL.md",
            message: `description 过短（${parsed.data.description.length} 字符），建议补充适用场景与触发条件`,
          });
        }
        disableModelInvocation = parsed.data["disable-model-invocation"] === true;
        if (typeof parsed.data.metadata?.version === "string") {
          frontmatterVersion = parsed.data.metadata.version;
        }
      }

      const bodyLines = body.split(/\r?\n/).length;
      if (bodyLines > MAX_SKILL_BODY_LINES) {
        issues.push({
          skill: name,
          rule: "skill-md-size",
          severity: "warning",
          file: "SKILL.md",
          message: `SKILL.md 正文共 ${bodyLines} 行（建议 <= ${MAX_SKILL_BODY_LINES} 行），请将细则拆入 references/`,
        });
      }

      issues.push(...validateMarkdownLinks(skillDir, name, body, "SKILL.md"));
      issues.push(...validateHostSyntaxPortability(name, body));
    } catch (error) {
      issues.push({
        skill: name,
        rule: "frontmatter-parse",
        severity: "error",
        file: "SKILL.md",
        message: error instanceof Error ? error.message : String(error),
      });
    }

    // 2. package.json checks
    const pkgPath = path.join(skillDir, "package.json");
    if (!fs.existsSync(pkgPath)) {
      issues.push({
        skill: name,
        rule: "package-json-exists",
        severity: "error",
        file: "package.json",
        message: "缺少极简 package.json（ADR-0002 独立版本管理要求）",
      });
    } else {
      try {
        const rawPkg: unknown = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
        const parsedPkg = skillPackageJsonSchema.safeParse(rawPkg);
        if (!parsedPkg.success) {
          for (const issue of parsedPkg.error.issues) {
            issues.push({
              skill: name,
              rule: "package-json-schema",
              severity: "error",
              file: "package.json",
              message: `${issue.path.join(".") || "package.json"}: ${issue.message}`,
            });
          }
        } else {
          packageVersion = parsedPkg.data.version;
          if (
            parsedPkg.data.devDependencies &&
            Object.keys(parsedPkg.data.devDependencies).length > 0
          ) {
            issues.push({
              skill: name,
              rule: "decoupled-dev-deps",
              severity: "error",
              file: "package.json",
              message: "skills/<name>/package.json 严禁声明 devDependencies",
            });
          }
          if (
            (parsedPkg.data.dependencies && Object.keys(parsedPkg.data.dependencies).length > 0) ||
            (parsedPkg.data.peerDependencies &&
              Object.keys(parsedPkg.data.peerDependencies).length > 0)
          ) {
            issues.push({
              skill: name,
              rule: "decoupled-runtime-deps",
              severity: "error",
              file: "package.json",
              message:
                "skills/<name>/package.json 严禁声明未内联外部运行时 dependencies/peerDependencies（ADR-0002 / 宪章 II）",
            });
          }
          if (frontmatterVersion && frontmatterVersion !== parsedPkg.data.version) {
            issues.push({
              skill: name,
              rule: "version-sync",
              severity: "error",
              file: "SKILL.md",
              message: `SKILL.md metadata.version (${frontmatterVersion}) 与 package.json version (${parsedPkg.data.version}) 不一致`,
            });
          }
          if (!frontmatterVersion) {
            issues.push({
              skill: name,
              rule: "version-sync",
              severity: "warning",
              file: "SKILL.md",
              message: `建议在 SKILL.md metadata.version 中声明与 package.json 一致的版本 (${parsedPkg.data.version})`,
            });
          }
        }
      } catch (error) {
        issues.push({
          skill: name,
          rule: "package-json-parse",
          severity: "error",
          file: "package.json",
          message: `package.json 解析失败: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }

    // 3. Dual-harness invocation sync (agents/openai.yaml)
    const openAiYamlPath = path.join(skillDir, "agents", "openai.yaml");
    if (fs.existsSync(openAiYamlPath)) {
      try {
        const rawYaml = parseYamlObject(
          fs.readFileSync(openAiYamlPath, "utf8"),
          "agents/openai.yaml",
        );
        const parsedYaml = openAiYamlSchema.safeParse(rawYaml);
        if (!parsedYaml.success) {
          for (const issue of parsedYaml.error.issues) {
            issues.push({
              skill: name,
              rule: "openai-yaml-schema",
              severity: "error",
              file: "agents/openai.yaml",
              message: `${issue.path.join(".") || "openai.yaml"}: ${issue.message}`,
            });
          }
        } else {
          const allowImplicit = parsedYaml.data.policy?.allow_implicit_invocation;
          if (disableModelInvocation && allowImplicit !== false) {
            issues.push({
              skill: name,
              rule: "invocation-sync",
              severity: "error",
              file: "agents/openai.yaml",
              message:
                "disable-model-invocation: true 必须与 agents/openai.yaml 的 policy.allow_implicit_invocation: false 同步",
            });
          }
          if (!disableModelInvocation && allowImplicit === false) {
            issues.push({
              skill: name,
              rule: "invocation-sync",
              severity: "error",
              file: "SKILL.md",
              message:
                "agents/openai.yaml 设置了 allow_implicit_invocation: false，必须同步设置 SKILL.md 的 disable-model-invocation: true",
            });
          }
        }
      } catch (error) {
        issues.push({
          skill: name,
          rule: "openai-yaml-parse",
          severity: "error",
          file: "agents/openai.yaml",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } else if (disableModelInvocation) {
      issues.push({
        skill: name,
        rule: "invocation-sync",
        severity: "error",
        file: "agents/openai.yaml",
        message:
          "user-invoked Skill 必须提供 agents/openai.yaml 并设置 policy.allow_implicit_invocation: false",
      });
    }

    // 4. Walk entries: reject internal symlinks, scan all scripts/ segments and all non-binary text files
    const walked = walkSkillEntries(skillDir);
    for (const symlinkPath of walked.symlinks) {
      const relFile = path.relative(skillDir, symlinkPath);
      issues.push({
        skill: name,
        rule: "portability-no-internal-symlink",
        severity: "error",
        file: relFile,
        message: "Skill 内部禁止包含符号链接（会破坏独立复制与插件缓存可移植性）",
      });
    }

    for (const fullPath of walked.files) {
      const relFile = path.relative(skillDir, fullPath);
      const ext = path.extname(fullPath);

      if (relFile.split(path.sep).includes("scripts")) {
        issues.push(...validateScriptFile(skillDir, name, fullPath, relFile));
      }

      if (!isBinaryFile(fullPath)) {
        const content = fs.readFileSync(fullPath, "utf8");
        issues.push(...validateAbsPaths(name, content, relFile));
        issues.push(...validateSecrets(name, content, relFile));
        if (ext === ".md" && relFile !== "SKILL.md") {
          issues.push(...validateMarkdownLinks(skillDir, name, content, relFile));
        }
      }
    }

    // 5. Evals baseline check (repo-root evals/<name>/evals.json)
    issues.push(...validateEvals(options.repoRoot, name, packageVersion ?? frontmatterVersion));
  }

  const ok = strict ? issues.length === 0 : !issues.some((issue) => issue.severity === "error");

  return {
    checkedSkills,
    issues,
    strict,
    ok,
  };
}
