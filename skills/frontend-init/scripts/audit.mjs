import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LOCKFILES = [
  { file: "pnpm-lock.yaml", manager: "pnpm" },
  { file: "package-lock.json", manager: "npm" },
  { file: "yarn.lock", manager: "yarn" },
  { file: "bun.lockb", manager: "bun" },
  { file: "bun.lock", manager: "bun" },
];

const NON_EXEMPTIBLE_RULES = new Set(["G05", "G08"]);

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function safeReadJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function isInsideRoot(targetPath, rootDir) {
  const realRoot = fs.realpathSync(rootDir);
  if (!fs.existsSync(targetPath)) return false;
  const realTarget = fs.realpathSync(targetPath);
  const rel = path.relative(realRoot, realTarget);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function safeExistsInRepo(repoRoot, absPath) {
  if (!fs.existsSync(absPath)) return false;
  try {
    const stat = fs.lstatSync(absPath);
    if (stat.isSymbolicLink() && !isInsideRoot(absPath, repoRoot)) {
      return false;
    }
    return isInsideRoot(absPath, repoRoot);
  } catch {
    return false;
  }
}

function detectLockfiles(rootDir) {
  const found = [];
  for (const entry of LOCKFILES) {
    if (fs.existsSync(path.join(rootDir, entry.file))) {
      found.push(entry);
    }
  }
  return found;
}

function detectRootInheritance(repoRoot) {
  const lockfiles = detectLockfiles(repoRoot);
  const rootPkg = safeReadJson(path.join(repoRoot, "package.json"));
  const hasWorkspaceYaml = fs.existsSync(path.join(repoRoot, "pnpm-workspace.yaml"));
  const hasWorkspacesField = Boolean(rootPkg?.workspaces);
  const hasBiome = fs.existsSync(path.join(repoRoot, "biome.json"));
  const hasPrettier =
    fs.existsSync(path.join(repoRoot, ".prettierrc")) ||
    fs.existsSync(path.join(repoRoot, ".prettierrc.json")) ||
    fs.existsSync(path.join(repoRoot, "prettier.config.js"));
  const hasEslint =
    fs.existsSync(path.join(repoRoot, "eslint.config.js")) ||
    fs.existsSync(path.join(repoRoot, "eslint.config.mjs")) ||
    fs.existsSync(path.join(repoRoot, ".eslintrc.json"));
  const hasCiWorkflow = fs.existsSync(path.join(repoRoot, ".github", "workflows"));
  const hasTsconfig =
    fs.existsSync(path.join(repoRoot, "tsconfig.json")) ||
    fs.existsSync(path.join(repoRoot, "tsconfig.base.json"));

  const managers = [...new Set(lockfiles.map((item) => item.manager))];
  return {
    isWorkspace: hasWorkspaceYaml || hasWorkspacesField,
    lockfiles: lockfiles.map((item) => item.file),
    packageManagers: managers,
    lockfileConflict: managers.length > 1,
    hasBiome,
    hasPrettier,
    hasEslint,
    hasTsconfig,
    hasCiWorkflow,
    hasNodeEngine: Boolean(rootPkg?.engines?.node),
  };
}

function collectCandidateApps(repoRoot, inheritance) {
  const candidates = [];
  const rootPkgPath = path.join(repoRoot, "package.json");
  if (!inheritance.isWorkspace && fs.existsSync(rootPkgPath)) {
    return ["."];
  }

  for (const container of ["apps", "packages", "projects"]) {
    const containerDir = path.join(repoRoot, container);
    if (!safeExistsInRepo(repoRoot, containerDir)) continue;
    for (const entry of fs.readdirSync(containerDir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      if (!entry.isDirectory()) continue;
      const appDir = path.join(containerDir, entry.name);
      if (safeExistsInRepo(repoRoot, path.join(appDir, "package.json"))) {
        const pkg = safeReadJson(path.join(appDir, "package.json"));
        const allDirectDeps = {
          ...(pkg?.dependencies ?? {}),
          ...(pkg?.devDependencies ?? {}),
        };
        const isFrontendCandidate =
          "react" in allDirectDeps ||
          "vue" in allDirectDeps ||
          "vite" in allDirectDeps ||
          "@tanstack/react-start" in allDirectDeps ||
          fs.existsSync(path.join(appDir, "index.html"));
        if (isFrontendCandidate) {
          candidates.push(path.join(container, entry.name).replaceAll(path.sep, "/"));
        }
      }
    }
  }

  if (candidates.length === 0 && fs.existsSync(rootPkgPath)) {
    return ["."];
  }
  return candidates.sort();
}

function hasFileWithExt(dir, ext, maxDepth = 3, depth = 0) {
  if (depth > maxDepth || !fs.existsSync(dir)) return false;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.endsWith(ext)) return true;
    if (entry.isDirectory() && hasFileWithExt(full, ext, maxDepth, depth + 1)) return true;
  }
  return false;
}

function detectFramework(appDir) {
  const pkg = safeReadJson(path.join(appDir, "package.json"));
  const directDeps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const hasReactDep = "react" in directDeps || "react-dom" in directDeps;
  const hasVueDep = "vue" in directDeps;
  const hasTanStackStart = "@tanstack/react-start" in directDeps;
  const hasVueTsc = "vue-tsc" in directDeps;
  const hasVite = "vite" in directDeps;
  const hasCtaJson = fs.existsSync(path.join(appDir, ".cta.json"));
  const hasVueFiles = hasFileWithExt(path.join(appDir, "src"), ".vue");
  const hasTsxFiles = hasFileWithExt(path.join(appDir, "src"), ".tsx");

  const evidence = [];
  if (hasReactDep) evidence.push("direct-dep:react");
  if (hasVueDep) evidence.push("direct-dep:vue");
  if (hasTanStackStart) evidence.push("direct-dep:@tanstack/react-start");
  if (hasVueTsc) evidence.push("direct-dep:vue-tsc");
  if (hasVite) evidence.push("direct-dep:vite");
  if (hasCtaJson) evidence.push("meta:.cta.json");
  if (hasVueFiles) evidence.push("entry:.vue");
  if (hasTsxFiles) evidence.push("entry:.tsx");

  let framework = "unknown";
  if (hasReactDep && hasVueDep) {
    framework = "mixed";
  } else if (hasReactDep) {
    framework = "react";
  } else if (hasVueDep) {
    framework = "vue";
  }

  let preset = "unknown";
  if (hasTanStackStart) {
    preset = "web";
  } else if (framework === "react" || framework === "vue") {
    preset = "spa";
  }

  return {
    framework,
    preset,
    hasVueTsc,
    hasCtaJson,
    hasVite,
    evidence,
  };
}

function evaluateApp(repoRoot, relApp, inheritance) {
  const appDir = relApp === "." ? repoRoot : path.resolve(repoRoot, relApp);
  const pkg = safeReadJson(path.join(appDir, "package.json")) ?? {};
  const scripts = pkg.scripts ?? {};
  const fw = detectFramework(appDir);
  const appLockfiles = detectLockfiles(appDir);
  const hasLocalPolicy = safeExistsInRepo(
    repoRoot,
    path.join(appDir, "engineering", "policy.json"),
  );
  const hasBoundaryScript = safeExistsInRepo(
    repoRoot,
    path.join(appDir, "scripts", "check-boundaries.mjs"),
  );
  const hasDistScript = safeExistsInRepo(repoRoot, path.join(appDir, "scripts", "check-dist.mjs"));
  const hasRehearseScript = safeExistsInRepo(
    repoRoot,
    path.join(appDir, "scripts", "release-rehearse.mjs"),
  );
  const hasAppBiome = safeExistsInRepo(repoRoot, path.join(appDir, "biome.json"));
  const hasAppPrettier =
    safeExistsInRepo(repoRoot, path.join(appDir, ".prettierrc")) ||
    safeExistsInRepo(repoRoot, path.join(appDir, ".prettierrc.json"));
  const hasAppEslint =
    safeExistsInRepo(repoRoot, path.join(appDir, "eslint.config.js")) ||
    safeExistsInRepo(repoRoot, path.join(appDir, "eslint.config.mjs"));
  const hasAppTsconfig = safeExistsInRepo(repoRoot, path.join(appDir, "tsconfig.json"));

  const passWithNoTests = Object.values(scripts).some(
    (cmd) => typeof cmd === "string" && cmd.includes("passWithNoTests"),
  );

  const inheritedFormatting =
    inheritance.hasBiome || inheritance.hasPrettier || hasAppBiome || hasAppPrettier;
  const inheritedLint =
    inheritance.hasBiome || inheritance.hasEslint || hasAppBiome || hasAppEslint;
  const hasTypecheck =
    fw.framework === "vue"
      ? fw.hasVueTsc || Boolean(scripts.typecheck)
      : inheritance.hasTsconfig || hasAppTsconfig;

  const isStaticSpa = fw.preset === "spa";

  const findings = [
    {
      id: "W01",
      status: inheritance.lockfileConflict
        ? "conflict"
        : inheritance.lockfiles.length > 0 || appLockfiles.length > 0
          ? "unverified"
          : "missing",
      note: inheritance.lockfileConflict
        ? `检测到冲突锁文件: ${inheritance.lockfiles.join(", ")}`
        : "发现锁文件声明，干净安装尚未实测（保持只读未执行）",
    },
    {
      id: "W02",
      status: "unverified",
      note: "路由兜底与渲染错误恢复需在构建产物上实测核实",
    },
    {
      id: "W03",
      status: "unverified",
      note: "窄屏、键盘焦点与主题持久化回退需运行交互核实",
    },
    {
      id: "W04",
      status: "unverified",
      note: "超时、取消与竞态保护需通过单测/契约测试核实",
    },
    {
      id: "W05",
      status: isStaticSpa ? "unverified" : "unverified",
      note: isStaticSpa
        ? "静态 SPA 豁免服务端子项（不适用），但浏览器异常/性能采集仍待核实"
        : "服务端存活/指标与浏览器异常/性能采集均需运行证据核实",
    },
    {
      id: "W06",
      status: inheritedFormatting && inheritedLint && hasTypecheck ? "unverified" : "missing",
      note:
        inheritedFormatting && inheritedLint && hasTypecheck
          ? `已识别规范与类型工具（${fw.framework === "vue" ? "vue-tsc/Vue 规则" : "TS/Biome 或 ESLint"}，含根继承），退出码未实测`
          : "缺少格式/Lint 或框架类型检查配置（如 Vue 缺 vue-tsc）",
    },
    {
      id: "W07",
      status: passWithNoTests ? "missing" : "unverified",
      note: passWithNoTests
        ? "反例命中：测试脚本启用了 passWithNoTests，允许零用例成功退出（G04 阻断）"
        : "测试实际执行数、依赖审计与敏感哨兵扫描需运行核实",
    },
    {
      id: "W08",
      status: inheritance.hasCiWorkflow ? "unverified" : "missing",
      note: inheritance.hasCiWorkflow
        ? "检测到工作流文件；远端平台强制必过状态未核实，不得宣称允许合并"
        : "未检测到 CI 工作流目录（.github/workflows）",
    },
  ];

  const gates = {
    G01: { status: inheritance.lockfileConflict ? "conflict" : "unverified" },
    G02: { status: hasBoundaryScript ? "unverified" : "missing" },
    G03: { status: inheritedFormatting && hasTypecheck ? "unverified" : "missing" },
    G04: { status: passWithNoTests ? "missing" : "unverified" },
    G05: { status: "unverified" },
    G06: { status: hasDistScript && hasLocalPolicy ? "unverified" : "missing" },
    G07: { status: "unverified" },
    G08: { status: "unverified" },
    G09: { status: "unverified" },
    G10: { status: hasRehearseScript ? "unverified" : "missing" },
  };

  const missingEnhancements = [];
  if (!hasLocalPolicy) missingEnhancements.push("engineering/policy.json");
  if (!hasBoundaryScript) missingEnhancements.push("scripts/check-boundaries.mjs");
  if (!hasDistScript) missingEnhancements.push("scripts/check-dist.mjs");
  if (!hasRehearseScript) missingEnhancements.push("scripts/release-rehearse.mjs");

  const missingScripts = [];
  for (const key of ["check:boundaries", "check:dist", "release:rehearse"]) {
    if (!(key in scripts)) {
      missingScripts.push(key);
    }
  }

  return {
    app: relApp,
    framework: fw.framework,
    preset: fw.preset,
    evidence: fw.evidence,
    hasCtaJson: fw.hasCtaJson,
    inherited: {
      formatting: inheritedFormatting,
      lint: inheritedLint,
      ciWorkflow: inheritance.hasCiWorkflow,
      lockfiles: inheritance.lockfiles,
    },
    findings,
    gates,
    missingEnhancements,
    missingScripts,
  };
}

export function auditRepo(options) {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  if (!fs.existsSync(repoRoot)) {
    return { ok: false, errors: [`目标目录不存在: ${repoRoot}`] };
  }

  const inheritance = detectRootInheritance(repoRoot);
  const allApps = collectCandidateApps(repoRoot, inheritance);
  const requestedApp = options.app ? options.app.replaceAll("\\", "/").replace(/\/+$/, "") : null;

  let selectedApps = allApps;
  let selectionRequired = false;

  if (requestedApp) {
    if (!allApps.includes(requestedApp)) {
      return {
        ok: false,
        repoRoot,
        availableApps: allApps,
        errors: [`未找到指定应用 "${requestedApp}"，可选值: ${allApps.join(", ")}`],
      };
    }
    selectedApps = [requestedApp];
  } else if (allApps.length > 1) {
    selectionRequired = true;
  }

  const reports = selectedApps.map((app) => evaluateApp(repoRoot, app, inheritance));

  return {
    ok: true,
    mode: "read-only-audit",
    repoRoot,
    inheritance,
    availableApps: allApps,
    selectionRequired,
    apps: reports,
  };
}

function issueFingerprint(issue) {
  return `${issue.rule}::${issue.app}::${issue.file}::${issue.symbol}`;
}

/**
 * Fingerprint-based baseline diffing (prevents hiding regressions behind unchanged totals).
 */
export function compareBaselineReports(baseline, candidate, options = {}) {
  const nowIso = options.now ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  if (baseline?.trusted !== true) {
    return {
      ok: false,
      comparable: false,
      reason: "缺少可信基准（baseline.trusted 必须为 true），禁止将候选报告当作自身基准",
    };
  }
  if (
    baseline.ruleVersion !== candidate.ruleVersion ||
    baseline.scope !== candidate.scope ||
    baseline.metricMethod !== candidate.metricMethod
  ) {
    return {
      ok: false,
      comparable: false,
      reason: "规则版本、检查范围或统计口径不一致，不可比较（禁止清零历史问题）",
    };
  }

  const waivers = new Map();
  const expiredWaivers = [];
  for (const waiver of baseline.waivers ?? []) {
    const expired = Date.parse(waiver.expiresAt) < nowMs;
    if (expired) {
      expiredWaivers.push(waiver);
    } else if (!NON_EXEMPTIBLE_RULES.has(waiver.rule)) {
      waivers.set(issueFingerprint(waiver), waiver);
    }
  }

  const baseMap = new Map();
  for (const issue of baseline.issues ?? []) {
    baseMap.set(issueFingerprint(issue), issue);
  }

  const candMap = new Map();
  for (const issue of candidate.issues ?? []) {
    candMap.set(issueFingerprint(issue), issue);
  }

  const added = [];
  const legacy = [];
  const fixed = [];
  const waived = [];
  const nonExemptibleHits = [];

  for (const [fp, issue] of candMap.entries()) {
    if (NON_EXEMPTIBLE_RULES.has(issue.rule)) {
      nonExemptibleHits.push(issue);
    }
    if (waivers.has(fp)) {
      waived.push(issue);
      continue;
    }
    if (baseMap.has(fp)) {
      legacy.push(issue);
    } else {
      added.push(issue);
    }
  }

  for (const [fp, issue] of baseMap.entries()) {
    if (!candMap.has(fp)) {
      fixed.push(issue);
    }
  }

  const budgetRegressed =
    typeof baseline.initialJsGzipBytes === "number" &&
    typeof candidate.initialJsGzipBytes === "number" &&
    candidate.initialJsGzipBytes > baseline.initialJsGzipBytes;

  const blocked =
    added.length > 0 ||
    nonExemptibleHits.length > 0 ||
    budgetRegressed ||
    expiredWaivers.length > 0;

  return {
    ok: !blocked,
    comparable: true,
    blocked,
    added,
    legacy,
    fixed,
    waived,
    expiredWaivers,
    nonExemptibleHits,
    budgetRegressed,
    budgetDeltaBytes:
      typeof baseline.initialJsGzipBytes === "number" &&
      typeof candidate.initialJsGzipBytes === "number"
        ? candidate.initialJsGzipBytes - baseline.initialJsGzipBytes
        : null,
  };
}

function parseCliArgs(argv) {
  const result = {};
  for (const arg of argv) {
    if (arg.startsWith("--app=")) result.app = arg.slice(6);
    else if (arg.startsWith("--baseline=")) result.baseline = arg.slice(11);
    else if (arg.startsWith("--candidate=")) result.candidate = arg.slice(12);
    else if (arg === "--compare") result.compare = true;
    else if (!arg.startsWith("--")) result.repoRoot = arg;
  }
  return result;
}

const isMain =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.compare || (args.baseline && args.candidate)) {
    const baseline = args.baseline ? safeReadJson(path.resolve(args.baseline)) : null;
    const candidate = args.candidate ? safeReadJson(path.resolve(args.candidate)) : null;
    if (!candidate) {
      writeLine(process.stderr, JSON.stringify({ ok: false, error: "缺少合法 candidate 报告" }));
      process.exitCode = 1;
    } else {
      const diff = compareBaselineReports(baseline, candidate);
      writeLine(process.stdout, JSON.stringify(diff, null, 2));
      process.exitCode = diff.ok ? 0 : 1;
    }
  } else {
    const report = auditRepo({ repoRoot: args.repoRoot, app: args.app });
    writeLine(process.stdout, JSON.stringify(report, null, 2));
    process.exitCode = report.ok ? 0 : 1;
  }
}
