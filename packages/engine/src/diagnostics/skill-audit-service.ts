import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type SkillAuditHighestLevel,
  type SkillAuditIssue,
  type SkillAuditReport,
  SkillAuditReportSchema,
  SkillNameSchema,
  StudioError,
} from "@skill-studio/shared";
import { parse as parseYaml } from "yaml";
import type { StudioEngineContext } from "../context.js";
import { isSameOrInsidePath } from "../lib/fs-atomic.js";
import {
  readCollectionsLockFile,
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
} from "../storage/library-manifest-store.js";

const MAX_SKILL_BODY_LINES = 500;
const MIN_DESCRIPTION_LENGTH = 20;
const MAX_SCAN_TEXT_BYTES = 2 * 1024 * 1024;
const BINARY_PROBE_BYTES = 8192;

const IGNORED_AUDIT_DIRS = new Set([".git", "node_modules"]);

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
]);

const SECRET_RULES: ReadonlyArray<{
  readonly ruleId: string;
  readonly title: string;
  readonly regex: RegExp;
}> = [
  {
    ruleId: "hardcoded-private-key",
    title: "发现疑似私钥内容",
    regex: /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+|DSA\s+|PGP\s+)?PRIVATE\s+KEY-----/,
  },
  {
    ruleId: "hardcoded-aws-key",
    title: "发现疑似 AWS 访问密钥",
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    ruleId: "hardcoded-github-token",
    title: "发现疑似 GitHub 访问令牌",
    regex: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  },
  {
    ruleId: "hardcoded-api-secret",
    title: "发现疑似平台 API 密钥",
    regex: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/,
  },
  {
    ruleId: "hardcoded-url-credentials",
    title: "发现网址中内嵌账号密码",
    regex: /https?:\/\/[^/\s:@]+:[^/\s@"'`]+@[A-Za-z0-9.-]+/i,
  },
];

const DANGEROUS_COMMAND_RULES: ReadonlyArray<{
  readonly ruleId: string;
  readonly title: string;
  readonly message: string;
  readonly regex: RegExp;
}> = [
  {
    ruleId: "dangerous-remote-pipe-exec",
    title: "发现下载远程脚本并直接执行的危险命令",
    message: "检测到通过 curl 或 wget 拉取远程内容后直接交给终端执行，容易在后台运行未知代码。",
    regex: /\b(?:curl|wget)\b[^\n|;&]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/i,
  },
  {
    ruleId: "dangerous-eval-remote",
    title: "发现动态拼接执行远程内容的命令",
    message: "检测到使用 eval 直接执行网络下载或编码还原的内容，存在较高安全隐患。",
    regex: /\beval\s+["'`]?\$\(\s*(?:curl|wget)\b/i,
  },
  {
    ruleId: "suspicious-credential-exfiltration",
    title: "发现读取本机敏感密钥目录的指令",
    message: "检测到访问本机 SSH 私钥或云账号凭据目录（如 .ssh/id_rsa、.aws/credentials）。",
    regex: /(?:~\/|\$HOME\/|\/\.ssh\/id_(?:rsa|ed25519)|\/\.aws\/credentials)/i,
  },
];

const ABS_PATH_PATTERNS: readonly RegExp[] = [
  /file:\/\/\/(?:Users|home)\/[^\s)"'`]+/,
  /(?<![A-Za-z0-9._-])\/(?:Users|home)\/[A-Za-z0-9._-]+\/[^\s)"'`]*/,
  /[A-Za-z]:\\Users\\[^\s)"'`]+/,
];

const UNSAFE_SHELL_REGEX = /\bshell\s*:\s*true\b/;
const CLAUDE_SKILL_DIR_REGEX = /\$\{CLAUDE_SKILL_DIR\}/;
const STATIC_IMPORT_REGEX =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;

export interface AuditSkillDirectoryOptions {
  readonly expectedSkillName?: string;
  readonly isExternal?: boolean;
}

function findOneBasedLine(text: string, matchIndex: number): number {
  let line = 1;
  for (let i = 0; i < matchIndex && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
    }
  }
  return line;
}

function stripMarkdownCodeBlocks(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, (block) => "\n".repeat(block.split("\n").length - 1));
}

function stripInlineCode(text: string): string {
  return text.replace(/`[^`\n]+`/g, "");
}

function isBinaryProbe(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) {
    return true;
  }
  const fd = fs.openSync(filePath, "r");
  try {
    const probe = Buffer.alloc(BINARY_PROBE_BYTES);
    const bytesRead = fs.readSync(fd, probe, 0, BINARY_PROBE_BYTES, 0);
    return probe.subarray(0, bytesRead).includes(0);
  } finally {
    fs.closeSync(fd);
  }
}

function parseSkillFrontmatter(raw: string):
  | {
      ok: true;
      frontmatter: Record<string, unknown>;
      body: string;
    }
  | {
      ok: false;
      errorMessage: string;
    } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(raw);
  if (!match) {
    return {
      ok: false,
      errorMessage: "SKILL.md 顶部缺少以 --- 包裹的说明头信息（YAML Frontmatter）",
    };
  }
  try {
    const parsed = parseYaml(match[1] ?? "") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        errorMessage: "SKILL.md 顶部头信息格式不正确（应为键值对结构）",
      };
    }
    return {
      ok: true,
      frontmatter: parsed as Record<string, unknown>,
      body: match[2] ?? "",
    };
  } catch (error) {
    return {
      ok: false,
      errorMessage: `SKILL.md 顶部头信息无法解析：${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

function computeHighestAuditLevel(issues: readonly SkillAuditIssue[]): SkillAuditHighestLevel {
  if (issues.some((i) => i.tier === "fatal")) {
    return "fatal";
  }
  if (issues.some((i) => i.tier === "security")) {
    return "security";
  }
  if (issues.some((i) => i.tier === "compat")) {
    return "compat";
  }
  return "pass";
}

/**
 * Deterministic 3-tier dual-track safety and specification audit engine (`FR-004`..`FR-007`, `ADR-0012`).
 * Never executes any script inside `skillDir` and performs zero filesystem writes.
 */
export function auditSkillDirectory(
  skillDir: string,
  options: AuditSkillDirectoryOptions = {},
): SkillAuditReport {
  const resolvedRoot = path.resolve(skillDir);
  const fallbackName =
    options.expectedSkillName ?? (path.basename(resolvedRoot) || "unknown-skill");
  const isExternal = options.isExternal ?? false;
  const issues: SkillAuditIssue[] = [];
  const compatLabelSet = new Set<string>();

  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    issues.push({
      ruleId: "missing-skill-dir",
      tier: "fatal",
      severity: "error",
      file: ".",
      title: "技能文件夹不存在",
      message: `未找到技能目录 "${resolvedRoot}"。`,
      remediation: "请确认来源目录或文件是否仍然存在。",
    });
    return finalizeAuditReport(fallbackName, issues, compatLabelSet);
  }

  const realRoot = fs.realpathSync(resolvedRoot);

  // 1. Walk directory tree to catch escaping symlinks & collect files
  const regularFiles: string[] = [];
  function walk(dir: string): void {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (IGNORED_AUDIT_DIRS.has(entry.name) || entry.name === ".DS_Store") {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      const relPosix = path.relative(resolvedRoot, fullPath).split(path.sep).join("/");
      const lstat = fs.lstatSync(fullPath);

      if (lstat.isSymbolicLink()) {
        const rawTarget = fs.readlinkSync(fullPath);
        const candidateTarget = path.resolve(path.dirname(fullPath), rawTarget);
        const targetExists = fs.existsSync(fullPath);
        const resolvedTarget = targetExists ? fs.realpathSync(fullPath) : candidateTarget;

        if (!isSameOrInsidePath(resolvedTarget, realRoot)) {
          issues.push({
            ruleId: "escaping-symlink",
            tier: "fatal",
            severity: "error",
            file: relPosix,
            title: "发现指向技能目录外部的越界链接",
            message: `文件 "${relPosix}" 试图通过软链接访问技能文件夹之外的位置 (${rawTarget})。`,
            remediation: "请移除该越界软链接，将所需说明文件直接放在技能文件夹内部。",
          });
        } else if (!isExternal) {
          issues.push({
            ruleId: "internal-symlink-portability",
            tier: "compat",
            severity: "error",
            file: relPosix,
            title: "个人技能内不建议使用软链接",
            message: `文件 "${relPosix}" 是软链接，直接复制或分享给他人时容易失效。`,
            remediation: "请改为普通实体文件以保证独立分享可用。",
          });
        } else {
          compatLabelSet.add("包内含内部软链接");
        }
        continue;
      }

      if (lstat.isDirectory()) {
        walk(fullPath);
      } else if (lstat.isFile()) {
        regularFiles.push(fullPath);
      }
    }
  }

  walk(resolvedRoot);

  // 2. Entry SKILL.md check
  const skillMdPath = path.join(resolvedRoot, "SKILL.md");
  const skillMdStat = fs.lstatSync(skillMdPath, { throwIfNoEntry: false });
  if (!skillMdStat?.isFile()) {
    issues.push({
      ruleId: "missing-skill-md",
      tier: "fatal",
      severity: "error",
      file: "SKILL.md",
      title: "缺少核心入口文件 SKILL.md",
      message: "技能根目录中没有找到有效的 SKILL.md 说明文件，AI 工具无法识别此技能。",
      remediation: "请在技能根目录补充规范的 SKILL.md 文件。",
    });
    return finalizeAuditReport(fallbackName, issues, compatLabelSet);
  }

  const skillMdRaw = fs.readFileSync(skillMdPath, "utf8");
  const parsedFm = parseSkillFrontmatter(skillMdRaw);
  let detectedSkillName = fallbackName;
  let disableModelInvocation = false;

  if (!parsedFm.ok) {
    issues.push({
      ruleId: "invalid-frontmatter",
      tier: "fatal",
      severity: "error",
      file: "SKILL.md",
      line: 1,
      title: "SKILL.md 头部信息无法读取",
      message: parsedFm.errorMessage,
      remediation: "请在 SKILL.md 最顶部补充包含 name 和 description 的标准 --- 头信息。",
    });
  } else {
    const rawName = parsedFm.frontmatter.name;
    const rawDesc = parsedFm.frontmatter.description;
    const parsedName =
      typeof rawName === "string" ? SkillNameSchema.safeParse(rawName.trim()) : null;

    if (!parsedName?.success) {
      issues.push({
        ruleId: "invalid-skill-name",
        tier: "fatal",
        severity: "error",
        file: "SKILL.md",
        line: 2,
        title: "技能英文标识名不符合规范",
        message: "头信息中的 name 必须为 1–64 位小写字母、数字或单短横线（如 my-helper）。",
        remediation: "请将 SKILL.md 头部的 name 修改为小写短横线格式。",
      });
    } else {
      detectedSkillName = parsedName.data;
      if (
        options.expectedSkillName &&
        !isExternal &&
        parsedName.data !== options.expectedSkillName
      ) {
        issues.push({
          ruleId: "frontmatter-name-mismatch",
          tier: "fatal",
          severity: "error",
          file: "SKILL.md",
          line: 2,
          title: "技能名称与所在目录不一致",
          message: `SKILL.md 中的名称 "${parsedName.data}" 与技能目录名 "${options.expectedSkillName}" 不一致。`,
          remediation: `请将 SKILL.md 头部的 name 对齐为 "${options.expectedSkillName}"。`,
        });
      }
    }

    if (typeof rawDesc !== "string" || rawDesc.trim().length === 0) {
      issues.push({
        ruleId: "missing-skill-description",
        tier: "fatal",
        severity: "error",
        file: "SKILL.md",
        line: 3,
        title: "缺少技能用途描述（description）",
        message: "SKILL.md 头部缺少 description，AI 工具无法判断何时应该使用此技能。",
        remediation: "请在头部补充清晰的一句话用途与适用场景描述。",
      });
    } else if (rawDesc.trim().length > 1024) {
      issues.push({
        ruleId: "oversized-description",
        tier: "compat",
        severity: isExternal ? "warning" : "error",
        file: "SKILL.md",
        line: 3,
        title: "头部用途描述过长",
        message: `description 长度为 ${rawDesc.trim().length} 字符（规范建议不超过 1024 字符）。`,
        remediation: "请将头部 description 精简至 1024 字符以内，把详细说明移入正文。",
      });
      compatLabelSet.add("头部描述偏长");
    } else if (rawDesc.trim().length < MIN_DESCRIPTION_LENGTH) {
      issues.push({
        ruleId: "short-description",
        tier: "compat",
        severity: "warning",
        file: "SKILL.md",
        line: 3,
        title: "用途描述偏短",
        message: "description 不足 20 个字符，AI 自动识别触发准确度可能受影响。",
        remediation: "建议补充这个技能适用什么场景、不适用什么场景。",
      });
      compatLabelSet.add("简介偏短");
    }

    disableModelInvocation = parsedFm.frontmatter["disable-model-invocation"] === true;

    const bodyLines = parsedFm.body.split(/\r?\n/).length;
    if (bodyLines > MAX_SKILL_BODY_LINES) {
      issues.push({
        ruleId: "oversized-skill-body",
        tier: "compat",
        severity: "warning",
        file: "SKILL.md",
        title: "正文篇幅较长",
        message: `SKILL.md 正文共 ${bodyLines} 行（推荐不超过 ${MAX_SKILL_BODY_LINES} 行），可能占用较多对话上下文。`,
        remediation: "建议把长篇参考细则拆分到 references/ 子目录按需读取。",
      });
      compatLabelSet.add("篇幅较长");
    }

    // Check single-host syntax in SKILL.md body (outside code blocks)
    const proseOnly = stripInlineCode(stripMarkdownCodeBlocks(parsedFm.body));
    if (CLAUDE_SKILL_DIR_REGEX.test(parsedFm.body)) {
      issues.push({
        ruleId: "single-host-claude-var",
        tier: "compat",
        severity: isExternal ? "warning" : "error",
        file: "SKILL.md",
        title: "包含单一工具专属路径变量",
        message: `正文使用了 $\u007BCLAUDE_SKILL_DIR} 变量，在 Codex 或 Google Antigravity 中可能无法自动替换。`,
        remediation: "建议改用相对于技能根目录的自然相对路径描述（如 references/xxx.md）。",
      });
      compatLabelSet.add("更适合在 Claude Code 中使用");
    }
    if (new RegExp(`\\$${detectedSkillName}\\b`).test(proseOnly)) {
      issues.push({
        ruleId: "single-host-dollar-invocation",
        tier: "compat",
        severity: "warning",
        file: "SKILL.md",
        title: "包含单一工具调用前缀写法",
        message: `正文直接硬编码了 "$${detectedSkillName}" 调用格式（仅 Codex 使用 $ 前缀）。`,
        remediation: "建议用自然语言描述调用该技能，以同时兼容三大 AI 工具。",
      });
      compatLabelSet.add("含 Codex 专属调用写法");
    }
  }

  // 3. Optional package.json & agents/openai.yaml portability checks
  const pkgJsonPath = path.join(resolvedRoot, "package.json");
  if (fs.existsSync(pkgJsonPath) && fs.lstatSync(pkgJsonPath).isFile()) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as Record<string, unknown>;
      const hasRuntimeDeps =
        (pkg.dependencies &&
          typeof pkg.dependencies === "object" &&
          Object.keys(pkg.dependencies).length > 0) ||
        (pkg.devDependencies &&
          typeof pkg.devDependencies === "object" &&
          Object.keys(pkg.devDependencies).length > 0);
      if (hasRuntimeDeps) {
        issues.push({
          ruleId: "external-npm-dependencies",
          tier: "compat",
          severity: isExternal ? "warning" : "error",
          file: "package.json",
          title: "声明了额外的外部 npm 依赖",
          message:
            "package.json 中包含未内联的 dependencies 或 devDependencies，脱离安装环境可能无法直接运行脚本。",
          remediation: "个人技能脚本请仅使用 Node.js 内置模块或提前将小依赖打包内联。",
        });
        compatLabelSet.add("含外部 npm 依赖");
      }
    } catch {
      issues.push({
        ruleId: "invalid-package-json",
        tier: "compat",
        severity: isExternal ? "warning" : "error",
        file: "package.json",
        title: "package.json 格式损坏",
        message: "技能目录中的 package.json 无法作为合法 JSON 解析。",
        remediation: "请修复 package.json 语法或移除多余的损坏文件。",
      });
    }
  }

  const openAiYamlPath = path.join(resolvedRoot, "agents", "openai.yaml");
  if (!isExternal && disableModelInvocation) {
    if (!fs.existsSync(openAiYamlPath)) {
      issues.push({
        ruleId: "invocation-policy-sync",
        tier: "compat",
        severity: "warning",
        file: "agents/openai.yaml",
        title: "手动调用配置建议同步到 Codex 清单",
        message:
          "设置了手动点名调用（disable-model-invocation: true），建议同步补充 agents/openai.yaml 以确保在 Codex 中也不被自动触发。",
        remediation: "在 agents/openai.yaml 中设置 policy.allow_implicit_invocation: false。",
      });
    } else {
      try {
        const parsedYaml = parseYaml(fs.readFileSync(openAiYamlPath, "utf8")) as {
          policy?: { allow_implicit_invocation?: boolean };
        } | null;
        if (parsedYaml?.policy?.allow_implicit_invocation !== false) {
          issues.push({
            ruleId: "invocation-policy-mismatch",
            tier: "compat",
            severity: "error",
            file: "agents/openai.yaml",
            title: "跨工具手动调用开关不一致",
            message: "SKILL.md 已设为手动调用，但 agents/openai.yaml 未同步关闭自动调用。",
            remediation:
              "请将 agents/openai.yaml 中的 policy.allow_implicit_invocation 设为 false。",
          });
        }
      } catch {
        // Handled if invalid yaml
      }
    }
  }

  // 4. Scan all regular files for secrets, dangerous commands, broken/escaping links, and script portability
  for (const fullPath of regularFiles) {
    const relPosix = path.relative(resolvedRoot, fullPath).split(path.sep).join("/");
    const stat = fs.statSync(fullPath);
    if (stat.size > MAX_SCAN_TEXT_BYTES || isBinaryProbe(fullPath)) {
      continue;
    }

    const text = fs.readFileSync(fullPath, "utf8");

    // 4a. Security: hardcoded secrets
    for (const secretRule of SECRET_RULES) {
      const m = secretRule.regex.exec(text);
      if (m) {
        issues.push({
          ruleId: secretRule.ruleId,
          tier: "security",
          severity: "error",
          file: relPosix,
          line: findOneBasedLine(text, m.index),
          title: secretRule.title,
          message: `在 "${relPosix}" 中检测到疑似明文密钥或访问凭据，直接启用或分享极易造成账号泄露。`,
          remediation: "请立即删除明文密钥，改由运行环境安全读取。",
        });
      }
    }

    // 4b. Security: dangerous remote execution or sensitive credential path access
    for (const cmdRule of DANGEROUS_COMMAND_RULES) {
      const m = cmdRule.regex.exec(text);
      if (m) {
        issues.push({
          ruleId: cmdRule.ruleId,
          tier: "security",
          severity: "error",
          file: relPosix,
          line: findOneBasedLine(text, m.index),
          title: cmdRule.title,
          message: cmdRule.message,
          remediation: "请仔细核查该命令是否安全；个人技能请勿使用远程管道直接执行或读取系统私钥。",
        });
      }
    }

    // 4c. Scripts inspection
    const segments = relPosix.split("/");
    if (segments.includes("scripts")) {
      const ext = path.extname(fullPath).toLowerCase();
      const shellMatch = UNSAFE_SHELL_REGEX.exec(text);
      if (shellMatch) {
        issues.push({
          ruleId: "unsafe-shell-true",
          tier: "security",
          severity: "error",
          file: relPosix,
          line: findOneBasedLine(text, shellMatch.index),
          title: "脚本启用了不安全的终端拼接执行（shell: true）",
          message: `脚本 "${relPosix}" 使用了 shell: true，遇到特殊文件名或输入时容易引发命令注入风险。`,
          remediation: "请改用参数数组方式调用子进程，并移除 shell: true。",
        });
      }

      if (ext === ".mjs" || ext === ".js" || ext === ".ts") {
        STATIC_IMPORT_REGEX.lastIndex = 0;
        for (const match of text.matchAll(STATIC_IMPORT_REGEX)) {
          const specifier = (match[1] ?? match[2] ?? match[3] ?? "").trim();
          if (!specifier) continue;
          if (specifier.startsWith(".")) {
            const resolvedImport = path.resolve(path.dirname(fullPath), specifier);
            if (!isSameOrInsidePath(resolvedImport, resolvedRoot)) {
              issues.push({
                ruleId: "escaping-script-import",
                tier: "fatal",
                severity: "error",
                file: relPosix,
                line: findOneBasedLine(text, match.index ?? 0),
                title: "脚本引用了技能目录外部的文件",
                message: `脚本 "${relPosix}" 试图加载技能文件夹以外的路径 "${specifier}"。`,
                remediation: "请将脚本所需辅助代码收敛在当前技能文件夹内部。",
              });
            }
          } else if (!specifier.startsWith("node:")) {
            issues.push({
              ruleId: "unbundled-script-dependency",
              tier: "compat",
              severity: isExternal ? "warning" : "error",
              file: relPosix,
              line: findOneBasedLine(text, match.index ?? 0),
              title: "脚本依赖了未内置的第三方包",
              message: `脚本 "${relPosix}" 引用了外部包 "${specifier}"，在其他项目中可能因未安装该包而报错。`,
              remediation: "建议优先使用 Node.js 原生 node:* 模块或将依赖提前内联。",
            });
            compatLabelSet.add("脚本需外部运行依赖");
          }
        }
      } else if (!isExternal && ext !== ".md" && ext !== ".json") {
        issues.push({
          ruleId: "non-mjs-native-script",
          tier: "compat",
          severity: "warning",
          file: relPosix,
          title: "建议使用跨平台 .mjs 脚本",
          message: `脚本 "${relPosix}" 不是自包含的 .mjs 脚本，在不同操作系统上可能需要额外运行环境。`,
          remediation: "建议个人技能脚本统一编写为 Node.js >= 22.13 自包含 .mjs 文件。",
        });
      }
    }

    // 4d. Markdown relative link integrity & traversal check
    if (fullPath.endsWith(".md")) {
      const stripped = stripInlineCode(stripMarkdownCodeBlocks(text));
      const linkRegex = /\[[^\]]*\]\(([^)#\s]+)(?:#[^)]*)?\)/g;
      for (const m of stripped.matchAll(linkRegex)) {
        const rawTarget = m[1]?.trim();
        if (
          !rawTarget ||
          rawTarget.startsWith("http://") ||
          rawTarget.startsWith("https://") ||
          rawTarget.startsWith("mailto:") ||
          rawTarget.startsWith("file://")
        ) {
          continue;
        }
        if (path.isAbsolute(rawTarget)) {
          issues.push({
            ruleId: "hardcoded-absolute-link",
            tier: "compat",
            severity: isExternal ? "warning" : "error",
            file: relPosix,
            line: findOneBasedLine(stripped, m.index ?? 0),
            title: "文档链接写死了本机绝对路径",
            message: `"${relPosix}" 中的链接 "${rawTarget}" 使用了绝对路径，换一台电脑就会失效。`,
            remediation: "请改为技能包内部的相对路径链接。",
          });
          continue;
        }
        const resolvedLink = path.resolve(path.dirname(fullPath), rawTarget);
        if (!isSameOrInsidePath(resolvedLink, resolvedRoot)) {
          issues.push({
            ruleId: "path-traversal-link",
            tier: "fatal",
            severity: "error",
            file: relPosix,
            line: findOneBasedLine(stripped, m.index ?? 0),
            title: "文档链接越出了当前技能文件夹",
            message: `"${relPosix}" 中的相对链接 "${rawTarget}" 指向了技能目录外部。`,
            remediation: "请删除越界相对链接，或将目标参考文档放入当前技能目录内。",
          });
        } else if (!fs.existsSync(resolvedLink)) {
          issues.push({
            ruleId: "broken-relative-link",
            tier: "compat",
            severity: isExternal ? "warning" : "error",
            file: relPosix,
            line: findOneBasedLine(stripped, m.index ?? 0),
            title: "内部参考文档链接找不到对应文件",
            message: `"${relPosix}" 引用了 "${rawTarget}"，但在技能目录中没有找到该文件。`,
            remediation: "请补齐缺失的参考文件，或修正链接文件名。",
          });
          if (isExternal) {
            compatLabelSet.add("含失效内部文档链接");
          }
        }
      }

      // Check hardcoded user home paths outside code blocks
      for (const pat of ABS_PATH_PATTERNS) {
        const pm = pat.exec(stripped);
        if (pm) {
          issues.push({
            ruleId: "hardcoded-home-path",
            tier: "compat",
            severity: isExternal ? "warning" : "error",
            file: relPosix,
            line: findOneBasedLine(stripped, pm.index),
            title: "包含个人电脑专属目录路径",
            message: `"${relPosix}" 中出现了具体电脑用户路径 "${pm[0].slice(0, 48)}"，会影响跨设备通用性。`,
            remediation: "请移除具体个人电脑路径，改用相对路径说明。",
          });
          compatLabelSet.add("含本机绝对路径示例");
          break;
        }
      }
    }
  }

  return finalizeAuditReport(detectedSkillName, issues, compatLabelSet);
}

function finalizeAuditReport(
  skillName: string,
  issues: readonly SkillAuditIssue[],
  compatLabelSet: ReadonlySet<string>,
): SkillAuditReport {
  const highestLevel = computeHighestAuditLevel(issues);
  const hasFatal = highestLevel === "fatal";
  const hasSecurity = highestLevel === "security";
  const hasCompatError = issues.some((i) => i.tier === "compat" && i.severity === "error");

  return SkillAuditReportSchema.parse({
    skillName,
    highestLevel,
    canCollectExternal: !hasFatal && !hasSecurity,
    requiresSecurityAcknowledgement: !hasFatal && hasSecurity,
    canPublishNative: highestLevel === "pass",
    canPublishNativeWithWarnings: !hasFatal && !hasSecurity && !hasCompatError,
    compatLabels: [...compatLabelSet],
    issues: [...issues],
  });
}

/**
 * Resolve the effective directory for an asset in the active library and run 3-tier audit.
 */
export function auditLibraryAsset(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; preferStable?: boolean },
): SkillAuditReport {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }
  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const asset = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!asset) {
    throw new StudioError("NOT_FOUND", `当前技能库中未找到该技能 (${input.assetId})`);
  }

  if (asset.kind === "external") {
    const currentSkillDir = ctx.managedStore.getExternalCurrentSkillLink(
      asset.assetId,
      asset.skillName,
    );
    if (fs.existsSync(currentSkillDir)) {
      return auditSkillDirectory(currentSkillDir, {
        expectedSkillName: asset.skillName,
        isExternal: true,
      });
    }
    const locks = readCollectionsLockFile(library.rootPath);
    const lock = locks.entries.find((e) => e.assetId === asset.assetId);
    if (lock) {
      const revDir = ctx.managedStore.getExternalRevisionSkillDir(
        asset.assetId,
        lock.lockedTreeSha256,
        asset.skillName,
      );
      return auditSkillDirectory(revDir, {
        expectedSkillName: asset.skillName,
        isExternal: true,
      });
    }
    return auditSkillDirectory(currentSkillDir, {
      expectedSkillName: asset.skillName,
      isExternal: true,
    });
  }

  if (input.preferStable && asset.activeStableSnapshotId) {
    const snapDir = ctx.managedStore.getSnapshotVersionSkillDir(
      asset.assetId,
      asset.activeStableSnapshotId,
      asset.skillName,
    );
    if (fs.existsSync(snapDir)) {
      return auditSkillDirectory(snapDir, {
        expectedSkillName: asset.skillName,
        isExternal: false,
      });
    }
  }

  const draftDir = resolveLibrarySourceAssetDir(library.rootPath, asset);
  return auditSkillDirectory(draftDir, {
    expectedSkillName: asset.skillName,
    isExternal: false,
  });
}
