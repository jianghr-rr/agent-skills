import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditRepo } from "./audit.mjs";

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHARED_DIR = path.join(SKILL_ROOT, "assets", "shared");
const MODULES_DIR = path.join(SHARED_DIR, "modules");

const ALLOWED_MODULES = new Set(["core", "agents", "ci", "hooks", "env"]);

const SAFE_ADDITIVE_FILES = [
  "engineering/policy.json",
  "scripts/check-boundaries.mjs",
  "scripts/check-dist.mjs",
  "scripts/release-rehearse.mjs",
];

function resolveDesiredScripts(runtime) {
  let checkDistCmd = "node scripts/check-dist.mjs";
  if (runtime === "nextjs") {
    checkDistCmd = "node scripts/check-dist.mjs --dist-dir=.next/static --ssr-client";
  } else if (runtime === "tanstack-start") {
    checkDistCmd = "node scripts/check-dist.mjs --dist-dir=dist/client --ssr-client";
  }
  return {
    "check:boundaries": "node scripts/check-boundaries.mjs",
    "check:dist": checkDistCmd,
    "release:rehearse": "node scripts/release-rehearse.mjs",
  };
}

function parseModules(rawModules) {
  if (!rawModules) return { ok: true, modules: ["core"] };
  const list = Array.isArray(rawModules)
    ? rawModules
    : String(rawModules)
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean);
  if (list.length === 0) return { ok: true, modules: ["core"] };
  const deduped = [...new Set(list)];
  const invalid = deduped.filter((mod) => !ALLOWED_MODULES.has(mod));
  if (invalid.length > 0) {
    return {
      ok: false,
      invalid,
      message: `不支持的补齐模块: ${invalid.join(", ")}（可选值: ${[...ALLOWED_MODULES].join(", ")}）`,
    };
  }
  return { ok: true, modules: deduped };
}

function resolveModuleFileMappings(modules, isSingleAppRepo) {
  const mappings = [];
  for (const mod of modules) {
    if (mod === "core") {
      for (const relFile of SAFE_ADDITIVE_FILES) {
        mappings.push({
          relFile,
          srcPath: path.join(SHARED_DIR, relFile),
        });
      }
    } else if (mod === "agents") {
      mappings.push({
        relFile: "AGENTS.md",
        srcPath: path.join(MODULES_DIR, "agents", "AGENTS.md"),
      });
    } else if (mod === "ci") {
      mappings.push({
        relFile: isSingleAppRepo
          ? ".github/workflows/frontend-quality.yml"
          : "engineering/ci-workflow.yml",
        srcPath: path.join(MODULES_DIR, "ci", "frontend-quality.yml"),
      });
    } else if (mod === "hooks") {
      mappings.push({
        relFile: "lefthook.yml",
        srcPath: path.join(MODULES_DIR, "hooks", "lefthook.yml"),
      });
    } else if (mod === "env") {
      mappings.push(
        {
          relFile: ".env.example",
          srcPath: path.join(MODULES_DIR, "env", ".env.example"),
        },
        {
          relFile: "src/shared/env.ts",
          srcPath: path.join(MODULES_DIR, "env", "src", "shared", "env.ts"),
        },
      );
    }
  }
  return mappings;
}

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

/**
 * Controlled incremental enhancement: ONLY creates missing additive files and missing
 * package.json script keys inside ONE explicitly selected app. Any conflict aborts the whole batch.
 */
export function enhanceRepo(options) {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const dryRun = Boolean(options.dryRun);

  const parsedModules = parseModules(options.modules);
  if (!parsedModules.ok) {
    return {
      ok: false,
      status: "invalid-module",
      errors: [parsedModules.message],
    };
  }
  const modules = parsedModules.modules;

  const audit = auditRepo({ repoRoot, app: options.app });
  if (!audit.ok) {
    return { ok: false, status: "error", errors: audit.errors, audit };
  }

  if (audit.inheritance.lockfileConflict) {
    return {
      ok: false,
      status: "read-only-conflict",
      errors: [`检测到冲突锁文件 (${audit.inheritance.lockfiles.join(", ")})，保持只读拒绝写入`],
      audit,
    };
  }

  if (audit.selectionRequired) {
    return {
      ok: false,
      status: "selection-required",
      errors: [
        `检测到多个应用 (${audit.availableApps.join(", ")})，请通过 --app=<路径> 明确选择单个目标`,
      ],
      availableApps: audit.availableApps,
      audit,
    };
  }

  const appReport = audit.apps[0];
  if (!appReport) {
    return { ok: false, status: "error", errors: ["未识别到可操作目标应用"] };
  }

  if (appReport.framework !== "react" && appReport.framework !== "vue") {
    return {
      ok: false,
      status: "read-only-unsupported",
      errors: [`目标应用框架 "${appReport.framework}" 不受增量写入支持，仅提供只读诊断`],
      app: appReport.app,
      audit,
    };
  }

  const appDir = appReport.app === "." ? repoRoot : path.resolve(repoRoot, appReport.app);
  const realRoot = fs.realpathSync(repoRoot);
  const realAppDir = fs.realpathSync(appDir);
  const appRel = path.relative(realRoot, realAppDir);
  if (appRel.startsWith("..") || path.isAbsolute(appRel)) {
    return { ok: false, status: "conflict", errors: ["目标应用路径越界，拒绝写入"] };
  }

  const isSingleAppRepo = appReport.app === ".";
  const fileMappings = resolveModuleFileMappings(modules, isSingleAppRepo);

  const plannedFiles = [];
  const conflicts = [];
  const snapshots = new Map();

  for (const mapping of fileMappings) {
    const destPath = path.join(appDir, mapping.relFile);
    if (fs.existsSync(destPath)) {
      const stat = fs.lstatSync(destPath);
      if (stat.isSymbolicLink()) {
        conflicts.push({ target: mapping.relFile, reason: "目标文件为符号链接，禁止覆盖或跟随" });
      }
      // Existing regular files are preserved untouched (only missing files are added)
      continue;
    }
    plannedFiles.push({ relFile: mapping.relFile, srcPath: mapping.srcPath, destPath });
  }

  const includeCoreScripts = modules.includes("core");
  const pkgPath = path.join(appDir, "package.json");
  let pkg = null;
  let existingScripts = {};
  const plannedScripts = {};

  if (includeCoreScripts) {
    const pkgStat = fs.lstatSync(pkgPath);
    if (pkgStat.isSymbolicLink()) {
      conflicts.push({ target: "package.json", reason: "package.json 为符号链接，禁止修改" });
    }
    const pkgRaw = fs.readFileSync(pkgPath, "utf8");
    snapshots.set(pkgPath, sha256(pkgRaw));
    pkg = JSON.parse(pkgRaw);
    existingScripts = pkg.scripts ?? {};

    const desiredScripts = resolveDesiredScripts(appReport.runtime);
    for (const [key, desiredCmd] of Object.entries(desiredScripts)) {
      if (!(key in existingScripts)) {
        plannedScripts[key] = desiredCmd;
      } else if (existingScripts[key] !== desiredCmd) {
        conflicts.push({
          target: `package.json#scripts.${key}`,
          reason: `已存在自定义值 "${existingScripts[key]}"，禁止覆盖（整组中止）`,
        });
      }
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      status: "conflict",
      app: appReport.app,
      modules,
      conflicts,
      plannedFiles: plannedFiles.map((item) => item.relFile),
      plannedScripts,
      runtimeStatus: "配置未改动",
      mergeGateStatus: "强制合并检查未核实",
    };
  }

  const scriptKeysToAdd = Object.keys(plannedScripts);
  if (plannedFiles.length === 0 && scriptKeysToAdd.length === 0) {
    return {
      ok: true,
      status: "noop-up-to-date",
      app: appReport.app,
      modules,
      changedFiles: [],
      addedScripts: [],
      runtimeStatus: "配置已补，运行待核实",
      mergeGateStatus: "强制合并检查未核实",
    };
  }

  if (dryRun) {
    return {
      ok: true,
      status: "dry-run",
      app: appReport.app,
      modules,
      plannedFiles: plannedFiles.map((item) => item.relFile),
      plannedScripts,
      runtimeStatus: "仅预览，未写入",
      mergeGateStatus: "强制合并检查未核实",
    };
  }

  if (includeCoreScripts) {
    const latestPkgRaw = fs.readFileSync(pkgPath, "utf8");
    if (sha256(latestPkgRaw) !== snapshots.get(pkgPath)) {
      return {
        ok: false,
        status: "conflict",
        app: appReport.app,
        modules,
        conflicts: [{ target: "package.json", reason: "检测到并发修改，已中止写入" }],
      };
    }
  }

  const createdFiles = [];
  const createdDirs = [];

  try {
    for (const item of plannedFiles) {
      const parent = path.dirname(item.destPath);
      if (!fs.existsSync(parent)) {
        fs.mkdirSync(parent, { recursive: true });
        createdDirs.push(parent);
      }
      const content = fs.readFileSync(item.srcPath);
      fs.writeFileSync(item.destPath, content, { flag: "wx" });
      createdFiles.push(item.destPath);
    }

    if (includeCoreScripts && scriptKeysToAdd.length > 0 && pkg) {
      const updatedPkg = {
        ...pkg,
        scripts: {
          ...existingScripts,
          ...plannedScripts,
        },
      };
      fs.writeFileSync(pkgPath, `${JSON.stringify(updatedPkg, null, 2)}\n`, "utf8");
    }

    return {
      ok: true,
      status: "enhanced",
      app: appReport.app,
      modules,
      changedFiles: [
        ...plannedFiles.map((item) => item.relFile),
        ...(scriptKeysToAdd.length > 0 ? ["package.json"] : []),
      ],
      addedScripts: scriptKeysToAdd,
      runtimeStatus: "配置已补，运行待核实",
      mergeGateStatus: "强制合并检查未核实",
    };
  } catch (error) {
    for (const file of createdFiles.reverse()) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
    for (const dir of createdDirs.reverse()) {
      if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
        fs.rmdirSync(dir);
      }
    }
    return {
      ok: false,
      status: "failed",
      app: appReport.app,
      modules,
      errors: [error instanceof Error ? error.message : String(error)],
    };
  }
}

function parseCliArgs(argv) {
  const result = {};
  for (const arg of argv) {
    if (arg === "--dry-run") result.dryRun = true;
    else if (arg.startsWith("--app=")) result.app = arg.slice(6);
    else if (arg.startsWith("--modules=")) result.modules = arg.slice(10);
    else if (!arg.startsWith("--")) result.repoRoot = arg;
  }
  return result;
}

const isMain =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const res = enhanceRepo(parseCliArgs(process.argv.slice(2)));
  writeLine(process.stdout, JSON.stringify(res, null, 2));
  process.exitCode = res.ok ? 0 : 1;
}
