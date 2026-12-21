import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SECRET_PATTERNS = [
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

function stripMarkdownCode(markdown) {
  return markdown.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
}

function walkFiles(dir, predicate = () => true) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, predicate));
    } else if (entry.isFile() && predicate(fullPath)) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

/**
 * Deterministic repository-wide integrity checks runnable without Python/venv:
 * 1. Markdown relative links across governance & design docs
 * 2. Spec Kit managed integration manifests (.specify/integrations/*.manifest.json) SHA-256 verification
 * 3. Secret pattern scan across non-skills source/docs/scripts/workflows
 */
export function checkRepoIntegrity(repoRoot) {
  const root = path.resolve(repoRoot);
  const errors = [];

  // 1. Markdown relative links
  const docFiles = [
    "README.md",
    "AGENTS.md",
    path.join(".specify", "memory", "constitution.md"),
    path.join("tools", "spec-kit", "README.md"),
    path.join("evals", "README.md"),
  ]
    .map((rel) => path.join(root, rel))
    .filter((filePath) => fs.existsSync(filePath));

  docFiles.push(...walkFiles(path.join(root, "docs"), (p) => p.endsWith(".md")));

  let checkedMarkdownFiles = 0;
  for (const fullPath of docFiles) {
    checkedMarkdownFiles++;
    const relFile = path.relative(root, fullPath);
    const sanitized = stripMarkdownCode(fs.readFileSync(fullPath, "utf8"));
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
        errors.push(`[doc-link] ${relFile}: 禁止绝对路径链接 "${rawTarget}"`);
        continue;
      }
      const resolved = path.resolve(path.dirname(fullPath), rawTarget);
      if (!fs.existsSync(resolved)) {
        errors.push(`[doc-link] ${relFile}: 失效相对链接 "${rawTarget}"`);
      }
    }
  }

  // 2. Spec Kit managed manifests SHA-256 verification
  const integrationsDir = path.join(root, ".specify", "integrations");
  let checkedManifestFiles = 0;
  if (fs.existsSync(integrationsDir)) {
    const manifestFiles = fs
      .readdirSync(integrationsDir)
      .filter((name) => name.endsWith(".manifest.json"))
      .sort();

    for (const manifestName of manifestFiles) {
      const manifestPath = path.join(integrationsDir, manifestName);
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        errors.push(`[speckit-manifest] ${manifestName}: JSON 解析失败 (${msg})`);
        continue;
      }

      const fileMap = parsed?.files;
      if (!fileMap || typeof fileMap !== "object") continue;

      for (const [relManagedPath, expectedSha] of Object.entries(fileMap)) {
        checkedManifestFiles++;
        const fullManagedPath = path.resolve(root, relManagedPath);
        if (!fs.existsSync(fullManagedPath)) {
          errors.push(`[speckit-manifest] ${manifestName}: 缺失受管文件 "${relManagedPath}"`);
          continue;
        }
        if (typeof expectedSha === "string" && expectedSha.length === 64) {
          const actualSha = sha256File(fullManagedPath);
          if (actualSha !== expectedSha) {
            errors.push(
              `[speckit-manifest] ${manifestName}: 受管文件 "${relManagedPath}" 校验和不匹配`,
            );
          }
        }
      }
    }
  }

  // 3. Secret scan across non-skills repository text files
  const scanRoots = ["src", "scripts", "docs", "tools", ".github"];
  let checkedSecretFiles = 0;
  for (const dirName of scanRoots) {
    for (const fullPath of walkFiles(path.join(root, dirName))) {
      const relFile = path.relative(root, fullPath);
      const buffer = fs.readFileSync(fullPath);
      if (buffer.subarray(0, 8192).includes(0)) continue;
      checkedSecretFiles++;
      const text = buffer.toString("utf8");
      for (const { label, regex } of SECRET_PATTERNS) {
        if (regex.test(text)) {
          errors.push(`[repo-secret] ${relFile}: 检测到疑似敏感信息 (${label})`);
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    checkedMarkdownFiles,
    checkedManifestFiles,
    checkedSecretFiles,
    errors,
  };
}

const isDirectCli =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectCli) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const report = checkRepoIntegrity(repoRoot);
  if (!report.ok) {
    for (const err of report.errors) {
      process.stderr.write(`${err}\n`);
    }
    process.stderr.write(`仓级完整性检查失败：共 ${report.errors.length} 个错误。\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `仓级完整性检查通过：文档 ${report.checkedMarkdownFiles} 份（0 断链），Spec Kit 受管文件 ${report.checkedManifestFiles} 份（校验和一致），仓级安全扫描 ${report.checkedSecretFiles} 份（0 告警）。\n`,
    );
  }
}
