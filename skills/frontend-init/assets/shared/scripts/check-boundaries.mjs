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
const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  "public",
  "scripts",
  "tests",
  "engineering",
  "docs",
]);

const IMPORT_RE =
  /(?:import|export)\s+(type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
const VUE_SCRIPT_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function walkSourceFiles(dir, options = {}) {
  if (!fs.existsSync(dir)) return [];
  const { skipRootFiles = false, allowedTopDirs = null, depth = 0 } = options;
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth === 0 && allowedTopDirs && !allowedTopDirs.has(entry.name)) {
        continue;
      }
      results.push(
        ...walkSourceFiles(full, {
          skipRootFiles: false,
          allowedTopDirs: null,
          depth: depth + 1,
        }),
      );
    } else if (entry.isFile() && SOURCE_EXTENSIONS.includes(path.extname(entry.name))) {
      if (depth === 0 && skipRootFiles) continue;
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

function resolveImportsTargetString(rawTarget) {
  if (typeof rawTarget === "string") return rawTarget;
  if (rawTarget && typeof rawTarget === "object") {
    for (const key of ["default", "import", "types", "browser", "node"]) {
      if (typeof rawTarget[key] === "string") {
        return rawTarget[key];
      }
    }
  }
  return null;
}

function loadAliasPaths(projectRoot) {
  const aliases = [];
  const seen = new Set();

  function addAlias(prefix, target) {
    const normalizedTarget = target.replace(/^\.\//, "");
    const key = `${prefix}=>${normalizedTarget}`;
    if (!seen.has(key)) {
      seen.add(key);
      aliases.push({ prefix, target: normalizedTarget });
    }
  }

  const tsconfigPath = path.join(projectRoot, "tsconfig.json");
  if (fs.existsSync(tsconfigPath)) {
    try {
      const raw = fs.readFileSync(tsconfigPath, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
      const parsed = JSON.parse(raw);
      const pathsObj = parsed?.compilerOptions?.paths ?? {};
      for (const [key, targets] of Object.entries(pathsObj)) {
        if (!Array.isArray(targets) || typeof targets[0] !== "string") continue;
        if (key.endsWith("/*") && targets[0].endsWith("/*")) {
          addAlias(key.slice(0, -1), targets[0].slice(0, -1));
        }
      }
    } catch {
      // Ignore malformed tsconfig and continue loading package.json#imports
    }
  }

  const pkgPath = path.join(projectRoot, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      const importsObj = pkg?.imports ?? {};
      for (const [key, rawTarget] of Object.entries(importsObj)) {
        const targetStr = resolveImportsTargetString(rawTarget);
        if (!targetStr) continue;
        if (key.endsWith("/*") && targetStr.endsWith("/*")) {
          addAlias(key.slice(0, -1), targetStr.slice(0, -1));
        }
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  return aliases.length > 0 ? aliases : [{ prefix: "@/", target: "src/" }];
}

function loadBoundaryPolicy(projectRoot) {
  const policyPath = path.join(projectRoot, "engineering", "policy.json");
  let parsed = null;
  if (fs.existsSync(policyPath)) {
    try {
      parsed = JSON.parse(fs.readFileSync(policyPath, "utf8"));
    } catch {
      parsed = null;
    }
  }

  const b = parsed?.boundaries ?? {};
  const generatedModules = new Set(
    Array.isArray(b.generatedModules)
      ? b.generatedModules.filter((item) => typeof item === "string")
      : [],
  );
  const entryMode = b.entryMode === "direct" ? "direct" : "barrel";
  const serverLayer = typeof b.serverLayer === "string" ? b.serverLayer : "server";
  const serverEntryPatterns = Array.isArray(b.serverEntryPatterns)
    ? b.serverEntryPatterns.filter((item) => typeof item === "string")
    : ["app/api/"];
  const layerAliases = new Map();
  if (b.layerAliases && typeof b.layerAliases === "object") {
    for (const [aliasDir, canonicalLayer] of Object.entries(b.layerAliases)) {
      if (typeof canonicalLayer === "string") {
        layerAliases.set(aliasDir, canonicalLayer);
      }
    }
  }
  const configuredSourceRoot = typeof b.sourceRoot === "string" ? b.sourceRoot.trim() : "";

  return {
    generatedModules,
    entryMode,
    serverLayer,
    serverEntryPatterns,
    layerAliases,
    configuredSourceRoot,
  };
}

function stripImportSuffix(specifier) {
  const qIdx = specifier.indexOf("?");
  const hIdx = specifier.indexOf("#", 1);
  let end = specifier.length;
  if (qIdx !== -1 && qIdx < end) end = qIdx;
  if (hIdx !== -1 && hIdx < end) end = hIdx;
  return specifier.slice(0, end);
}

function resolveImportTarget(fromFile, specifier, projectRoot, aliases) {
  const cleanSpecifier = stripImportSuffix(specifier);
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

function getLayerInfo(filePath, srcRoot, policy) {
  const rel = path.relative(srcRoot, filePath).replaceAll(path.sep, "/");
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const parts = rel.split("/");
  const rawLayer = parts[0];
  if (!rawLayer) return null;
  const layer = policy.layerAliases.get(rawLayer) ?? rawLayer;
  const isServerEntry = policy.serverEntryPatterns.some((prefix) => rel.startsWith(prefix));

  if (layer === "features") {
    const featureName = parts[1] ?? null;
    const isPublicEntry =
      parts.length === 3 && /^index\.(ts|tsx|js|jsx|mjs|cjs)$/.test(parts[2] ?? "");
    return { layer, rel, featureName, isPublicEntry, isServerEntry };
  }
  return { layer, rel, featureName: null, isPublicEntry: true, isServerEntry };
}

export function checkBoundaries(projectRoot) {
  const policy = loadBoundaryPolicy(projectRoot);
  const defaultSrcDir = path.join(projectRoot, "src");
  const isRootLayout = policy.configuredSourceRoot
    ? policy.configuredSourceRoot === "."
    : !fs.existsSync(defaultSrcDir);
  const srcRoot = policy.configuredSourceRoot
    ? path.resolve(projectRoot, policy.configuredSourceRoot)
    : isRootLayout
      ? projectRoot
      : defaultSrcDir;

  const aliases = loadAliasPaths(projectRoot);
  const allowedTopDirs = isRootLayout
    ? new Set([...LAYER_RANK.keys(), policy.serverLayer, ...policy.layerAliases.keys()])
    : null;
  const files = walkSourceFiles(srcRoot, {
    skipRootFiles: isRootLayout,
    allowedTopDirs,
  });

  const violations = [];
  const runtimeEdges = new Map();

  for (const file of files) {
    const fromInfo = getLayerInfo(file, srcRoot, policy);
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
        const cleanSpecifier = stripImportSuffix(specifier);
        const baseName = path.posix.basename(cleanSpecifier.replaceAll("\\", "/"));
        if (policy.generatedModules.has(baseName)) {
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

      const toInfo = getLayerInfo(resolvedInfo.resolved, srcRoot, policy);
      if (!toInfo) continue;

      if (!isTypeOnly) {
        edges.push(resolvedInfo.resolved);
      }

      // Client must never import server implementation (Route Handlers matching serverEntryPatterns are allowed)
      if (
        fromInfo.layer !== policy.serverLayer &&
        !fromInfo.isServerEntry &&
        toInfo.layer === policy.serverLayer
      ) {
        violations.push({
          rule: "G02-client-to-server",
          chain: `${fromInfo.rel} -> ${toInfo.rel} (via ${specifier})`,
          message: `客户端模块严禁引用 ${policy.serverLayer}/ 服务端实现`,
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

      // Cross-feature isolation & barrel/direct entry mode checks
      if (toInfo.layer === "features" && toInfo.featureName) {
        const isDifferentFeature =
          fromInfo.layer === "features" &&
          fromInfo.featureName &&
          fromInfo.featureName !== toInfo.featureName;

        if (policy.entryMode === "direct") {
          if (isDifferentFeature) {
            violations.push({
              rule: "G02-cross-feature-import",
              chain: `${fromInfo.rel} -> ${toInfo.rel} (via ${specifier})`,
              message: "反 barrel 模式下禁止跨功能直接引用，请上移组合至 pages/app 或下沉至 shared",
            });
          }
        } else if (!toInfo.isPublicEntry) {
          if (fromInfo.layer === "pages") {
            violations.push({
              rule: "G02-feature-public-entry",
              chain: `${fromInfo.rel} -> ${toInfo.rel} (via ${specifier})`,
              message: "pages 只能通过 features/<name>/index.* 公开入口使用业务能力",
            });
          } else if (isDifferentFeature) {
            violations.push({
              rule: "G02-cross-feature-deep-import",
              chain: `${fromInfo.rel} -> ${toInfo.rel} (via ${specifier})`,
              message: "禁止跨功能深层引用，请上移组合至 pages 或下沉至 shared",
            });
          }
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
        const cycleNodes = [...stack.slice(start), next].map((p) =>
          path.relative(srcRoot, p).replaceAll(path.sep, "/"),
        );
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
    entryMode: policy.entryMode,
    sourceRoot: path.relative(projectRoot, srcRoot).replaceAll(path.sep, "/") || ".",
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
    writeLine(
      process.stdout,
      `[G02 OK] 已检查 ${result.checkedFiles} 个源文件（root=${result.sourceRoot}, mode=${result.entryMode}），零边界违规。`,
    );
  } else {
    writeLine(process.stderr, `[G02 FAIL] 检测到 ${result.violations.length} 项边界违规：`);
    for (const item of result.violations) {
      writeLine(process.stderr, `  - (${item.rule}) ${item.chain}: ${item.message}`);
    }
  }
  process.exitCode = result.ok ? 0 : 1;
}
