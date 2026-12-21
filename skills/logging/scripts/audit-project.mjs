#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".output",
  ".turbo",
  "coverage",
  ".venv",
  ".venv-speckit",
  "__pycache__",
  "target",
  "vendor",
]);

const SOURCE_EXTENSIONS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".mts",
  ".cts",
  ".jsx",
  ".tsx",
  ".py",
  ".go",
  ".java",
  ".kt",
  ".rs",
  ".php",
  ".cs",
]);

const TEST_FILE_RE = /(?:^|\/)(?:__tests__|tests?)\/|\.(?:test|spec)\.[a-z]+$/i;
const COMPOSE_FILE_RE = /^(?:docker-)?compose(?:\.[a-z0-9_-]+)?\.ya?ml$/i;

const NODE_LOG_LIBS = [
  "pino",
  "pino-http",
  "winston",
  "bunyan",
  "log4js",
  "roarr",
  "consola",
  "@opentelemetry/api-logs",
];

const RAW_CONSOLE_RE = /\bconsole\.(?:log|info|warn|error|debug|trace)\s*\(/;
const SENSITIVE_LOG_ARG_RE =
  /\b(?:logger|log|console)\.(?:fatal|error|warn|info|debug|trace|log)\s*\([^)]*(?:\breq\.headers\b|\breq\.body\b|\breq\.cookies\b|\brequest\.headers\b|\brequest\.body\b|\bprocess\.env\b|\bauthorization\b|\bpassword\b|\bset-cookie\b)/i;

function walkFiles(rootDir, currentDir = rootDir, acc = []) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkFiles(rootDir, path.join(currentDir, entry.name), acc);
    } else if (entry.isFile()) {
      acc.push(path.join(currentDir, entry.name));
    }
  }
  return acc;
}

function detectNodeDependencies(rootDir, detectedStacks, loggingLibraries) {
  const pkgPath = path.join(rootDir, "package.json");
  if (!fs.existsSync(pkgPath)) return;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    detectedStacks.add("nodejs-typescript");
    const allDeps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
      ...(pkg.peerDependencies ?? {}),
    };
    for (const lib of NODE_LOG_LIBS) {
      if (lib in allDeps) {
        loggingLibraries.add(lib);
      }
    }
  } catch {
    // Ignore malformed package.json during read-only discovery.
  }
}

function detectOtherStacks(rootDir, detectedStacks, loggingLibraries) {
  const pyFiles = ["pyproject.toml", "requirements.txt"];
  for (const name of pyFiles) {
    const full = path.join(rootDir, name);
    if (!fs.existsSync(full)) continue;
    detectedStacks.add("python");
    const text = fs.readFileSync(full, "utf8");
    if (/\bstructlog\b/i.test(text)) loggingLibraries.add("structlog");
    if (/\bloguru\b/i.test(text)) loggingLibraries.add("loguru");
  }

  const goMod = path.join(rootDir, "go.mod");
  if (fs.existsSync(goMod)) {
    detectedStacks.add("go");
    const text = fs.readFileSync(goMod, "utf8");
    if (/go\.uber\.org\/zap/.test(text)) loggingLibraries.add("zap");
    if (/github\.com\/rs\/zerolog/.test(text)) loggingLibraries.add("zerolog");
  }

  for (const name of ["pom.xml", "build.gradle", "build.gradle.kts"]) {
    const full = path.join(rootDir, name);
    if (!fs.existsSync(full)) continue;
    detectedStacks.add("java-spring");
    const text = fs.readFileSync(full, "utf8");
    if (/logback/i.test(text)) loggingLibraries.add("logback");
    if (/log4j/i.test(text)) loggingLibraries.add("log4j2");
    if (/slf4j/i.test(text)) loggingLibraries.add("slf4j");
  }

  if (fs.existsSync(path.join(rootDir, "Cargo.toml"))) {
    detectedStacks.add("rust");
    const text = fs.readFileSync(path.join(rootDir, "Cargo.toml"), "utf8");
    if (/\btracing\b/.test(text)) loggingLibraries.add("tracing");
  }
}

function inspectComposeFile(rootDir, fullPath) {
  const relPath = path.relative(rootDir, fullPath).split(path.sep).join("/");
  const text = fs.readFileSync(fullPath, "utf8");
  const hasLoggingBlock = /^\s+logging\s*:/m.test(text);
  const usesJsonFile = /\bdriver\s*:\s*["']?json-file["']?/i.test(text);
  const hasMaxSize = /\bmax-size\s*:/i.test(text);
  const hasMaxFile = /\bmax-file\s*:/i.test(text);
  const hasRotationLimits = hasLoggingBlock && hasMaxSize && hasMaxFile;

  const findings = [];
  if (!hasLoggingBlock) {
    findings.push({
      gateId: "LG12",
      severity: "warning",
      rule: "docker-missing-rotation",
      file: relPath,
      line: 1,
      summary:
        "Compose file has no logging rotation block; default Docker json-file driver does not rotate logs",
    });
  } else if (usesJsonFile && !hasRotationLimits) {
    findings.push({
      gateId: "LG12",
      severity: "error",
      rule: "docker-missing-rotation",
      file: relPath,
      line: 1,
      summary:
        "Compose json-file logging driver is missing max-size and/or max-file rotation limits",
    });
  }

  return {
    config: {
      file: relPath,
      hasLoggingBlock,
      hasRotationLimits,
    },
    findings,
  };
}

export function auditProject(targetDir) {
  const rootDir = path.resolve(targetDir);
  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    throw new Error(`Target directory does not exist or is not a directory: ${targetDir}`);
  }

  const detectedStacks = new Set();
  const loggingLibraries = new Set();
  detectNodeDependencies(rootDir, detectedStacks, loggingLibraries);
  detectOtherStacks(rootDir, detectedStacks, loggingLibraries);

  const allFiles = walkFiles(rootDir);
  const containerConfigs = [];
  const findings = [];
  let scannedFiles = 0;
  let rawConsoleCalls = 0;
  let sensitiveLogRiskCount = 0;
  let missingRotationCount = 0;

  for (const fullPath of allFiles) {
    const baseName = path.basename(fullPath);
    const relPath = path.relative(rootDir, fullPath).split(path.sep).join("/");

    if (COMPOSE_FILE_RE.test(baseName)) {
      const inspected = inspectComposeFile(rootDir, fullPath);
      containerConfigs.push(inspected.config);
      for (const finding of inspected.findings) {
        missingRotationCount++;
        findings.push(finding);
      }
      continue;
    }

    const ext = path.extname(fullPath).toLowerCase();
    if (!SOURCE_EXTENSIONS.has(ext) || TEST_FILE_RE.test(relPath)) {
      continue;
    }

    scannedFiles++;
    const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx] ?? "";
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("*")) {
        continue;
      }

      if (SENSITIVE_LOG_ARG_RE.test(line)) {
        sensitiveLogRiskCount++;
        findings.push({
          gateId: "LG07",
          severity: "error",
          rule: "sensitive-log-argument",
          file: relPath,
          line: idx + 1,
          summary:
            "Potential logging of raw request headers/body/cookies, process.env, or credentials",
        });
      }

      if (RAW_CONSOLE_RE.test(line)) {
        rawConsoleCalls++;
        findings.push({
          gateId: "LG01",
          severity: "warning",
          rule: "raw-console-usage",
          file: relPath,
          line: idx + 1,
          summary: "Direct console.* call bypasses unified structured logger",
        });
      }
    }
  }

  return {
    script: "audit-project",
    schemaVersion: "1.0.0",
    targetDir: path.basename(rootDir) || ".",
    readOnly: true,
    detectedStacks: [...detectedStacks].sort(),
    loggingLibraries: [...loggingLibraries].sort(),
    containerConfigs,
    summary: {
      scannedFiles,
      rawConsoleCalls,
      sensitiveLogRiskCount,
      missingRotationCount,
    },
    findings,
  };
}

function main() {
  const args = process.argv.slice(2);
  let failOnError = false;
  let targetDir;

  for (const arg of args) {
    if (arg === "--fail-on-error") {
      failOnError = true;
    } else if (!arg.startsWith("-")) {
      targetDir = arg;
    }
  }

  if (!targetDir) {
    process.stderr.write("Usage: node scripts/audit-project.mjs <targetDir> [--fail-on-error]\n");
    process.exitCode = 2;
    return;
  }

  try {
    const report = auditProject(targetDir);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (failOnError && report.findings.some((f) => f.severity === "error")) {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

function isDirectCli() {
  if (process.argv[1] === undefined) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectCli()) {
  main();
}
