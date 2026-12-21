import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditRepo } from "./audit.mjs";

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHARED_DIR = path.join(SKILL_ROOT, "assets", "shared");

const SAFE_ADDITIVE_FILES = [
  "engineering/policy.json",
  "scripts/check-boundaries.mjs",
  "scripts/check-dist.mjs",
  "scripts/release-rehearse.mjs",
];

const SAFE_ADDITIVE_SCRIPTS = {
  "check:boundaries": "node scripts/check-boundaries.mjs",
  "check:dist": "node scripts/check-dist.mjs",
  "release:rehearse": "node scripts/release-rehearse.mjs",
};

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

  const plannedFiles = [];
  const conflicts = [];
  const snapshots = new Map();

  for (const relFile of SAFE_ADDITIVE_FILES) {
    const destPath = path.join(appDir, relFile);
    if (fs.existsSync(destPath)) {
      const stat = fs.lstatSync(destPath);
      if (stat.isSymbolicLink()) {
        conflicts.push({ target: relFile, reason: "目标文件为符号链接，禁止覆盖或跟随" });
      }
      // Existing regular files are preserved untouched (only missing files are added)
      continue;
    }
    const srcPath = path.join(SHARED_DIR, relFile);
    plannedFiles.push({ relFile, srcPath, destPath });
  }

  // Inspect package.json scripts strictly for missing keys vs conflicting customized values
  const pkgPath = path.join(appDir, "package.json");
  const pkgStat = fs.lstatSync(pkgPath);
  if (pkgStat.isSymbolicLink()) {
    conflicts.push({ target: "package.json", reason: "package.json 为符号链接，禁止修改" });
  }

  const pkgRaw = fs.readFileSync(pkgPath, "utf8");
  snapshots.set(pkgPath, sha256(pkgRaw));
  const pkg = JSON.parse(pkgRaw);
  const existingScripts = pkg.scripts ?? {};
  const plannedScripts = {};

  for (const [key, desiredCmd] of Object.entries(SAFE_ADDITIVE_SCRIPTS)) {
    if (!(key in existingScripts)) {
      plannedScripts[key] = desiredCmd;
    } else if (existingScripts[key] !== desiredCmd) {
      conflicts.push({
        target: `package.json#scripts.${key}`,
        reason: `已存在自定义值 "${existingScripts[key]}"，禁止覆盖（整组中止）`,
      });
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      status: "conflict",
      app: appReport.app,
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
      plannedFiles: plannedFiles.map((item) => item.relFile),
      plannedScripts,
      runtimeStatus: "仅预览，未写入",
      mergeGateStatus: "强制合并检查未核实",
    };
  }

  // Re-verify package.json digest immediately before writing to prevent concurrent clobbering
  const latestPkgRaw = fs.readFileSync(pkgPath, "utf8");
  if (sha256(latestPkgRaw) !== snapshots.get(pkgPath)) {
    return {
      ok: false,
      status: "conflict",
      app: appReport.app,
      conflicts: [{ target: "package.json", reason: "检测到并发修改，已中止写入" }],
    };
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

    if (scriptKeysToAdd.length > 0) {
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
      changedFiles: [
        ...plannedFiles.map((item) => item.relFile),
        ...(scriptKeysToAdd.length > 0 ? ["package.json"] : []),
      ],
      addedScripts: scriptKeysToAdd,
      runtimeStatus: "配置已补，运行待核实",
      mergeGateStatus: "强制合并检查未核实",
    };
  } catch (error) {
    // Roll back only files created by this invocation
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
      errors: [error instanceof Error ? error.message : String(error)],
    };
  }
}

function parseCliArgs(argv) {
  const result = {};
  for (const arg of argv) {
    if (arg === "--dry-run") result.dryRun = true;
    else if (arg.startsWith("--app=")) result.app = arg.slice(6);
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
