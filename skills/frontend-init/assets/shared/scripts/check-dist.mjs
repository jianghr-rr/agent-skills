import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results.sort();
}

function parseInitialAssetsFromHtml(htmlContent) {
  const assets = new Set();
  const scriptRe = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  const linkRe = /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi;

  for (const match of htmlContent.matchAll(scriptRe)) {
    if (match[1]) assets.add(match[1]);
  }
  for (const match of htmlContent.matchAll(linkRe)) {
    const tag = match[0];
    const href = match[1];
    if (
      href &&
      (/\brel=["']stylesheet["']/i.test(tag) || /\brel=["']modulepreload["']/i.test(tag))
    ) {
      assets.add(href);
    }
  }
  return [...assets];
}

function measureRoutesFromManifest(distDir, routeManifestPath) {
  const raw = JSON.parse(fs.readFileSync(routeManifestPath, "utf8"));
  const routes = raw?.routes;
  if (!routes || typeof routes !== "object") {
    throw new Error(`路由清单缺少合法 routes 对象: ${routeManifestPath}`);
  }

  const parent = new Map();
  for (const [id, route] of Object.entries(routes)) {
    for (const child of route?.children ?? []) {
      parent.set(child, id);
    }
  }

  const gzipCache = new Map();
  const sizeOf = (assetRef) => {
    const cleanRef = assetRef.split(/[?#]/)[0] ?? assetRef;
    const normalizedRel = cleanRef.replace(/^\/+/, "");
    if (gzipCache.has(normalizedRel)) {
      return gzipCache.get(normalizedRel);
    }
    const abs = path.resolve(distDir, normalizedRel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      throw new Error(`路由预加载资源缺失: ${normalizedRel}`);
    }
    const bytes = zlib.gzipSync(fs.readFileSync(abs), { level: 9 }).byteLength;
    gzipCache.set(normalizedRel, bytes);
    return bytes;
  };

  const rows = [];
  for (const id of Object.keys(routes)) {
    if (id.startsWith("/api/")) continue;
    const route = routes[id];
    if (Array.isArray(route?.children) && route.children.length > 0) continue;

    const chain = [];
    const seenChain = new Set();
    for (let cur = id; cur && !seenChain.has(cur); cur = parent.get(cur)) {
      seenChain.add(cur);
      chain.unshift(cur);
    }

    const assets = new Set();
    for (const routeId of chain) {
      for (const preload of routes[routeId]?.preloads ?? []) {
        if (typeof preload === "string" && !/^https?:\/\//.test(preload)) {
          assets.add(preload);
        }
      }
    }

    let initialJsGzipBytes = 0;
    let initialCssGzipBytes = 0;
    let maxChunkGzipBytes = 0;
    let maxChunk = "";

    for (const asset of assets) {
      const cleanRef = asset.split(/[?#]/)[0] ?? asset;
      const bytes = sizeOf(cleanRef);
      if (cleanRef.endsWith(".css")) {
        initialCssGzipBytes += bytes;
      } else if (cleanRef.endsWith(".js") || cleanRef.endsWith(".mjs")) {
        initialJsGzipBytes += bytes;
        if (bytes > maxChunkGzipBytes) {
          maxChunkGzipBytes = bytes;
          maxChunk = cleanRef;
        }
      }
    }

    rows.push({
      id,
      initialJsGzipBytes,
      initialCssGzipBytes,
      maxChunkGzipBytes,
      maxChunk,
      files: assets.size,
    });
  }

  rows.sort((a, b) => b.initialJsGzipBytes - a.initialJsGzipBytes || a.id.localeCompare(b.id));
  return rows;
}

function buildBaselinePayload(mode, slackBytes, routes, totals) {
  if (mode === "routes") {
    const routeMap = {};
    for (const row of routes) {
      routeMap[row.id] = {
        initialJsGzipBytes: row.initialJsGzipBytes,
        initialCssGzipBytes: row.initialCssGzipBytes,
        maxChunkGzipBytes: row.maxChunkGzipBytes,
      };
    }
    return {
      schemaVersion: "1.0.0",
      mode: "routes",
      slackBytes,
      routes: routeMap,
    };
  }
  return {
    schemaVersion: "1.0.0",
    mode,
    slackBytes,
    totals,
  };
}

function evaluateRatchet(baselinePath, mode, defaultSlackBytes, routes, totals) {
  if (!fs.existsSync(baselinePath)) {
    return {
      ok: false,
      errors: [`缺少体积基线文件 ${baselinePath}，请先运行 --write-baseline 生成基线`],
    };
  }

  const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  const slack = typeof baseline.slackBytes === "number" ? baseline.slackBytes : defaultSlackBytes;
  const failures = [];

  if (mode === "routes") {
    const baseRoutes = baseline.routes ?? {};
    const measuredMap = new Map(routes.map((row) => [row.id, row]));

    for (const [id, budget] of Object.entries(baseRoutes)) {
      const row = measuredMap.get(id);
      if (!row) {
        failures.push(`棘轮失败：基线中的路由 ${id} 在本次构建已不存在，请更新基线`);
        continue;
      }
      if (row.initialJsGzipBytes > budget.initialJsGzipBytes + slack) {
        failures.push(
          `棘轮失败：路由 ${id} 首屏 JS ${row.initialJsGzipBytes}B > 基线 ${budget.initialJsGzipBytes}B (+${slack}B)`,
        );
      }
      if (
        typeof budget.maxChunkGzipBytes === "number" &&
        row.maxChunkGzipBytes > budget.maxChunkGzipBytes + slack
      ) {
        failures.push(
          `棘轮失败：路由 ${id} 最大 chunk ${row.maxChunkGzipBytes}B > 基线 ${budget.maxChunkGzipBytes}B (+${slack}B)`,
        );
      }
    }

    for (const row of routes) {
      if (!(row.id in baseRoutes)) {
        failures.push(
          `棘轮失败：新叶子路由 ${row.id}（${row.initialJsGzipBytes}B）未在基线登记，请先运行 --write-baseline`,
        );
      }
    }
  } else {
    const baseTotals = baseline.totals;
    if (!baseTotals) {
      failures.push("棘轮失败：基线文件缺少 totals 字段或与当前检查模式不匹配");
    } else {
      if (totals.initialJsGzipBytes > baseTotals.initialJsGzipBytes + slack) {
        failures.push(
          `棘轮失败：首屏 JS ${totals.initialJsGzipBytes}B > 基线 ${baseTotals.initialJsGzipBytes}B (+${slack}B)`,
        );
      }
      if (totals.initialCssGzipBytes > baseTotals.initialCssGzipBytes + slack) {
        failures.push(
          `棘轮失败：首屏 CSS ${totals.initialCssGzipBytes}B > 基线 ${baseTotals.initialCssGzipBytes}B (+${slack}B)`,
        );
      }
    }
  }

  return { ok: failures.length === 0, errors: failures, slackBytes: slack };
}

export function checkDist(projectRoot, options = {}) {
  const distDir = path.resolve(projectRoot, options.distDir ?? "dist");
  const policyPath = path.resolve(projectRoot, options.policyPath ?? "engineering/policy.json");
  const manifestOut = options.manifestOut
    ? path.resolve(projectRoot, options.manifestOut)
    : path.resolve(projectRoot, "release-manifest.json");
  const baselinePath = path.resolve(
    projectRoot,
    options.baselinePath ?? "engineering/bundle-baseline.json",
  );
  const rawSentinels = options.sentinels ?? process.env.SECRET_SENTINELS ?? "";
  const sentinels = (Array.isArray(rawSentinels) ? rawSentinels : rawSentinels.split(","))
    .map((s) => String(s).trim())
    .filter(Boolean);

  const policy = fs.existsSync(policyPath)
    ? JSON.parse(fs.readFileSync(policyPath, "utf8"))
    : {
        budgets: {
          initialJsGzipBytes: 256000,
          initialCssGzipBytes: 61440,
          maxChunkGzipBytes: 153600,
          ratchetSlackBytes: 1024,
          allowPublicSourceMaps: false,
        },
      };

  const errors = [];
  if (!fs.existsSync(distDir)) {
    return {
      ok: false,
      errors: [`构建产物目录不存在: ${distDir}`],
      initialJsGzipBytes: 0,
      initialCssGzipBytes: 0,
      artifactDigest: null,
    };
  }

  const allFiles = walkFiles(distDir);
  if (allFiles.length === 0) {
    return {
      ok: false,
      errors: ["构建产物目录为空"],
      initialJsGzipBytes: 0,
      initialCssGzipBytes: 0,
      artifactDigest: null,
    };
  }

  const ssrClient = Boolean(options.ssrClient);
  const explicitRouteManifest = options.routeManifest
    ? path.resolve(projectRoot, options.routeManifest)
    : null;
  const autoRouteManifest = path.resolve(projectRoot, "engineering", "route-manifest.json");
  const routeManifestPath =
    explicitRouteManifest ??
    (ssrClient && fs.existsSync(autoRouteManifest) ? autoRouteManifest : null);

  const indexHtmlPath = path.join(distDir, "index.html");
  if (!ssrClient && !routeManifestPath && !fs.existsSync(indexHtmlPath)) {
    errors.push("缺少 dist/index.html 入口文件（若为 SSR 客户端目录请传 --ssr-client）");
  }

  const fileRecords = [];
  for (const full of allFiles) {
    const rel = path.relative(distDir, full).replaceAll(path.sep, "/");
    const content = fs.readFileSync(full);
    if (!policy.budgets.allowPublicSourceMaps && rel.endsWith(".map")) {
      errors.push(`禁止公开调试映射文件: ${rel}`);
    }
    if (sentinels.length > 0 && /\.(js|mjs|css|html|json)$/.test(rel)) {
      const text = content.toString("utf8");
      for (const sentinel of sentinels) {
        if (text.includes(sentinel)) {
          errors.push(`客户端产物命中敏感哨兵值（已脱敏）: ${rel}`);
        }
      }
    }
    fileRecords.push({
      path: rel,
      bytes: content.byteLength,
      sha256: sha256Buffer(content),
    });
  }

  let initialJsGzipBytes = 0;
  let initialCssGzipBytes = 0;
  let routes = null;
  let mode = ssrClient ? "ssr-client" : "spa";

  if (routeManifestPath) {
    mode = "routes";
    try {
      routes = measureRoutesFromManifest(distDir, routeManifestPath);
      if (routes.length === 0) {
        errors.push("路由清单中未包含可统计的叶子页面路由");
      } else {
        for (const row of routes) {
          if (row.initialJsGzipBytes > initialJsGzipBytes) {
            initialJsGzipBytes = row.initialJsGzipBytes;
          }
          if (row.initialCssGzipBytes > initialCssGzipBytes) {
            initialCssGzipBytes = row.initialCssGzipBytes;
          }
          if (row.initialJsGzipBytes > policy.budgets.initialJsGzipBytes) {
            errors.push(
              `路由 ${row.id} 首屏 JS gzip 超预算: ${row.initialJsGzipBytes}B > ${policy.budgets.initialJsGzipBytes}B`,
            );
          }
          if (row.initialCssGzipBytes > policy.budgets.initialCssGzipBytes) {
            errors.push(
              `路由 ${row.id} 首屏 CSS gzip 超预算: ${row.initialCssGzipBytes}B > ${policy.budgets.initialCssGzipBytes}B`,
            );
          }
          if (
            typeof policy.budgets.maxChunkGzipBytes === "number" &&
            row.maxChunkGzipBytes > policy.budgets.maxChunkGzipBytes
          ) {
            errors.push(
              `路由 ${row.id} 最大单 chunk gzip 超预算: ${row.maxChunkGzipBytes}B > ${policy.budgets.maxChunkGzipBytes}B (${row.maxChunk})`,
            );
          }
        }
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  } else if (!ssrClient && fs.existsSync(indexHtmlPath)) {
    const counted = new Set();
    const html = fs.readFileSync(indexHtmlPath, "utf8");
    const refs = parseInitialAssetsFromHtml(html);
    for (const ref of refs) {
      if (/^https?:\/\//.test(ref)) continue;
      const cleanRef = ref.split(/[?#]/)[0] ?? ref;
      const normalizedRel = cleanRef.replace(/^\/+/, "");
      const target = path.resolve(distDir, normalizedRel);
      if (!fs.existsSync(target) || counted.has(target)) continue;
      counted.add(target);
      const gzipped = zlib.gzipSync(fs.readFileSync(target), { level: 9 }).byteLength;
      if (normalizedRel.endsWith(".js") || normalizedRel.endsWith(".mjs")) {
        initialJsGzipBytes += gzipped;
      } else if (normalizedRel.endsWith(".css")) {
        initialCssGzipBytes += gzipped;
      }
    }
    if (initialJsGzipBytes > policy.budgets.initialJsGzipBytes) {
      errors.push(
        `首屏 JS gzip 超预算: ${initialJsGzipBytes}B > ${policy.budgets.initialJsGzipBytes}B`,
      );
    }
    if (initialCssGzipBytes > policy.budgets.initialCssGzipBytes) {
      errors.push(
        `首屏 CSS gzip 超预算: ${initialCssGzipBytes}B > ${policy.budgets.initialCssGzipBytes}B`,
      );
    }
  } else if (ssrClient) {
    for (const full of allFiles) {
      const rel = path.relative(distDir, full).replaceAll(path.sep, "/");
      if (!/\.(js|mjs|css)$/.test(rel)) continue;
      const gzipped = zlib.gzipSync(fs.readFileSync(full), { level: 9 }).byteLength;
      if (rel.endsWith(".css")) {
        initialCssGzipBytes += gzipped;
      } else {
        initialJsGzipBytes += gzipped;
      }
    }
    if (initialJsGzipBytes > policy.budgets.initialJsGzipBytes) {
      errors.push(
        `首屏 JS gzip 超预算: ${initialJsGzipBytes}B > ${policy.budgets.initialJsGzipBytes}B`,
      );
    }
    if (initialCssGzipBytes > policy.budgets.initialCssGzipBytes) {
      errors.push(
        `首屏 CSS gzip 超预算: ${initialCssGzipBytes}B > ${policy.budgets.initialCssGzipBytes}B`,
      );
    }
  }

  const slackBytes =
    typeof options.slackBytes === "number"
      ? options.slackBytes
      : typeof policy.budgets.ratchetSlackBytes === "number"
        ? policy.budgets.ratchetSlackBytes
        : 1024;
  const totals = { initialJsGzipBytes, initialCssGzipBytes };

  let baselineWritten = false;
  if (options.writeBaseline && (!routeManifestPath || (routes && routes.length > 0))) {
    fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
    const payload = buildBaselinePayload(mode, slackBytes, routes ?? [], totals);
    fs.writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    baselineWritten = true;
  }

  let ratchetResult = null;
  if (options.ratchet) {
    ratchetResult = evaluateRatchet(baselinePath, mode, slackBytes, routes ?? [], totals);
    if (!ratchetResult.ok) {
      errors.push(...ratchetResult.errors);
    }
  }

  const digestInput = fileRecords.map((item) => `${item.path}:${item.sha256}`).join("\n");
  const artifactDigest = sha256Buffer(Buffer.from(digestInput, "utf8"));

  const manifest = {
    schemaVersion: "1.1.0",
    generatedAt: new Date().toISOString(),
    mode,
    artifactDigest,
    budgets: policy.budgets,
    measured: {
      initialJsGzipBytes,
      initialCssGzipBytes,
      totalFiles: fileRecords.length,
      ...(routes ? { routes } : {}),
    },
    files: fileRecords,
  };

  if (options.writeManifest !== false) {
    fs.writeFileSync(manifestOut, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  }

  return {
    ok: errors.length === 0,
    mode,
    errors,
    initialJsGzipBytes,
    initialCssGzipBytes,
    ...(routes ? { routes } : {}),
    baselineWritten,
    baselinePath: options.writeBaseline || options.ratchet ? baselinePath : null,
    ratchet: ratchetResult,
    artifactDigest,
    manifestPath: options.writeManifest !== false ? manifestOut : null,
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const rootArg = args.find((arg) => !arg.startsWith("--"));
  const sentinelFlag = args.find((arg) => arg.startsWith("--sentinels="));
  const distDirFlag = args.find((arg) => arg.startsWith("--dist-dir="));
  const routeManifestFlag = args.find((arg) => arg.startsWith("--route-manifest="));
  const baselineFlag = args.find((arg) => arg.startsWith("--baseline="));
  const result = checkDist(path.resolve(rootArg ?? process.cwd()), {
    distDir: distDirFlag ? distDirFlag.slice("--dist-dir=".length) : undefined,
    ssrClient: args.includes("--ssr-client"),
    routeManifest: routeManifestFlag
      ? routeManifestFlag.slice("--route-manifest=".length)
      : undefined,
    baselinePath: baselineFlag ? baselineFlag.slice("--baseline=".length) : undefined,
    writeBaseline: args.includes("--write-baseline"),
    ratchet: args.includes("--ratchet"),
    sentinels: sentinelFlag ? sentinelFlag.slice("--sentinels=".length).split(",") : undefined,
    writeManifest: !args.includes("--no-write-manifest"),
  });

  if (args.includes("--json")) {
    writeLine(process.stdout, JSON.stringify(result, null, 2));
  } else if (result.ok) {
    writeLine(
      process.stdout,
      `[G06 OK] mode=${result.mode}, JS=${result.initialJsGzipBytes}B gzip, CSS=${result.initialCssGzipBytes}B gzip, digest=${result.artifactDigest?.slice(0, 12)}`,
    );
  } else {
    writeLine(process.stderr, `[G06 FAIL] 检测到 ${result.errors.length} 项产物违规：`);
    for (const err of result.errors) {
      writeLine(process.stderr, `  - ${err}`);
    }
  }
  process.exitCode = result.ok ? 0 : 1;
}
