import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".vue"];
const ASSET_EXTENSIONS = new Set([
  ".css",
  ".scss",
  ".less",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".ico",
  ".woff",
  ".woff2",
  ".json",
]);
const LAYER_RANK = new Map([
  ["app", 0],
  ["pages", 1],
  ["features", 2],
  ["shared", 3],
]);

const IMPORT_RE =
  /(?:import|export)\s+(type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
const VUE_SCRIPT_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function walkSourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (entry.isFile() && SOURCE_EXTENSIONS.includes(path.extname(entry.name))) {
      results.push(full);
    }
  }
  return results.sort();
}

function readCodeForImportScan(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  if (path.extname(filePath) !== ".vue") {
    return raw;
  }
  const chunks = [];
  VUE_SCRIPT_RE.lastIndex = 0;
  for (const match of raw.matchAll(VUE_SCRIPT_RE)) {
    if (match[1]) chunks.push(match[1]);
  }
  return chunks.join("\n");
}

function loadAliasPaths(projectRoot) {
  const tsconfigPath = path.join(projectRoot, "tsconfig.json");
  if (!fs.existsSync(tsconfigPath)) return [{ prefix: "@/", target: "src/" }];
  try {
    const raw = fs.readFileSync(tsconfigPath, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
    const parsed = JSON.parse(raw);
    const pathsObj = parsed?.compilerOptions?.paths ?? {};
    const aliases = [];
    for (const [key, targets] of Object.entries(pathsObj)) {
      if (!Array.isArray(targets) || typeof targets[0] !== "string") continue;
      if (key.endsWith("/*") && targets[0].endsWith("/*")) {
        aliases.push({
          prefix: key.slice(0, -1),
          target: targets[0].slice(0, -1),
        });
      }
    }
    return aliases.length > 0 ? aliases : [{ prefix: "@/", target: "src/" }];
  } catch {
    return [{ prefix: "@/", target: "src/" }];
  }
}

function loadGeneratedModules(projectRoot) {
  const policyPath = path.join(projectRoot, "engineering", "policy.json");
  if (!fs.existsSync(policyPath)) return new Set();
  try {
    const parsed = JSON.parse(fs.readFileSync(policyPath, "utf8"));
    const items = parsed?.boundaries?.generatedModules;
    return new Set(Array.isArray(items) ? items.filter((item) => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

function resolveImportTarget(fromFile, specifier, projectRoot, aliases) {
  const cleanSpecifier = specifier.split(/[?#]/)[0] ?? specifier;
  let candidateBase = null;
  if (cleanSpecifier.startsWith("./") || cleanSpecifier.startsWith("../")) {
    candidateBase = path.resolve(path.dirname(fromFile), cleanSpecifier);
  } else {
    for (const alias of aliases) {
      if (cleanSpecifier.startsWith(alias.prefix)) {
        const rest = cleanSpecifier.slice(alias.prefix.length);
        candidateBase = path.resolve(projectRoot, alias.target, rest);
        break;
      }
    }
  }
  if (!candidateBase) return { resolved: null, external: true };

  const tries = [candidateBase];
  const ext = path.extname(candidateBase);
  if (ext === ".js" || ext === ".jsx" || ext === ".mjs" || ext === ".cjs") {
    const stem = candidateBase.slice(0, -ext.length);
    for (const tsExt of [".ts", ".tsx", ".mts", ".cts", ".vue"]) {
      tries.push(`${stem}${tsExt}`);
    }
  }
  for (const candidateExt of SOURCE_EXTENSIONS) {
    tries.push(`${candidateBase}${candidateExt}`);
    tries.push(path.join(candidateBase, `index${candidateExt}`));
  }
  for (const candidate of tries) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const isAsset = ASSET_EXTENSIONS.has(path.extname(candidate).toLowerCase());
      return { resolved: candidate, external: false, isAsset };
    }
  }
  return { resolved: null, external: false, unresolvedLocal: candidateBase };
}

function getLayerInfo(filePath, srcRoot) {
  const rel = path.relative(srcRoot, filePath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const parts = rel.split(path.sep);
  const layer = parts[0];
  if (!layer) return null;
  if (layer === "features") {
    const featureName = parts[1] ?? null;
    const isPublicEntry =
      parts.length === 3 && /^index\.(ts|tsx|js|jsx|mjs|cjs)$/.test(parts[2] ?? "");
    return { layer, rel, featureName, isPublicEntry };
  }
  return { layer, rel, featureName: null, isPublicEntry: true };
}

export function checkBoundaries(projectRoot) {
  const srcRoot = path.join(projectRoot, "src");
  const aliases = loadAliasPaths(projectRoot);
  const generatedModules = loadGeneratedModules(projectRoot);
  const files = walkSourceFiles(srcRoot);
  const violations = [];
  const runtimeEdges = new Map();

  for (const file of files) {
    const fromInfo = getLayerInfo(file, srcRoot);
    if (!fromInfo) continue;
    const code = readCodeForImportScan(file);
    const edges = [];
    runtimeEdges.set(file, edges);

    IMPORT_RE.lastIndex = 0;
    for (const match of code.matchAll(IMPORT_RE)) {
      const isTypeOnly = Boolean(match[1]);
      const specifier = match[2] ?? match[3];
      if (!specifier) continue;

      const resolvedInfo = resolveImportTarget(file, specifier, projectRoot, aliases);
      if (resolvedInfo.external) continue;

      if (!resolvedInfo.resolved) {
        const cleanSpecifier = specifier.split(/[?#]/)[0] ?? specifier;
        const baseName = path.posix.basename(cleanSpecifier.replaceAll("\\", "/"));
        if (generatedModules.has(baseName)) {
          continue;
        }
        violations.push({
          rule: "G02-unresolved-import",
          chain: `${fromInfo.rel} -> ${specifier}`,
          message: "无法解析本地导入路径，严禁默认放行",
        });
        continue;
      }

      if (resolvedInfo.isAsset) continue;

      const toInfo = getLayerInfo(resolvedInfo.resolved, srcRoot);
      if (!toInfo) continue;

      if (!isTypeOnly) {
        edges.push(resolvedInfo.resolved);
      }

      // Client must never import server implementation
      if (fromInfo.layer !== "server" && toInfo.layer === "server") {
        violations.push({
          rule: "G02-client-to-server",
          chain: `${fromInfo.rel} -> ${toInfo.rel} (via ${specifier})`,
          message: "客户端模块严禁引用 server/ 服务端实现",
        });
        continue;
      }

      // Layer direction check: app -> pages -> features -> shared
      const fromRank = LAYER_RANK.get(fromInfo.layer);
      const toRank = LAYER_RANK.get(toInfo.layer);
      if (fromRank !== undefined && toRank !== undefined && fromRank > toRank) {
        violations.push({
          rule: "G02-layer-direction",
          chain: `${fromInfo.rel} -> ${toInfo.rel} (via ${specifier})`,
          message: `禁止反向依赖（${fromInfo.layer} -> ${toInfo.layer}）`,
        });
      }

      // Cross-feature deep import & page -> feature internal import checks
      if (toInfo.layer === "features" && toInfo.featureName && !toInfo.isPublicEntry) {
        if (fromInfo.layer === "pages") {
          violations.push({
            rule: "G02-feature-public-entry",
            chain: `${fromInfo.rel} -> ${toInfo.rel} (via ${specifier})`,
            message: "pages 只能通过 features/<name>/index.* 公开入口使用业务能力",
          });
        } else if (
          fromInfo.layer === "features" &&
          fromInfo.featureName &&
          fromInfo.featureName !== toInfo.featureName
        ) {
          violations.push({
            rule: "G02-cross-feature-deep-import",
            chain: `${fromInfo.rel} -> ${toInfo.rel} (via ${specifier})`,
            message: "禁止跨功能深层引用，请上移组合至 pages 或下沉至 shared",
          });
        }
      }
    }
  }

  // Runtime cycle detection (type-only imports excluded)
  const visiting = new Set();
  const visited = new Set();
  const stack = [];
  const reportedCycles = new Set();

  function dfs(node) {
    visiting.add(node);
    stack.push(node);
    for (const next of runtimeEdges.get(node) ?? []) {
      if (visiting.has(next)) {
        const start = stack.indexOf(next);
        const cycleNodes = [...stack.slice(start), next].map((p) => path.relative(srcRoot, p));
        const signature = [...cycleNodes].sort().join("|");
        if (!reportedCycles.has(signature)) {
          reportedCycles.add(signature);
          violations.push({
            rule: "G02-runtime-cycle",
            chain: cycleNodes.join(" -> "),
            message: "检测到运行时循环依赖",
          });
        }
      } else if (!visited.has(next)) {
        dfs(next);
      }
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  }

  for (const file of files) {
    if (!visited.has(file)) {
      dfs(file);
    }
  }

  return {
    ok: violations.length === 0,
    checkedFiles: files.length,
    violations,
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const targetRoot = path.resolve(process.argv[2] ?? process.cwd());
  const result = checkBoundaries(targetRoot);
  if (process.argv.includes("--json")) {
    writeLine(process.stdout, JSON.stringify(result, null, 2));
  } else if (result.ok) {
    writeLine(process.stdout, `[G02 OK] 已检查 ${result.checkedFiles} 个源文件，零边界违规。`);
  } else {
    writeLine(process.stderr, `[G02 FAIL] 检测到 ${result.violations.length} 项边界违规：`);
    for (const item of result.violations) {
      writeLine(process.stderr, `  - (${item.rule}) ${item.chain}: ${item.message}`);
    }
  }
  process.exitCode = result.ok ? 0 : 1;
}
