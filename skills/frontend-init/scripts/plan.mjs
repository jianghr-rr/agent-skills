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

function safeReadJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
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

function findWorkspaceRoot(startDir) {
  let cursor = path.resolve(startDir);
  for (let depth = 0; depth <= 4; depth += 1) {
    const hasWorkspaceYaml = fs.existsSync(path.join(cursor, "pnpm-workspace.yaml"));
    const rootPkg = safeReadJson(path.join(cursor, "package.json"));
    const hasWorkspacesField = Boolean(rootPkg?.workspaces);
    if (hasWorkspaceYaml || hasWorkspacesField) {
      return {
        workspaceRoot: cursor,
        rootPackageManager:
          typeof rootPkg?.packageManager === "string" ? rootPkg.packageManager.trim() : null,
      };
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return null;
}

function extractPortFromDevScript(devScript) {
  if (typeof devScript !== "string" || !devScript.trim()) return null;
  const explicitMatch = /(?:--port(?:=|\s+)|-p\s+)(\d{2,5})\b/.exec(devScript);
  if (explicitMatch?.[1]) {
    const parsed = Number.parseInt(explicitMatch[1], 10);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  if (/\bnext\s+dev\b/.test(devScript)) return 3000;
  if (/\bvite\b/.test(devScript)) return 5173;
  return null;
}

function scanWorkspaceUsedPorts(workspaceRoot) {
  const used = new Set();
  for (const container of ["apps", "projects"]) {
    const containerDir = path.join(workspaceRoot, container);
    if (!fs.existsSync(containerDir)) continue;
    for (const entry of fs.readdirSync(containerDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") {
        continue;
      }
      const pkg = safeReadJson(path.join(containerDir, entry.name, "package.json"));
      const port = extractPortFromDevScript(pkg?.scripts?.dev);
      if (port !== null) {
        used.add(port);
      }
    }
  }
  return [...used].sort((a, b) => a - b);
}

function pickAvailablePort(usedPorts, basePort = 3000) {
  const usedSet = new Set(usedPorts);
  let candidate = basePort;
  while (usedSet.has(candidate)) {
    candidate += 1;
  }
  return candidate;
}

export function buildPlan(input, skillRoot = SKILL_ROOT) {
  const errors = [];
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const requestedAdapterId =
    typeof input.adapter === "string" ? input.adapter.trim().toLowerCase() : "";
  const rawFramework =
    typeof input.framework === "string" ? input.framework.trim().toLowerCase() : "";
  const rawPreset = typeof input.preset === "string" ? input.preset.trim().toLowerCase() : "";
  const allowedRoot = path.resolve(input.allowedRoot ?? process.cwd());
  const workspaceMode = Boolean(input.workspace);
  const rawPort = input.port;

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

  let requestedPort = null;
  if (rawPort !== undefined && rawPort !== null && String(rawPort).trim() !== "") {
    const parsedPort = Number.parseInt(String(rawPort), 10);
    if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
      errors.push({
        code: "INVALID_PORT",
        message: `端口号 "${rawPort}" 非法：须为 1024–65535 的整数`,
      });
    } else {
      requestedPort = parsedPort;
    }
  }

  const registry = loadRegistry(skillRoot);
  let adapter = null;
  let framework = rawFramework;
  let preset = rawPreset || "spa";
  let alternativeAdapters = [];

  if (requestedAdapterId) {
    const matched = registry.adapters.find((item) => item.id === requestedAdapterId) ?? null;
    if (!matched) {
      errors.push({
        code: "ADAPTER_NOT_FOUND",
        message: `未找到指定适配器 "${requestedAdapterId}"，可选值: ${registry.adapters.map((item) => item.id).join(", ")}`,
      });
    } else {
      if (rawFramework && rawFramework !== matched.framework) {
        errors.push({
          code: "ADAPTER_MISMATCH",
          message: `适配器 "${matched.id}" 仅适用于 framework=${matched.framework}，与传入的 framework=${rawFramework} 冲突`,
        });
      }
      if (rawPreset && rawPreset !== matched.preset) {
        errors.push({
          code: "ADAPTER_MISMATCH",
          message: `适配器 "${matched.id}" 仅适用于 preset=${matched.preset}，与传入的 preset=${rawPreset} 冲突`,
        });
      }
      framework = rawFramework || matched.framework;
      preset = rawPreset || matched.preset;
      if (errors.every((e) => e.code !== "ADAPTER_MISMATCH")) {
        adapter = matched;
      }
    }
  } else {
    if (!framework) {
      errors.push({
        code: "MISSING_FRAMEWORK",
        message: "未指定 framework（请选择 react 或 vue）；选择前不会写入任何文件",
      });
    } else if (framework !== "react" && framework !== "vue") {
      errors.push({
        code: "UNSUPPORTED_FRAMEWORK",
        message: `不支持的框架 "${framework}"（当前仅支持 react 或 vue）`,
      });
    }

    if (framework === "react" || framework === "vue") {
      const blocked = registry.unsupportedCombinations.find(
        (item) => item.framework === framework && item.preset === preset,
      );
      if (blocked) {
        errors.push({ code: "UNSUPPORTED_COMBINATION", message: blocked.reason });
      } else {
        const candidates = registry.adapters.filter(
          (item) => item.framework === framework && item.preset === preset,
        );
        adapter = candidates[0] ?? null;
        alternativeAdapters = candidates.slice(1).map((item) => item.id);
        if (!adapter) {
          errors.push({
            code: "ADAPTER_NOT_FOUND",
            message: `未找到匹配 ${framework} + ${preset} 的适配器`,
          });
        }
      }
    }
  }

  let workspace = {
    enabled: false,
    workspaceRoot: null,
    rootPackageManager: null,
    usedPorts: [],
    allocatedPort: requestedPort,
  };

  if (workspaceMode) {
    const detected = findWorkspaceRoot(allowedRoot);
    if (!detected) {
      errors.push({
        code: "WORKSPACE_ROOT_NOT_FOUND",
        message: `未在 ${allowedRoot} 或其上层目录检测到工作区根（pnpm-workspace.yaml 或 package.json#workspaces）`,
      });
    } else {
      const usedPorts = scanWorkspaceUsedPorts(detected.workspaceRoot);
      let allocatedPort = requestedPort;
      if (requestedPort !== null) {
        if (usedPorts.includes(requestedPort)) {
          errors.push({
            code: "PORT_CONFLICT",
            message: `显式端口 ${requestedPort} 已被工作区已有应用占用（已用端口: ${usedPorts.join(", ")}）`,
          });
        }
      } else {
        allocatedPort = pickAvailablePort(usedPorts, 3000);
      }
      workspace = {
        enabled: true,
        workspaceRoot: detected.workspaceRoot,
        rootPackageManager: detected.rootPackageManager,
        usedPorts,
        allocatedPort,
      };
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
    request: {
      name,
      framework,
      preset,
      adapter: requestedAdapterId || (adapter?.id ?? ""),
      workspace: workspaceMode,
      port: requestedPort,
      allowedRoot,
      targetDir,
    },
    workspace,
    adapter,
    alternativeAdapters,
    upstreamArgs: adapter
      ? adapter.upstream.argsTemplate.map((token) => token.replaceAll("{{name}}", name))
      : [],
  };
}

function parseCliArgs(argv) {
  const result = {};
  for (const arg of argv) {
    if (arg === "--workspace") result.workspace = true;
    else if (arg.startsWith("--port=")) result.port = arg.slice(7);
    else if (arg.startsWith("--name=")) result.name = arg.slice(7);
    else if (arg.startsWith("--framework=")) result.framework = arg.slice(12);
    else if (arg.startsWith("--preset=")) result.preset = arg.slice(9);
    else if (arg.startsWith("--adapter=")) result.adapter = arg.slice(10);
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
