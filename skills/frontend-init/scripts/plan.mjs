import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NAME_RE = /^[a-z][a-z0-9-]{0,62}[a-z0-9]?$/;

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

export function loadRegistry(skillRoot = SKILL_ROOT) {
  const registryPath = path.join(skillRoot, "adapters", "registry.json");
  return JSON.parse(fs.readFileSync(registryPath, "utf8"));
}

function normalizeRealPath(inputPath) {
  const resolved = path.resolve(inputPath);
  const trailing = [];
  let current = resolved;
  while (true) {
    if (fs.existsSync(current)) {
      const real = fs.realpathSync(current);
      return trailing.length === 0 ? real : path.join(real, ...trailing.reverse());
    }
    const parent = path.dirname(current);
    if (parent === current) return resolved;
    trailing.push(path.basename(current));
    current = parent;
  }
}

function isInsideOrEqual(candidate, allowedRoot) {
  const normCandidate = normalizeRealPath(candidate);
  const normRoot = normalizeRealPath(allowedRoot);
  const rel = path.relative(normRoot, normCandidate);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function isAncestorSymlink(targetPath, allowedRoot) {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedRoot = path.resolve(allowedRoot);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return false;

  let cursor = resolvedRoot;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, part);
    if (!fs.existsSync(cursor)) break;
    if (fs.lstatSync(cursor).isSymbolicLink()) return true;
  }
  return false;
}

export function buildPlan(input, skillRoot = SKILL_ROOT) {
  const errors = [];
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const framework = typeof input.framework === "string" ? input.framework.trim().toLowerCase() : "";
  const preset =
    typeof input.preset === "string" && input.preset.trim()
      ? input.preset.trim().toLowerCase()
      : "spa";
  const allowedRoot = path.resolve(input.allowedRoot ?? process.cwd());

  if (!name) {
    errors.push({ code: "MISSING_NAME", message: "缺少必填参数 name" });
  } else if (
    !NAME_RE.test(name) ||
    name.includes("--") ||
    name.includes("/") ||
    name.includes("\\")
  ) {
    errors.push({
      code: "INVALID_NAME",
      message: `项目名 "${name}" 非法：须为 1–64 位小写字母/数字/短横线，以字母开头且不含连续短横线或路径分隔符`,
    });
  }

  if (!framework) {
    errors.push({
      code: "MISSING_FRAMEWORK",
      message: "未指定 framework（请选择 react 或 vue）；选择前不会写入任何文件",
    });
  } else if (framework !== "react" && framework !== "vue") {
    errors.push({
      code: "UNSUPPORTED_FRAMEWORK",
      message: `不支持的框架 "${framework}"（首期仅支持 react 或 vue）`,
    });
  }

  const registry = loadRegistry(skillRoot);
  let adapter = null;

  if (framework === "react" || framework === "vue") {
    const blocked = registry.unsupportedCombinations.find(
      (item) => item.framework === framework && item.preset === preset,
    );
    if (blocked) {
      errors.push({ code: "UNSUPPORTED_COMBINATION", message: blocked.reason });
    } else {
      adapter =
        registry.adapters.find((item) => item.framework === framework && item.preset === preset) ??
        null;
      if (!adapter) {
        errors.push({
          code: "ADAPTER_NOT_FOUND",
          message: `未找到匹配 ${framework} + ${preset} 的适配器`,
        });
      }
    }
  }

  const targetDir = name
    ? path.resolve(input.target ?? path.join(allowedRoot, name))
    : path.resolve(allowedRoot);

  if (name) {
    if (!isInsideOrEqual(targetDir, allowedRoot) || targetDir === normalizeRealPath(allowedRoot)) {
      errors.push({
        code: "TARGET_OUT_OF_BOUNDS",
        message: `目标路径越界或等于授权根目录: ${targetDir}`,
      });
    } else if (isAncestorSymlink(targetDir, allowedRoot)) {
      errors.push({
        code: "TARGET_SYMLINK_FORBIDDEN",
        message: `目标路径或其祖先目录为符号链接，拒绝写入: ${targetDir}`,
      });
    } else if (fs.existsSync(targetDir)) {
      const stat = fs.lstatSync(targetDir);
      if (stat.isSymbolicLink()) {
        errors.push({
          code: "TARGET_SYMLINK_FORBIDDEN",
          message: `目标路径为符号链接，拒绝写入: ${targetDir}`,
        });
      } else if (!stat.isDirectory()) {
        errors.push({
          code: "TARGET_NOT_DIRECTORY",
          message: `目标路径已存在且不是目录: ${targetDir}`,
        });
      } else {
        const entries = fs.readdirSync(targetDir);
        const manifestPath = path.join(targetDir, ".frontend-init-manifest.json");
        if (entries.length > 0 && !fs.existsSync(manifestPath)) {
          errors.push({
            code: "TARGET_NON_EMPTY",
            message: `目标目录非空且非本工具生成工程，禁止覆盖: ${targetDir}`,
          });
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    request: { name, framework, preset, allowedRoot, targetDir },
    adapter,
    upstreamArgs: adapter
      ? adapter.upstream.argsTemplate.map((token) => token.replaceAll("{{name}}", name))
      : [],
  };
}

function parseCliArgs(argv) {
  const result = {};
  for (const arg of argv) {
    if (arg.startsWith("--name=")) result.name = arg.slice(7);
    else if (arg.startsWith("--framework=")) result.framework = arg.slice(12);
    else if (arg.startsWith("--preset=")) result.preset = arg.slice(9);
    else if (arg.startsWith("--target=")) result.target = arg.slice(9);
    else if (arg.startsWith("--allowed-root=")) result.allowedRoot = arg.slice(15);
  }
  return result;
}

const isMain =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const plan = buildPlan(parseCliArgs(process.argv.slice(2)));
  writeLine(process.stdout, JSON.stringify(plan, null, 2));
  process.exitCode = plan.ok ? 0 : 1;
}
