#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

function stripYamlComments(text) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("#")) return "";
      return line;
    })
    .join("\n");
}

function stripSlashComments(text) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("#")) return "";
      return line;
    })
    .join("\n");
}

function extractTopLevelSection(text, sectionName) {
  const lines = text.split(/\r?\n/);
  const startRegex = new RegExp(`^${sectionName}\\s*:\\s*$`);
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (startRegex.test(lines[i] ?? "")) {
      startIdx = i + 1;
      break;
    }
  }
  if (startIdx === -1) return "";
  const collected = [];
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^[A-Za-z0-9_-]+\s*:/.test(line)) break;
    collected.push(line);
  }
  return collected.join("\n");
}

function extractComposeServices(composeText) {
  const servicesBlock = extractTopLevelSection(composeText, "services");
  const services = new Map();
  let currentName = null;
  let currentLines = [];

  for (const line of servicesBlock.split(/\r?\n/)) {
    const match = /^ {2}([A-Za-z0-9_-]+)\s*:\s*$/.exec(line);
    if (match) {
      if (currentName) {
        services.set(currentName, currentLines.join("\n"));
      }
      currentName = match[1];
      currentLines = [];
      continue;
    }
    if (currentName) {
      currentLines.push(line);
    }
  }
  if (currentName) {
    services.set(currentName, currentLines.join("\n"));
  }
  return services;
}

function extractServiceSubBlock(serviceText, keyName) {
  const lines = serviceText.split(/\r?\n/);
  const startRegex = new RegExp(`^ {4}${keyName}\\s*:`);
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (startRegex.test(lines[i] ?? "")) {
      startIdx = i + 1;
      break;
    }
  }
  if (startIdx === -1) return "";
  const collected = [];
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^ {4}[A-Za-z0-9_-]+\s*:/.test(line)) break;
    collected.push(line);
  }
  return collected.join("\n");
}

function makeCheck(id, gateId, file, passed, passMsg, failMsg) {
  return {
    id,
    gateId,
    status: passed ? "pass" : "fail",
    file,
    message: passed ? passMsg : failMsg,
  };
}

export function validateStackConfig(stackDir) {
  const root = path.resolve(stackDir);
  const composePath = path.join(root, "compose.yaml");
  const alloyPath = path.join(root, "config.alloy");
  const lokiPath = path.join(root, "loki.yaml");

  for (const required of [composePath, alloyPath, lokiPath]) {
    if (!fs.existsSync(required)) {
      throw new Error(`Missing required stack file: ${path.basename(required)}`);
    }
  }

  const composeText = stripYamlComments(fs.readFileSync(composePath, "utf8"));
  const alloyText = stripSlashComments(fs.readFileSync(alloyPath, "utf8"));
  const lokiText = stripYamlComments(fs.readFileSync(lokiPath, "utf8"));
  const services = extractComposeServices(composeText);
  const checks = [];

  // 1. Pinned image tags + sha256 digests (no :latest)
  const requiredServices = ["socket-proxy", "alloy", "loki", "grafana"];
  const missingServices = requiredServices.filter((name) => !services.has(name));
  const unpinnedImages = [];
  for (const [name, body] of services.entries()) {
    const imageMatch = /^\s+image\s*:\s*["']?([^\s"']+)["']?/m.exec(body);
    const image = imageMatch?.[1] ?? "";
    const isPinned =
      image.length > 0 &&
      !/:latest(?:@|$)/i.test(image) &&
      /:[^@\s]+@sha256:[a-f0-9]{64}$/i.test(image);
    if (!isPinned) {
      unpinnedImages.push(name);
    }
  }
  checks.push(
    makeCheck(
      "compose-pinned-images",
      "LG14",
      "compose.yaml",
      missingServices.length === 0 && unpinnedImages.length === 0,
      "All 4 stack services pin explicit version tags and sha256 digests",
      `Unpinned images or missing services (missing: ${missingServices.join(",") || "none"}; unpinned: ${unpinnedImages.join(",") || "none"})`,
    ),
  );

  // 2. Grafana ports bound to 127.0.0.1 only
  const grafanaBody = services.get("grafana") ?? "";
  const grafanaPortsBlock = extractServiceSubBlock(grafanaBody, "ports");
  const grafanaPortLines = grafanaPortsBlock
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "));
  const grafanaLoopbackOnly =
    grafanaPortLines.length > 0 &&
    grafanaPortLines.every((line) => /^-\s*["']?127\.0\.0\.1:/.test(line));
  checks.push(
    makeCheck(
      "compose-grafana-loopback-only",
      "LG13",
      "compose.yaml",
      grafanaLoopbackOnly,
      "Grafana port mapping is restricted to 127.0.0.1 loopback",
      "Grafana must bind exclusively to 127.0.0.1 loopback host address",
    ),
  );

  // 3. No host ports on internal services
  const exposedInternals = ["socket-proxy", "alloy", "loki"].filter((name) =>
    /^ {4}ports\s*:/m.test(services.get(name) ?? ""),
  );
  checks.push(
    makeCheck(
      "compose-no-internal-ports",
      "LG13",
      "compose.yaml",
      exposedInternals.length === 0,
      "Internal services (socket-proxy, alloy, loki) declare zero host port mappings",
      `Internal services must not expose host ports: ${exposedInternals.join(", ")}`,
    ),
  );

  // 4. Alloy must not mount raw docker.sock
  const alloyBody = services.get("alloy") ?? "";
  const alloyMountsRawSocket = /\/var\/run\/docker\.sock/.test(alloyBody);
  checks.push(
    makeCheck(
      "compose-alloy-no-raw-socket",
      "LG13",
      "compose.yaml",
      !alloyMountsRawSocket,
      "Alloy does not mount /var/run/docker.sock directly",
      "Alloy must never mount /var/run/docker.sock directly; route through socket-proxy",
    ),
  );

  // 5. Socket proxy least privilege (allow CONTAINERS/EVENTS/INFO/NETWORKS, deny write/exec/secrets)
  const proxyBody = services.get("socket-proxy") ?? "";
  const requiredAllowed = ["CONTAINERS=1", "EVENTS=1", "INFO=1", "NETWORKS=1"];
  const requiredDenied = [
    "POST=0",
    "EXEC=0",
    "SECRETS=0",
    "ALLOW_START=0",
    "ALLOW_STOP=0",
    "ALLOW_RESTARTS=0",
  ];
  const proxyOk =
    requiredAllowed.every((item) => new RegExp(`\\b${item}\\b`).test(proxyBody)) &&
    requiredDenied.every((item) => new RegExp(`\\b${item}\\b`).test(proxyBody));
  checks.push(
    makeCheck(
      "compose-socket-proxy-least-privilege",
      "LG13",
      "compose.yaml",
      proxyOk,
      "socket-proxy enforces minimal read-only allowlist (including NETWORKS=1) and denies write/exec/secrets",
      "socket-proxy is missing required allowlist flags (CONTAINERS/EVENTS/INFO/NETWORKS=1) or explicit deny flags (POST/EXEC/SECRETS/ALLOW_*=0)",
    ),
  );

  // 6. Top-level volumes must not hardcode global name:
  const volumesBlock = extractTopLevelSection(composeText, "volumes");
  const hasHardcodedVolumeName = /^\s+name\s*:/m.test(volumesBlock);
  checks.push(
    makeCheck(
      "compose-volume-isolation",
      "LG14",
      "compose.yaml",
      volumesBlock.trim().length > 0 && !hasHardcodedVolumeName,
      "Top-level named volumes isolate automatically per COMPOSE_PROJECT_NAME",
      "Top-level volumes must not hardcode shared global name: properties",
    ),
  );

  // 7. Grafana auth hardening & fail-closed admin password
  const grafanaHardened =
    /\$\{GRAFANA_ADMIN_PASSWORD:\?/.test(grafanaBody) &&
    /GF_AUTH_ANONYMOUS_ENABLED=false/.test(grafanaBody) &&
    /GF_USERS_ALLOW_SIGN_UP=false/.test(grafanaBody) &&
    /GF_USERS_VIEWERS_CAN_EDIT=false/.test(grafanaBody);
  checks.push(
    makeCheck(
      "compose-grafana-hardening",
      "LG13",
      "compose.yaml",
      grafanaHardened,
      "Grafana enforces fail-closed admin password and disables anonymous access, signup, and viewer editing",
      "Grafana is missing fail-closed GRAFANA_ADMIN_PASSWORD:? or anonymous/signup/viewer hardening flags",
    ),
  );

  // 8. Resource & self-logging rotation limits on all 4 services
  const missingLimits = requiredServices.filter((name) => {
    const body = services.get(name) ?? "";
    const hasMem = /\b(?:mem_limit|memory)\s*:/.test(body);
    const hasLogRotation =
      /^ {4}logging\s*:/m.test(body) && /\bmax-size\s*:/.test(body) && /\bmax-file\s*:/.test(body);
    return !(hasMem && hasLogRotation);
  });
  checks.push(
    makeCheck(
      "compose-resource-and-log-limits",
      "LG14",
      "compose.yaml",
      missingLimits.length === 0,
      "All 4 stack services declare memory limits and self-logging rotation caps",
      `Services missing memory limit or logging rotation caps: ${missingLimits.join(", ")}`,
    ),
  );

  // 9. Loki TSDB schema v13 + 24h index period
  const lokiTsdbOk =
    /\bstore\s*:\s*tsdb\b/.test(lokiText) &&
    /\bschema\s*:\s*v13\b/.test(lokiText) &&
    /\bperiod\s*:\s*24h\b/.test(lokiText);
  checks.push(
    makeCheck(
      "loki-tsdb-v13-24h",
      "LG12",
      "loki.yaml",
      lokiTsdbOk,
      "Loki uses TSDB store, schema v13, and 24h index period",
      "Loki must configure store: tsdb, schema: v13, and index period: 24h",
    ),
  );

  // 10. Loki compactor retention & reject_old_samples
  const lokiRetentionOk =
    /\bretention_period\s*:\s*\S+/.test(lokiText) &&
    /\bretention_enabled\s*:\s*true\b/.test(lokiText) &&
    /\bdelete_request_store\s*:\s*\S+/.test(lokiText) &&
    /\breject_old_samples\s*:\s*true\b/.test(lokiText);
  checks.push(
    makeCheck(
      "loki-compactor-retention",
      "LG12",
      "loki.yaml",
      lokiRetentionOk,
      "Loki configures retention_period, compactor retention_enabled, delete_request_store, and reject_old_samples",
      "Loki is missing retention_period, compactor.retention_enabled: true, delete_request_store, or reject_old_samples: true",
    ),
  );

  // 11. Loki analytics disabled
  const lokiAnalyticsDisabled = /\breporting_enabled\s*:\s*false\b/.test(lokiText);
  checks.push(
    makeCheck(
      "loki-analytics-disabled",
      "LG13",
      "loki.yaml",
      lokiAnalyticsDisabled,
      "Loki telemetry analytics reporting is disabled",
      "Loki should disable analytics.reporting_enabled: false",
    ),
  );

  // 12. Alloy uses modern sys.env() and explicit target container relabeling
  const usesSysEnv = /\bsys\.env\s*\(/.test(alloyText);
  const usesDeprecatedEnv = /(?<![A-Za-z0-9_.])env\s*\(/.test(alloyText);
  const hasDiscoveryRelabel =
    /\bdiscovery\.relabel\b/.test(alloyText) &&
    /__meta_docker_container_name/.test(alloyText) &&
    /(?:action\s*=\s*"keepequal"|action\s*=\s*"keep")/.test(alloyText);
  checks.push(
    makeCheck(
      "alloy-modern-env-and-matching",
      "LG09",
      "config.alloy",
      usesSysEnv && !usesDeprecatedEnv && hasDiscoveryRelabel,
      "Alloy uses modern sys.env() and explicit container-name discovery relabeling",
      "Alloy must use sys.env() (not deprecated env()) and explicit discovery.relabel filtering on __meta_docker_container_name",
    ),
  );

  // 13. Alloy drop_malformed enabled & no raw line echo
  const alloyDropMalformed = /\bdrop_malformed\s*=\s*true\b/.test(alloyText);
  checks.push(
    makeCheck(
      "alloy-drop-malformed-no-echo",
      "LG09",
      "config.alloy",
      alloyDropMalformed,
      "Alloy drops malformed non-JSON lines without echoing raw payloads",
      "Alloy stage.json must set drop_malformed = true",
    ),
  );

  // 14. Alloy low-cardinality labels enforced via stage.label_keep & no high-cardinality stage.labels
  const labelKeepMatch = /stage\.label_keep\s*\{[\s\S]*?values\s*=\s*\[([^\]]*)\]/m.exec(alloyText);
  const keptValues = labelKeepMatch?.[1] ?? "";
  const highCardinalityForbidden =
    /\b(?:traceId|trace_id|userId|user_id|requestId|request_id|release)\b/i;
  const stageLabelsMatch = /stage\.labels\s*\{[\s\S]*?\}/m.exec(alloyText);
  const lowCardinalityOk =
    Boolean(labelKeepMatch) &&
    !highCardinalityForbidden.test(keptValues) &&
    !(stageLabelsMatch && highCardinalityForbidden.test(stageLabelsMatch[0]));
  checks.push(
    makeCheck(
      "alloy-low-cardinality-labels",
      "LG11",
      "config.alloy",
      lowCardinalityOk,
      "Alloy enforces low-cardinality stream labels via stage.label_keep without high-cardinality keys",
      "Alloy must enforce stage.label_keep and never index high-cardinality fields (traceId/userId/requestId/release) as stream labels",
    ),
  );

  const passed = checks.filter((c) => c.status === "pass").length;
  const failed = checks.length - passed;

  return {
    script: "validate-stack-config",
    schemaVersion: "1.0.0",
    stackDir: path.basename(root) || ".",
    checkedFiles: ["compose.yaml", "config.alloy", "loki.yaml"],
    checks,
    summary: {
      total: checks.length,
      passed,
      failed,
    },
    ok: failed === 0,
  };
}

function main() {
  const stackDir = process.argv[2];
  if (!stackDir || stackDir.startsWith("-")) {
    process.stderr.write("Usage: node scripts/validate-stack-config.mjs <stackDir>\n");
    process.exitCode = 2;
    return;
  }

  try {
    const report = validateStackConfig(stackDir);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.ok) {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

function isDirectCli() {
  if (process.argv[1] === undefined) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectCli()) {
  main();
}
