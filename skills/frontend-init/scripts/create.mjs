import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPlan } from "./plan.mjs";

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_NAME = ".frontend-init-manifest.json";

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function sha256Text(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results.sort();
}

function computeFileDigests(rootDir) {
  const digests = {};
  for (const full of walkFiles(rootDir)) {
    const rel = path.relative(rootDir, full).replaceAll(path.sep, "/");
    if (rel === MANIFEST_NAME) continue;
    digests[rel] = sha256Text(fs.readFileSync(full));
  }
  return digests;
}

function copyTemplateTree(srcDir, destDir, appName) {
  for (const full of walkFiles(srcDir)) {
    const rel = path.relative(srcDir, full);
    const outPath = path.join(destDir, rel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    if (/\.(ts|tsx|vue|js|mjs|json|md|css|html)$/.test(rel)) {
      const content = fs.readFileSync(full, "utf8").replaceAll("__APP_NAME__", appName);
      fs.writeFileSync(outPath, content, "utf8");
    } else {
      fs.copyFileSync(full, outPath);
    }
  }
}

function checkForbiddenPatterns(projectDir, forbiddenPatterns) {
  const hits = [];
  for (const full of walkFiles(projectDir)) {
    const rel = path.relative(projectDir, full).replaceAll(path.sep, "/");
    if (rel === MANIFEST_NAME) continue;
    if (forbiddenPatterns.some((pattern) => rel.includes(pattern))) {
      hits.push({ file: rel, pattern: "path-match" });
      continue;
    }
    if (/\.(ts|tsx|vue|js|mjs|json|html)$/.test(rel)) {
      const text = fs.readFileSync(full, "utf8");
      for (const pattern of forbiddenPatterns) {
        if (pattern.startsWith(".")) continue;
        if (text.includes(pattern)) {
          hits.push({ file: rel, pattern });
        }
      }
    }
  }
  return hits;
}

function buildBaselineStatuses(generated) {
  return {
    W01: generated ? "unverified" : "not-applicable",
    W02: generated ? "unverified" : "not-applicable",
    W03: generated ? "unverified" : "not-applicable",
    W04: generated ? "unverified" : "not-applicable",
    W05: generated ? "unverified" : "not-applicable",
    W06: generated ? "unverified" : "not-applicable",
    W07: generated ? "unverified" : "not-applicable",
    W08: generated ? "unverified" : "not-applicable",
  };
}

function buildEmptyGateReport() {
  const gates = {};
  for (let i = 1; i <= 10; i += 1) {
    gates[`G${String(i).padStart(2, "0")}`] = { status: "unverified", source: "static-plan" };
  }
  return gates;
}

function acquireLock(lockPath) {
  try {
    const fd = fs.openSync(lockPath, "wx");
    fs.writeFileSync(fd, `${process.pid}\n`, "utf8");
    fs.closeSync(fd);
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") {
      return false;
    }
    throw error;
  }
}

export function createFrontendProject(options, skillRoot = SKILL_ROOT) {
  const plan = buildPlan(options, skillRoot);
  if (!plan.ok || !plan.adapter) {
    return {
      ok: false,
      status: "conflict",
      errors: plan.errors,
      plan,
      baseline: buildBaselineStatuses(false),
      gates: buildEmptyGateReport(),
    };
  }

  const { name, targetDir, framework, preset } = plan.request;
  const adapter = plan.adapter;
  const dryRun = Boolean(options.dryRun);
  const skipUpstream = Boolean(options.skipUpstream);

  // Idempotent re-run detection before touching any lock or staging directory
  const existingManifestPath = path.join(targetDir, MANIFEST_NAME);
  if (fs.existsSync(existingManifestPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(existingManifestPath, "utf8"));
      if (
        existing.name === name &&
        existing.framework === framework &&
        existing.preset === preset &&
        existing.adapterId === adapter.id
      ) {
        const currentDigests = computeFileDigests(targetDir);
        const unchanged =
          JSON.stringify(currentDigests) === JSON.stringify(existing.fileDigests ?? {});
        if (unchanged) {
          return {
            ok: true,
            status: "noop-identical",
            targetDir,
            adapterId: adapter.id,
            upstreamVersion: adapter.upstream.version,
            baseline: buildBaselineStatuses(true),
            gates: buildEmptyGateReport(),
          };
        }
      }
      return {
        ok: false,
        status: "conflict",
        errors: [
          {
            code: "TARGET_MODIFIED_OR_MISMATCH",
            message: `目标目录已存在已修改或不同配置的工程，禁止覆盖: ${targetDir}`,
          },
        ],
        targetDir,
        baseline: buildBaselineStatuses(false),
        gates: buildEmptyGateReport(),
      };
    } catch {
      return {
        ok: false,
        status: "conflict",
        errors: [{ code: "TARGET_NON_EMPTY", message: "目标目录清单无法解析，禁止覆盖" }],
        targetDir,
      };
    }
  }

  if (dryRun) {
    return {
      ok: true,
      status: "dry-run",
      targetDir,
      adapterId: adapter.id,
      upstreamArgs: plan.upstreamArgs,
      baseline: buildBaselineStatuses(false),
      gates: buildEmptyGateReport(),
    };
  }

  const parentDir = path.dirname(targetDir);
  fs.mkdirSync(parentDir, { recursive: true });
  const lockPath = path.join(parentDir, `.${name}.frontend-init.lock`);
  if (!acquireLock(lockPath)) {
    return {
      ok: false,
      status: "conflict",
      errors: [{ code: "CONCURRENT_LOCK", message: `检测到同目标并发创建锁: ${lockPath}` }],
      targetDir,
    };
  }

  const stagingRoot = fs.mkdtempSync(path.join(parentDir, `.${name}.staging-`));
  const stagingAppDir = path.join(stagingRoot, name);
  const ownedArtifacts = [stagingRoot];

  try {
    if (skipUpstream) {
      fs.mkdirSync(stagingAppDir, { recursive: true });
      fs.writeFileSync(
        path.join(stagingAppDir, "package.json"),
        `${JSON.stringify({ name, version: "0.0.0", private: true, type: "module", scripts: {} }, null, 2)}\n`,
        "utf8",
      );
      fs.writeFileSync(
        path.join(stagingAppDir, "tsconfig.json"),
        `${JSON.stringify(
          {
            compilerOptions: {
              target: "ES2023",
              module: "NodeNext",
              moduleResolution: "NodeNext",
              strict: true,
              noUncheckedIndexedAccess: true,
              baseUrl: ".",
              paths: { "@/*": ["src/*"] },
            },
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
    } else {
      const execResult = spawnSync("pnpm", ["dlx", ...plan.upstreamArgs], {
        cwd: stagingRoot,
        stdio: "pipe",
        encoding: "utf8",
        timeout: 180_000,
        shell: false,
      });
      if (execResult.status !== 0) {
        return {
          ok: false,
          status: "failed",
          failedStep: "upstream-scaffold",
          targetDir,
          errors: [
            {
              code: "UPSTREAM_CLI_FAILED",
              message: (execResult.stderr || execResult.stdout || "上游脚手架执行失败").slice(
                0,
                800,
              ),
            },
          ],
          recoverySteps: [
            "检查网络与 pnpm 版本后重试",
            "本次暂存目录已清理，目标目录保持未写入状态",
          ],
        };
      }
    }

    // Overlay shared neutral assets and adapter template
    const sharedDir = path.join(skillRoot, "assets", "shared");
    const adapterDir = path.join(skillRoot, "adapters", adapter.id);
    const adapterMeta = JSON.parse(fs.readFileSync(path.join(adapterDir, "adapter.json"), "utf8"));

    copyTemplateTree(sharedDir, stagingAppDir, name);
    copyTemplateTree(path.join(adapterDir, "template"), stagingAppDir, name);

    // Apply adapter policy overrides (e.g. framework-generated modules like routeTree.gen)
    const policyPath = path.join(stagingAppDir, "engineering", "policy.json");
    if (adapterMeta.policyOverrides && fs.existsSync(policyPath)) {
      const policy = JSON.parse(fs.readFileSync(policyPath, "utf8"));
      if (adapterMeta.policyOverrides.boundaries) {
        policy.boundaries = {
          ...(policy.boundaries ?? {}),
          ...adapterMeta.policyOverrides.boundaries,
        };
      }
      fs.writeFileSync(policyPath, `${JSON.stringify(policy, null, 2)}\n`, "utf8");
    }

    function patchDevScriptPort(existingDev, runtime, port) {
      if (!port) return existingDev;
      if (runtime === "nextjs") {
        if (!existingDev) return `next dev -p ${port}`;
        if (/(?:-p|--port)(?:=|\s+)\d+/.test(existingDev)) {
          return existingDev.replace(/(?:-p|--port)(?:=|\s+)\d+/, `-p ${port}`);
        }
        return `${existingDev} -p ${port}`;
      }
      if (!existingDev) return `vite dev --port ${port}`;
      if (/--port(?:=|\s+)\d+/.test(existingDev)) {
        return existingDev.replace(/--port(?:=|\s+)\d+/, `--port ${port}`);
      }
      return `${existingDev} --port ${port}`;
    }

    function cleanupWorkspaceSubappArtifacts(appDir) {
      const removed = [];
      for (const forbidden of [
        ".git",
        "pnpm-lock.yaml",
        "package-lock.json",
        "yarn.lock",
        "bun.lock",
        "bun.lockb",
      ]) {
        const full = path.join(appDir, forbidden);
        if (fs.existsSync(full)) {
          fs.rmSync(full, { recursive: true, force: true });
          removed.push(forbidden);
        }
      }
      return removed;
    }

    function collectFloatingDeps(pkg) {
      const floating = [];
      for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
        for (const [dep, ver] of Object.entries(pkg?.[section] ?? {})) {
          if (typeof ver === "string" && (ver.trim() === "latest" || ver.trim() === "*")) {
            floating.push({ section, name: dep, version: ver.trim() });
          }
        }
      }
      return floating;
    }

    // Merge scripts into package.json and sanitize workspace subapp conflicts
    let workspaceCleaned = [];
    let floatingDepsToPin = [];
    const pkgPath = path.join(stagingAppDir, "package.json");
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      pkg.name = name;
      pkg.scripts = { ...(pkg.scripts ?? {}), ...(adapterMeta.scriptsToAdd ?? {}) };
      if (plan.workspace?.enabled) {
        delete pkg.packageManager;
        if (plan.workspace.allocatedPort) {
          pkg.scripts.dev = patchDevScriptPort(
            pkg.scripts.dev,
            adapter.runtime,
            plan.workspace.allocatedPort,
          );
        }
        workspaceCleaned = cleanupWorkspaceSubappArtifacts(stagingAppDir);
        floatingDepsToPin = collectFloatingDeps(pkg);
      }
      fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
    }

    // Cross-framework & private-dependency hygiene check
    const forbiddenHits = checkForbiddenPatterns(
      stagingAppDir,
      adapterMeta.forbiddenPatterns ?? [],
    );
    if (forbiddenHits.length > 0) {
      return {
        ok: false,
        status: "failed",
        failedStep: "hygiene-check",
        errors: forbiddenHits.map((hit) => ({
          code: "FORBIDDEN_PATTERN",
          message: `${hit.file} 命中禁用特征: ${hit.pattern}`,
        })),
      };
    }

    // Write manifest before atomic move
    const fileDigests = computeFileDigests(stagingAppDir);
    const manifest = {
      schemaVersion: "1.0.0",
      name,
      framework,
      preset,
      adapterId: adapter.id,
      upstreamPackage: adapter.upstream.package,
      upstreamVersion: adapter.upstream.version,
      upstreamMode: skipUpstream ? "skipped-offline" : "executed",
      workspaceMode: Boolean(plan.workspace?.enabled),
      allocatedPort: plan.workspace?.allocatedPort ?? null,
      fileDigests,
    };
    fs.writeFileSync(
      path.join(stagingAppDir, MANIFEST_NAME),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );

    if (fs.existsSync(targetDir)) {
      const remaining = fs.readdirSync(targetDir);
      if (remaining.length > 0) {
        return {
          ok: false,
          status: "conflict",
          errors: [
            { code: "TARGET_BECAME_NON_EMPTY", message: "交付前目标目录已变为非空，中止写入" },
          ],
        };
      }
      fs.rmdirSync(targetDir);
    }

    fs.renameSync(stagingAppDir, targetDir);

    const nextSteps = plan.workspace?.enabled
      ? [
          `cd ${plan.workspace.workspaceRoot}`,
          "pnpm install",
          `pnpm --filter ${name} check:boundaries`,
          `pnpm --filter ${name} build && pnpm --filter ${name} check:dist`,
        ]
      : [`cd ${name}`, "pnpm install", "pnpm check:boundaries", "pnpm build && pnpm check:dist"];

    return {
      ok: true,
      status: "generated",
      targetDir,
      adapterId: adapter.id,
      upstreamVersion: adapter.upstream.version,
      upstreamMode: skipUpstream ? "skipped-offline" : "executed",
      workspace: plan.workspace,
      workspaceCleaned,
      floatingDepsToPin,
      baseline: buildBaselineStatuses(true),
      gates: buildEmptyGateReport(),
      nextSteps,
    };
  } finally {
    for (const tempPath of ownedArtifacts) {
      if (fs.existsSync(tempPath)) {
        fs.rmSync(tempPath, { recursive: true, force: true });
      }
    }
    if (fs.existsSync(lockPath)) {
      fs.unlinkSync(lockPath);
    }
  }
}

function parseCliArgs(argv) {
  const result = {};
  for (const arg of argv) {
    if (arg === "--dry-run") result.dryRun = true;
    else if (arg === "--skip-upstream") result.skipUpstream = true;
    else if (arg === "--workspace") result.workspace = true;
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
  const outcome = createFrontendProject(parseCliArgs(process.argv.slice(2)));
  writeLine(process.stdout, JSON.stringify(outcome, null, 2));
  process.exitCode = outcome.ok ? 0 : 1;
}
