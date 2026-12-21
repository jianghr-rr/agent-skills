import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function walkFiles(dir) {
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

export function computeArtifactDigest(dir) {
  const files = walkFiles(dir);
  const digestLines = files.map((full) => {
    const rel = path.relative(dir, full).replaceAll(path.sep, "/");
    return `${rel}:${sha256Buffer(fs.readFileSync(full))}`;
  });
  return sha256Buffer(Buffer.from(digestLines.join("\n"), "utf8"));
}

function switchActiveLink(activeLink, targetDir) {
  const tmpLink = `${activeLink}.tmp-${process.pid}-${Date.now()}`;
  fs.symlinkSync(targetDir, tmpLink, "dir");
  fs.renameSync(tmpLink, activeLink);
}

/**
 * Local A -> B -> A release & rollback rehearsal without rebuilding artifacts.
 */
export function rehearseRelease(options) {
  const startedAt = Date.now();
  const artifactA = path.resolve(options.artifactA);
  const artifactB = path.resolve(options.artifactB);
  const activeLink = path.resolve(options.activeLink);
  const expectedDigestA = options.expectedDigestA ?? computeArtifactDigest(artifactA);
  const expectedDigestB = options.expectedDigestB ?? computeArtifactDigest(artifactB);

  const steps = [];

  const actualA = computeArtifactDigest(artifactA);
  if (actualA !== expectedDigestA) {
    return {
      ok: false,
      failedStage: "G08-verify-A",
      reason: "稳定版本 A 摘要与清单不一致，拒绝切换",
      steps,
    };
  }
  switchActiveLink(activeLink, artifactA);
  steps.push({ stage: "activate-A", digest: actualA });

  const actualB = computeArtifactDigest(artifactB);
  if (actualB !== expectedDigestB) {
    return {
      ok: false,
      failedStage: "G08-verify-B",
      reason: "候选版本 B 摘要与清单不一致，已在切换前拒绝（防篡改）",
      steps,
    };
  }
  switchActiveLink(activeLink, artifactB);
  steps.push({ stage: "activate-B", digest: actualB });

  // Simulate G09 detection: candidate B fails page asset probe while /health may stay 200
  const rollbackStart = Date.now();
  if (options.simulateBFailure !== false) {
    steps.push({
      stage: "G09-pause-on-probe-failure",
      digest: actualB,
      note: "模拟候选版本 B 页面资源加载失败（/health 正常），暂停推广并触发回滚",
    });

    const recheckA = computeArtifactDigest(artifactA);
    if (recheckA !== expectedDigestA) {
      return {
        ok: false,
        failedStage: "G10-rollback-verify-A",
        reason: "旧版本 A 产物不可用或摘要已变更，无法自动回滚",
        steps,
      };
    }
    switchActiveLink(activeLink, artifactA);
    const recoveryMs = Date.now() - rollbackStart;
    steps.push({ stage: "G10-rollback-to-A", digest: recheckA, recoveryMs });

    return {
      ok: true,
      mode: "local-rehearsal",
      finalTarget: fs.realpathSync(activeLink),
      finalDigest: recheckA,
      totalMs: Date.now() - startedAt,
      recoveryMs,
      steps,
    };
  }

  return {
    ok: true,
    mode: "local-rehearsal",
    finalTarget: fs.realpathSync(activeLink),
    finalDigest: actualB,
    totalMs: Date.now() - startedAt,
    recoveryMs: 0,
    steps,
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const getFlag = (name) => {
    const found = args.find((arg) => arg.startsWith(`--${name}=`));
    return found ? found.slice(name.length + 3) : undefined;
  };
  const artifactA = getFlag("artifact-a");
  const artifactB = getFlag("artifact-b");
  const activeLink = getFlag("active");

  if (!artifactA || !artifactB || !activeLink) {
    writeLine(
      process.stderr,
      "用法: node release-rehearse.mjs --artifact-a=<dir> --artifact-b=<dir> --active=<symlink>",
    );
    process.exitCode = 1;
  } else {
    const result = rehearseRelease({
      artifactA,
      artifactB,
      activeLink,
      expectedDigestA: getFlag("digest-a"),
      expectedDigestB: getFlag("digest-b"),
    });
    writeLine(process.stdout, JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  }
}
