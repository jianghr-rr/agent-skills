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

const NEXT_CONFIG_FILES = [
  "next.config.ts",
  "next.config.mjs",
  "next.config.js",
  "next.config.cjs",
];

const ENV_CONTRACT_FILES = [".env.example", ".env.schema"];
const PUBLIC_ENV_PREFIX_RE = /^(NEXT_PUBLIC_|VITE_|NUXT_PUBLIC_|PUBLIC_)/;
const SENSITIVE_ENV_KEY_RE =
  /(SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN|API_KEY|AUTH_KEY|DATABASE_URL|DIRECT_URL|SIGNING_KEY)/i;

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

function safeReadTextInRepo(repoRoot, absPath) {
  if (!safeExistsInRepo(repoRoot, absPath)) return null;
  try {
    if (!fs.statSync(absPath).isFile()) return null;
    return fs.readFileSync(absPath, "utf8");
  } catch {
    return null;
  }
}

function anyFileExistsInRepo(repoRoot, baseDir, fileNames) {
  return fileNames.some((name) => safeExistsInRepo(repoRoot, path.join(baseDir, name)));
}

function normalizePackageManager(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().split("+")[0] ?? "";
}

function hasDirectDependency(pkg, depNames) {
  const all = {
    ...(pkg?.dependencies ?? {}),
    ...(pkg?.devDependencies ?? {}),
    ...(pkg?.optionalDependencies ?? {}),
  };
  return depNames.some((name) => name in all);
}

/**
 * Strips // and /* *\/ comments from JS/TS source without altering string literals.
 */
function stripJsComments(source) {
  let out = "";
  let i = 0;
  const len = source.length;
  let quote = null;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < len) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") {
        i += 1;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        i += 1;
      }
      i += 2;
      out += " ";
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

function detectToolchainsAtDir(repoRoot, dir, pkg) {
  const hasBiome = anyFileExistsInRepo(repoRoot, dir, ["biome.json", "biome.jsonc"]);
  const hasPrettier =
    anyFileExistsInRepo(repoRoot, dir, [
      ".prettierrc",
      ".prettierrc.json",
      ".prettierrc.js",
      ".prettierrc.cjs",
      ".prettierrc.mjs",
      ".prettierrc.yaml",
      ".prettierrc.yml",
      "prettier.config.js",
      "prettier.config.cjs",
      "prettier.config.mjs",
      "prettier.config.ts",
    ]) || Boolean(pkg?.prettier);
  const hasEslint =
    anyFileExistsInRepo(repoRoot, dir, [
      "eslint.config.js",
      "eslint.config.mjs",
      "eslint.config.cjs",
      "eslint.config.ts",
      "eslint.config.mts",
      ".eslintrc",
      ".eslintrc.js",
      ".eslintrc.cjs",
      ".eslintrc.json",
      ".eslintrc.yaml",
      ".eslintrc.yml",
    ]) || Boolean(pkg?.eslintConfig);
  const hasUltracite = hasDirectDependency(pkg, ["ultracite"]);
  const hasOxlint =
    hasUltracite ||
    anyFileExistsInRepo(repoRoot, dir, [
      "oxlint.config.ts",
      "oxlint.config.js",
      "oxlint.config.mjs",
      ".oxlintrc.json",
    ]) ||
    hasDirectDependency(pkg, ["oxlint"]);
  const hasOxfmt =
    hasUltracite ||
    anyFileExistsInRepo(repoRoot, dir, [
      "oxfmt.config.ts",
      "oxfmt.config.js",
      "oxfmt.config.mjs",
      ".oxfmtrc.json",
    ]) ||
    hasDirectDependency(pkg, ["oxfmt"]);
  const hasKnip =
    anyFileExistsInRepo(repoRoot, dir, [
      "knip.json",
      "knip.jsonc",
      "knip.config.ts",
      "knip.config.js",
      "knip.config.mjs",
    ]) || hasDirectDependency(pkg, ["knip"]);
  const hasWorkspaceHygiene = hasDirectDependency(pkg, ["sherif", "syncpack"]);
  const hasLefthook = anyFileExistsInRepo(repoRoot, dir, ["lefthook.yml", ".lefthook.yml"]);
  const hasHusky = safeExistsInRepo(repoRoot, path.join(dir, ".husky"));
  const hasGitHooksDir = safeExistsInRepo(repoRoot, path.join(dir, ".githooks"));
  const hasSimpleGitHooks = Boolean(pkg?.["simple-git-hooks"]);

  const formatters = [];
  if (hasBiome) formatters.push("biome");
  if (hasPrettier) formatters.push("prettier");
  if (hasOxfmt) formatters.push("oxfmt");
  if (hasUltracite) formatters.push("ultracite");

  const linters = [];
  if (hasBiome) linters.push("biome");
  if (hasEslint) linters.push("eslint");
  if (hasOxlint) linters.push("oxlint");
  if (hasUltracite) linters.push("ultracite");

  const deadCode = [];
  if (hasKnip) deadCode.push("knip");
  if (hasWorkspaceHygiene) deadCode.push("workspace-consistency");

  const gitHooks = [];
  if (hasLefthook) gitHooks.push("lefthook");
  if (hasHusky) gitHooks.push("husky");
  if (hasGitHooksDir) gitHooks.push(".githooks");
  if (hasSimpleGitHooks) gitHooks.push("simple-git-hooks");

  return {
    hasBiome,
    hasPrettier,
    hasEslint,
    hasOxlint,
    hasOxfmt,
    hasUltracite,
    hasKnip,
    hasGitHooks: gitHooks.length > 0,
    formatters,
    linters,
    deadCode,
    gitHooks,
  };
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
  const tools = detectToolchainsAtDir(repoRoot, repoRoot, rootPkg);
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
    rootPackageManager:
      typeof rootPkg?.packageManager === "string" ? rootPkg.packageManager.trim() : null,
    rootTestScript: typeof rootPkg?.scripts?.test === "string" ? rootPkg.scripts.test : null,
    hasBiome: tools.hasBiome,
    hasPrettier: tools.hasPrettier,
    hasEslint: tools.hasEslint,
    hasOxlint: tools.hasOxlint,
    hasOxfmt: tools.hasOxfmt,
    hasUltracite: tools.hasUltracite,
    hasKnip: tools.hasKnip,
    hasGitHooks: tools.hasGitHooks,
    toolchains: {
      formatters: tools.formatters,
      linters: tools.linters,
      deadCode: tools.deadCode,
      gitHooks: tools.gitHooks,
    },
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
        const devScript = typeof pkg?.scripts?.dev === "string" ? pkg.scripts.dev : "";
        const hasAppFramework =
          "next" in allDirectDeps ||
          "nuxt" in allDirectDeps ||
          "@tanstack/react-start" in allDirectDeps ||
          anyFileExistsInRepo(repoRoot, appDir, NEXT_CONFIG_FILES) ||
          fs.existsSync(path.join(appDir, "index.html"));
        const hasAppDevServer = /\b(vite|next|nuxt)\b/.test(devScript);
        const isFrontendCandidate =
          container === "packages"
            ? hasAppFramework ||
              (("react" in allDirectDeps || "vue" in allDirectDeps) && hasAppDevServer)
            : hasAppFramework ||
              "react" in allDirectDeps ||
              "vue" in allDirectDeps ||
              "vite" in allDirectDeps;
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

function detectNextRouterStyle(repoRoot, appDir) {
  const hasAppDir =
    safeExistsInRepo(repoRoot, path.join(appDir, "app")) ||
    safeExistsInRepo(repoRoot, path.join(appDir, "src", "app"));
  const hasPagesDir =
    safeExistsInRepo(repoRoot, path.join(appDir, "pages")) ||
    safeExistsInRepo(repoRoot, path.join(appDir, "src", "pages"));
  if (hasAppDir && hasPagesDir) return "hybrid";
  if (hasAppDir) return "app-router";
  if (hasPagesDir) return "pages-router";
  return "unknown";
}

function detectFramework(repoRoot, appDir) {
  const pkg = safeReadJson(path.join(appDir, "package.json"));
  const directDeps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const hasReactDep = "react" in directDeps || "react-dom" in directDeps;
  const hasVueDep = "vue" in directDeps;
  const hasNextDep = "next" in directDeps;
  const hasNextConfig = anyFileExistsInRepo(repoRoot, appDir, NEXT_CONFIG_FILES);
  const hasNuxtDep = "nuxt" in directDeps;
  const hasTanStackStart = "@tanstack/react-start" in directDeps;
  const hasVueTsc = "vue-tsc" in directDeps;
  const hasVite = "vite" in directDeps;
  const hasCtaJson = fs.existsSync(path.join(appDir, ".cta.json"));
  const hasVueFiles = hasFileWithExt(path.join(appDir, "src"), ".vue");
  const hasTsxFiles =
    hasFileWithExt(path.join(appDir, "src"), ".tsx") ||
    hasFileWithExt(path.join(appDir, "app"), ".tsx");

  const evidence = [];
  if (hasReactDep) evidence.push("direct-dep:react");
  if (hasVueDep) evidence.push("direct-dep:vue");
  if (hasNextDep) evidence.push("direct-dep:next");
  if (hasNextConfig) evidence.push("config:next.config");
  if (hasNuxtDep) evidence.push("direct-dep:nuxt");
  if (hasTanStackStart) evidence.push("direct-dep:@tanstack/react-start");
  if (hasVueTsc) evidence.push("direct-dep:vue-tsc");
  if (hasVite) evidence.push("direct-dep:vite");
  if (hasCtaJson) evidence.push("meta:.cta.json");
  if (hasVueFiles) evidence.push("entry:.vue");
  if (hasTsxFiles) evidence.push("entry:.tsx");

  const isReact = hasReactDep || hasNextDep || hasTanStackStart;
  const isVue = hasVueDep || hasNuxtDep;

  let framework = "unknown";
  if (isReact && isVue) {
    framework = "mixed";
  } else if (isReact) {
    framework = "react";
  } else if (isVue) {
    framework = "vue";
  }

  let runtime = "unknown";
  let preset = "unknown";
  let routerStyle = null;

  if (hasNextDep || hasNextConfig) {
    runtime = "nextjs";
    preset = "web";
    routerStyle = detectNextRouterStyle(repoRoot, appDir);
  } else if (hasTanStackStart) {
    runtime = "tanstack-start";
    preset = "web";
  } else if (hasNuxtDep) {
    runtime = "nuxt";
    preset = "web";
  } else if (framework === "react" || framework === "vue") {
    runtime = hasVite ? "vite-spa" : "custom-spa";
    preset = "spa";
  }

  return {
    framework,
    preset,
    runtime,
    routerStyle,
    hasVueTsc,
    hasCtaJson,
    hasVite,
    evidence,
  };
}

function isPlaceholderTestCommand(cmd) {
  return typeof cmd === "string" && /no test specified/i.test(cmd) && /exit\s+1\b/i.test(cmd);
}

function toRelFile(relApp, fileName) {
  return relApp === "." ? fileName : `${relApp}/${fileName}`;
}

function scanNextConfigBypass(repoRoot, appDir, relApp, diagnostics) {
  for (const configName of NEXT_CONFIG_FILES) {
    const absPath = path.join(appDir, configName);
    const raw = safeReadTextInRepo(repoRoot, absPath);
    if (!raw) continue;
    const stripped = stripJsComments(raw);
    if (/\bignoreBuildErrors\s*:\s*true\b/.test(stripped)) {
      diagnostics.push({
        code: "NEXT_IGNORE_BUILD_ERRORS",
        severity: "error",
        area: "W06",
        gate: "G03",
        file: toRelFile(relApp, configName),
        symbol: "typescript.ignoreBuildErrors",
        message: "反例命中：Next.js 构建配置启用了 ignoreBuildErrors: true，绕过生产类型门禁",
      });
    }
    if (/\bignoreDuringBuilds\s*:\s*true\b/.test(stripped)) {
      diagnostics.push({
        code: "NEXT_IGNORE_ESLINT_DURING_BUILDS",
        severity: "error",
        area: "W06",
        gate: "G03",
        file: toRelFile(relApp, configName),
        symbol: "eslint.ignoreDuringBuilds",
        message: "反例命中：Next.js 构建配置启用了 ignoreDuringBuilds: true，绕过生产静态检查门禁",
      });
    }
  }
}

function scanEnvHygiene(repoRoot, appDir, relApp, isWeb, diagnostics) {
  const foundEnvFiles = [];
  for (const envName of ENV_CONTRACT_FILES) {
    const appEnvPath = path.join(appDir, envName);
    if (safeExistsInRepo(repoRoot, appEnvPath)) {
      foundEnvFiles.push({ absPath: appEnvPath, relPath: toRelFile(relApp, envName) });
    }
  }
  const hasRootEnvContract =
    relApp !== "." && anyFileExistsInRepo(repoRoot, repoRoot, ENV_CONTRACT_FILES);

  if (isWeb && foundEnvFiles.length === 0 && !hasRootEnvContract) {
    diagnostics.push({
      code: "ENV_EXAMPLE_MISSING",
      severity: "warning",
      area: "W07",
      gate: "G05",
      file: toRelFile(relApp, ".env.example"),
      symbol: ".env.example",
      message: "服务端 Web 应用缺少 .env.example 或 .env.schema 环境变量键名契约清单",
    });
  }

  for (const envFile of foundEnvFiles) {
    const content = safeReadTextInRepo(repoRoot, envFile.absPath);
    if (!content) continue;
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const withoutExport = line.replace(/^export\s+/, "");
      const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(withoutExport);
      const key = match?.[1];
      if (!key) continue;
      if (PUBLIC_ENV_PREFIX_RE.test(key) && SENSITIVE_ENV_KEY_RE.test(key)) {
        diagnostics.push({
          code: "ENV_PUBLIC_SECRET_KEY",
          severity: "error",
          area: "W07",
          gate: "G05",
          file: envFile.relPath,
          symbol: key,
          message: `反例命中：客户端公开环境变量键 "${key}" 包含敏感凭据关键词，可能泄漏至浏览器产物（G05 不可豁免）`,
        });
      }
    }
  }
}

function evaluateApp(repoRoot, relApp, inheritance) {
  const appDir = relApp === "." ? repoRoot : path.resolve(repoRoot, relApp);
  const pkg = safeReadJson(path.join(appDir, "package.json")) ?? {};
  const scripts = pkg.scripts ?? {};
  const fw = detectFramework(repoRoot, appDir);
  const appLockfiles = detectLockfiles(appDir);
  const appTools = detectToolchainsAtDir(repoRoot, appDir, pkg);
  const diagnostics = [];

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
  const hasAppTsconfig = safeExistsInRepo(repoRoot, path.join(appDir, "tsconfig.json"));

  // Diagnostic 1: Next.js build-gate bypasses
  if (fw.runtime === "nextjs") {
    scanNextConfigBypass(repoRoot, appDir, relApp, diagnostics);
  }

  // Diagnostic 2: Workspace subpackage packageManager drift
  if (inheritance.isWorkspace && relApp !== "." && typeof pkg.packageManager === "string") {
    const appPm = normalizePackageManager(pkg.packageManager);
    const rootPm = normalizePackageManager(inheritance.rootPackageManager);
    if (appPm && (!rootPm || appPm !== rootPm)) {
      diagnostics.push({
        code: "SUBPACKAGE_PACKAGE_MANAGER_DRIFT",
        severity: "error",
        area: "W01",
        gate: "G01",
        file: toRelFile(relApp, "package.json"),
        symbol: "packageManager",
        message: rootPm
          ? `子应用声明 packageManager="${appPm}"，与根基线 "${rootPm}" 冲突，应删除子包字段以继承根统一基线`
          : `工作区子应用独立固定 packageManager="${appPm}" 而根未声明统一基线，易造成工具链漂移`,
      });
    }
  }

  // Diagnostic 3: Floating "latest" / "*" dependencies
  const depSections = [
    ...Object.entries(pkg.dependencies ?? {}),
    ...Object.entries(pkg.devDependencies ?? {}),
    ...Object.entries(pkg.optionalDependencies ?? {}),
  ];
  for (const [depName, depVersion] of depSections) {
    if (
      typeof depVersion === "string" &&
      (depVersion.trim() === "latest" || depVersion.trim() === "*")
    ) {
      diagnostics.push({
        code: "FLOATING_LATEST_DEPENDENCY",
        severity: "error",
        area: "W01",
        gate: "G01",
        file: toRelFile(relApp, "package.json"),
        symbol: depName,
        message: `依赖 "${depName}" 使用浮动版本 "${depVersion.trim()}"，破坏干净环境可复现安装`,
      });
    }
  }

  // Diagnostic 4: passWithNoTests or placeholder failing test script
  const passWithNoTestsEntry = Object.entries(scripts).find(
    ([, cmd]) => typeof cmd === "string" && cmd.includes("passWithNoTests"),
  );
  const passWithNoTests = Boolean(passWithNoTestsEntry);
  if (passWithNoTestsEntry) {
    diagnostics.push({
      code: "PLACEHOLDER_TEST_SCRIPT",
      severity: "error",
      area: "W07",
      gate: "G04",
      file: toRelFile(relApp, "package.json"),
      symbol: `scripts.${passWithNoTestsEntry[0]}`,
      message: "反例命中：测试脚本启用了 passWithNoTests，允许零用例成功退出（G04 阻断）",
    });
  } else if (isPlaceholderTestCommand(scripts.test)) {
    diagnostics.push({
      code: "PLACEHOLDER_TEST_SCRIPT",
      severity: "error",
      area: "W07",
      gate: "G04",
      file: toRelFile(relApp, "package.json"),
      symbol: "scripts.test",
      message: "反例命中：应用 scripts.test 为固定失败占位脚本，不得视为有效测试入口（G04 阻断）",
    });
  } else if (!scripts.test && isPlaceholderTestCommand(inheritance.rootTestScript)) {
    diagnostics.push({
      code: "PLACEHOLDER_TEST_SCRIPT",
      severity: "error",
      area: "W07",
      gate: "G04",
      file: "package.json",
      symbol: "scripts.test",
      message: "反例命中：应用未定义测试脚本且根 scripts.test 为固定失败占位脚本（G04 阻断）",
    });
  }

  // Diagnostic 5: Env hygiene (missing .env.example on web apps & sensitive public keys)
  scanEnvHygiene(repoRoot, appDir, relApp, fw.preset === "web", diagnostics);

  const mergedToolchains = {
    formatters: [...new Set([...inheritance.toolchains.formatters, ...appTools.formatters])].sort(),
    linters: [...new Set([...inheritance.toolchains.linters, ...appTools.linters])].sort(),
    deadCode: [...new Set([...inheritance.toolchains.deadCode, ...appTools.deadCode])].sort(),
    gitHooks: [...new Set([...inheritance.toolchains.gitHooks, ...appTools.gitHooks])].sort(),
  };

  const inheritedFormatting = mergedToolchains.formatters.length > 0;
  const inheritedLint = mergedToolchains.linters.length > 0;
  const hasTypecheck =
    fw.framework === "vue"
      ? fw.hasVueTsc || Boolean(scripts.typecheck)
      : inheritance.hasTsconfig || hasAppTsconfig;

  const isStaticSpa = fw.preset === "spa";
  const hasW01Conflict =
    inheritance.lockfileConflict ||
    diagnostics.some((d) => d.severity === "error" && d.area === "W01");
  const hasW06Conflict = diagnostics.some((d) => d.severity === "error" && d.area === "W06");
  const hasG04Blocked = diagnostics.some((d) => d.severity === "error" && d.gate === "G04");
  const hasG05Conflict = diagnostics.some((d) => d.severity === "error" && d.gate === "G05");

  const w01Note = inheritance.lockfileConflict
    ? `检测到冲突锁文件: ${inheritance.lockfiles.join(", ")}`
    : hasW01Conflict
      ? "检测到工作区包管理器漂移或浮动依赖（详见 diagnostics），破坏可复现基线"
      : "发现锁文件声明，干净安装尚未实测（保持只读未执行）";

  const w06Status = hasW06Conflict
    ? "conflict"
    : inheritedFormatting && inheritedLint && hasTypecheck
      ? "unverified"
      : "missing";
  const w06Note = hasW06Conflict
    ? "反例命中：构建配置存在忽略类型错误或忽略 Lint 错误开关（详见 diagnostics）"
    : inheritedFormatting && inheritedLint && hasTypecheck
      ? `已识别规范与类型工具（format: ${mergedToolchains.formatters.join("/")}, lint: ${mergedToolchains.linters.join("/")}, type: ${fw.framework === "vue" ? "vue-tsc/Vue 规则" : "TypeScript"}，含根继承），退出码未实测`
      : "缺少格式/Lint 或框架类型检查配置（如 Vue 缺 vue-tsc）";

  const w07Status = hasG05Conflict ? "conflict" : hasG04Blocked ? "missing" : "unverified";
  const w07Note = hasG05Conflict
    ? "反例命中：检测到客户端公开环境变量前缀包含敏感键名（G05 不可豁免，详见 diagnostics）"
    : hasG04Blocked
      ? passWithNoTests
        ? "反例命中：测试脚本启用了 passWithNoTests，允许零用例成功退出（G04 阻断）"
        : "反例命中：测试脚本为占位失败脚本或缺失有效测试入口（G04 阻断）"
      : "测试实际执行数、依赖审计与敏感哨兵扫描需运行核实";

  const findings = [
    {
      id: "W01",
      status: hasW01Conflict
        ? "conflict"
        : inheritance.lockfiles.length > 0 || appLockfiles.length > 0
          ? "unverified"
          : "missing",
      note: w01Note,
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
      status: "unverified",
      note: isStaticSpa
        ? "静态 SPA 豁免服务端子项（不适用），但浏览器异常/性能采集仍待核实"
        : fw.preset === "web"
          ? `服务端 Web（${fw.runtime}）需核实存活/指标与浏览器异常/性能采集，不得按 SPA 豁免服务子项`
          : "应用框架与形态未知，需先确认应用类型再核实可观测性子项",
    },
    {
      id: "W06",
      status: w06Status,
      note: w06Note,
    },
    {
      id: "W07",
      status: w07Status,
      note: w07Note,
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
    G01: { status: hasW01Conflict ? "conflict" : "unverified" },
    G02: { status: hasBoundaryScript ? "unverified" : "missing" },
    G03: {
      status: hasW06Conflict
        ? "conflict"
        : inheritedFormatting && inheritedLint && hasTypecheck
          ? "unverified"
          : "missing",
    },
    G04: { status: hasG04Blocked ? "missing" : "unverified" },
    G05: { status: hasG05Conflict ? "conflict" : "unverified" },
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
    runtime: fw.runtime,
    routerStyle: fw.routerStyle,
    evidence: fw.evidence,
    hasCtaJson: fw.hasCtaJson,
    inherited: {
      formatting: inheritedFormatting,
      lint: inheritedLint,
      ciWorkflow: inheritance.hasCiWorkflow,
      lockfiles: inheritance.lockfiles,
    },
    toolchains: mergedToolchains,
    diagnostics,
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
