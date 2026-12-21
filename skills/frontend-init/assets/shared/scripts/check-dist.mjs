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

export function checkDist(projectRoot, options = {}) {
  const distDir = path.resolve(projectRoot, options.distDir ?? "dist");
  const policyPath = path.resolve(projectRoot, options.policyPath ?? "engineering/policy.json");
  const manifestOut = options.manifestOut
    ? path.resolve(projectRoot, options.manifestOut)
    : path.resolve(projectRoot, "release-manifest.json");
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
  const indexHtmlPath = path.join(distDir, "index.html");
  if (!ssrClient && !fs.existsSync(indexHtmlPath)) {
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
  const counted = new Set();

  if (!ssrClient && fs.existsSync(indexHtmlPath)) {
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

  const digestInput = fileRecords.map((item) => `${item.path}:${item.sha256}`).join("\n");
  const artifactDigest = sha256Buffer(Buffer.from(digestInput, "utf8"));

  const manifest = {
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    artifactDigest,
    budgets: policy.budgets,
    measured: {
      initialJsGzipBytes,
      initialCssGzipBytes,
      totalFiles: fileRecords.length,
    },
    files: fileRecords,
  };

  if (options.writeManifest !== false) {
    fs.writeFileSync(manifestOut, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  }

  return {
    ok: errors.length === 0,
    errors,
    initialJsGzipBytes,
    initialCssGzipBytes,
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
  const result = checkDist(path.resolve(rootArg ?? process.cwd()), {
    distDir: distDirFlag ? distDirFlag.slice("--dist-dir=".length) : undefined,
    ssrClient: args.includes("--ssr-client"),
    sentinels: sentinelFlag ? sentinelFlag.slice("--sentinels=".length).split(",") : undefined,
    writeManifest: !args.includes("--no-write-manifest"),
  });

  if (args.includes("--json")) {
    writeLine(process.stdout, JSON.stringify(result, null, 2));
  } else if (result.ok) {
    writeLine(
      process.stdout,
      `[G06 OK] JS=${result.initialJsGzipBytes}B gzip, CSS=${result.initialCssGzipBytes}B gzip, digest=${result.artifactDigest?.slice(0, 12)}`,
    );
  } else {
    writeLine(process.stderr, `[G06 FAIL] 检测到 ${result.errors.length} 项产物违规：`);
    for (const err of result.errors) {
      writeLine(process.stderr, `  - ${err}`);
    }
  }
  process.exitCode = result.ok ? 0 : 1;
}
