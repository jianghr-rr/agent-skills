import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOGGING_SKILL_DIR = path.join(REPO_ROOT, "skills", "logging");
const SCRIPTS_DIR = path.join(LOGGING_SKILL_DIR, "scripts");
const GLA_STACK_DIR = path.join(LOGGING_SKILL_DIR, "assets", "gla-stack");

interface AuditFinding {
  gateId: string;
  severity: "error" | "warning" | "info";
  rule: string;
  file: string;
  line: number;
  summary: string;
}

interface ProjectAuditReport {
  script: string;
  readOnly: boolean;
  detectedStacks: string[];
  loggingLibraries: string[];
  summary: {
    scannedFiles: number;
    rawConsoleCalls: number;
    sensitiveLogRiskCount: number;
    missingRotationCount: number;
  };
  findings: AuditFinding[];
}

interface LogSampleReport {
  script: string;
  summary: {
    totalLines: number;
    validJsonLines: number;
    invalidJsonLines: number;
    schemaIssueCount: number;
    redactionViolationCount: number;
    sizeViolationCount: number;
  };
  schemaIssues: Array<{ line: number; gateId: string; rule: string; field: string }>;
  redactionViolations: Array<{ line: number; gateId: string; rule: string; field: string }>;
  sizeViolations: Array<{ line: number; gateId: string; rule: string; bytes: number }>;
  ok: boolean;
}

interface StackConfigReport {
  script: string;
  checks: Array<{ id: string; gateId: string; status: "pass" | "fail"; file: string }>;
  summary: { total: number; passed: number; failed: number };
  ok: boolean;
}

function runNodeScript(scriptPath: string, args: string[], input?: string) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: "utf8",
    input,
  });
}

describe("logging deterministic read-only scripts (v0.2.0)", () => {
  let tmpRoot = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "logging-scripts-"));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("audit-project.mjs detects stacks, logging libs, console hotspots, sensitive log args, and missing rotation without modifying files", () => {
    const projectDir = path.join(tmpRoot, "sample-app");
    fs.mkdirSync(path.join(projectDir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, "package.json"),
      JSON.stringify({ name: "sample-app", dependencies: { pino: "^9.0.0" } }),
    );
    fs.writeFileSync(
      path.join(projectDir, "src", "server.ts"),
      [
        'import pino from "pino";',
        "const logger = pino();",
        'console.log("startup");',
        "logger.info(req.headers);",
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(projectDir, "docker-compose.yml"),
      [
        "services:",
        "  web:",
        "    image: node:22-alpine",
        "    logging:",
        "      driver: json-file",
      ].join("\n"),
    );

    const beforeStat = fs.statSync(path.join(projectDir, "src", "server.ts")).mtimeMs;
    const res = runNodeScript(path.join(SCRIPTS_DIR, "audit-project.mjs"), [projectDir]);
    const afterStat = fs.statSync(path.join(projectDir, "src", "server.ts")).mtimeMs;

    expect(res.status).toBe(0);
    expect(afterStat).toBe(beforeStat);

    const report = JSON.parse(res.stdout) as ProjectAuditReport;
    expect(report.readOnly).toBe(true);
    expect(report.detectedStacks).toEqual(["nodejs-typescript"]);
    expect(report.loggingLibraries).toEqual(["pino"]);
    expect(report.summary.rawConsoleCalls).toBe(1);
    expect(report.summary.sensitiveLogRiskCount).toBe(1);
    expect(report.summary.missingRotationCount).toBe(1);
    expect(report.findings.map((f) => f.rule).sort()).toEqual([
      "docker-missing-rotation",
      "raw-console-usage",
      "sensitive-log-argument",
    ]);

    const strictRes = runNodeScript(path.join(SCRIPTS_DIR, "audit-project.mjs"), [
      projectDir,
      "--fail-on-error",
    ]);
    expect(strictRes.status).toBe(1);
  });

  it("validate-log-sample.mjs accepts clean NDJSON + numeric token counters and flags leaks without echoing secret values", () => {
    const cleanSample = `${[
      JSON.stringify({
        timestamp: "2026-12-21T08:00:00.123Z",
        level: "info",
        module: "http",
        event: "http_request",
        traceId: "demo-001",
        status: 200,
        durationMs: 18.42,
        totalTokens: 320,
        inputTokens: 120,
        outputTokens: 200,
        authorization: "[REDACTED]",
      }),
      JSON.stringify({
        timestamp: "2026-12-21T08:00:01.000Z",
        level: "warn",
        module: "http",
        event: "http_request",
        traceId: "demo-002",
        status: 401,
        durationMs: 4.5,
      }),
    ].join("\n")}\n`;

    const cleanRes = runNodeScript(
      path.join(SCRIPTS_DIR, "validate-log-sample.mjs"),
      ["--stdin"],
      cleanSample,
    );
    expect(cleanRes.status).toBe(0);
    const cleanReport = JSON.parse(cleanRes.stdout) as LogSampleReport;
    expect(cleanReport.ok).toBe(true);
    expect(cleanReport.summary.validJsonLines).toBe(2);
    expect(cleanReport.redactionViolations).toEqual([]);
    expect(cleanReport.schemaIssues).toEqual([]);

    // Dynamically assemble synthetic secrets at runtime so source never contains literal secret shapes
    const syntheticApiKey = ["sk", "synthetic", "unit", "test", "9988776655443322"].join("-");
    const syntheticBearer = `Bearer ${["tok", "live", "secret", "value", "123456"].join("_")}`;
    const syntheticDbUrl = `postgresql://${["dbuser", "supersecretpass"].join(":")}@db.internal:5432/app`;

    const badSamplePath = path.join(tmpRoot, "bad.ndjson");
    fs.writeFileSync(
      badSamplePath,
      `${[
        JSON.stringify({
          timestamp: "2026-12-21T08:00:00.000Z",
          level: "info",
          durationMs: 12,
          headers: { Authorization: syntheticBearer },
          msg: `failed calling ${syntheticDbUrl} with ${syntheticApiKey}`,
        }),
        JSON.stringify({
          timestamp: "2026-12-21T08:00:01.000Z",
          level: "info",
          durationMs: "12ms",
        }),
        "not-json-at-all",
      ].join("\n")}\n`,
    );

    const badRes = runNodeScript(path.join(SCRIPTS_DIR, "validate-log-sample.mjs"), [
      badSamplePath,
      "--max-line-bytes=512",
    ]);
    expect(badRes.status).toBe(1);
    const badReport = JSON.parse(badRes.stdout) as LogSampleReport;
    expect(badReport.ok).toBe(false);
    expect(badReport.summary.invalidJsonLines).toBe(1);
    expect(badReport.schemaIssues.some((i) => i.rule === "field-type-drift")).toBe(true);
    expect(badReport.redactionViolations.length).toBeGreaterThanOrEqual(3);

    expect(badRes.stdout).not.toContain(syntheticApiKey);
    expect(badRes.stdout).not.toContain(syntheticBearer);
    expect(badRes.stdout).not.toContain("supersecretpass");
  });

  it("validate-stack-config.mjs passes bundled assets/gla-stack and rejects security/retention violations", () => {
    const passRes = runNodeScript(path.join(SCRIPTS_DIR, "validate-stack-config.mjs"), [
      GLA_STACK_DIR,
    ]);
    expect(passRes.status).toBe(0);
    const passReport = JSON.parse(passRes.stdout) as StackConfigReport;
    expect(passReport.ok).toBe(true);
    expect(passReport.summary.total).toBe(14);
    expect(passReport.summary.failed).toBe(0);

    const brokenDir = path.join(tmpRoot, "broken-stack");
    fs.cpSync(GLA_STACK_DIR, brokenDir, { recursive: true });

    const brokenCompose = fs
      .readFileSync(path.join(brokenDir, "compose.yaml"), "utf8")
      .replace(/127\.0\.0\.1:[^"]+:3000/, "0.0.0.0:3030:3000")
      .replace("NETWORKS=1", "NETWORKS=0")
      .replace("volumes:\n  alloy_data:", "volumes:\n  alloy_data:\n    name: shared_global_vol");
    fs.writeFileSync(path.join(brokenDir, "compose.yaml"), brokenCompose);

    const brokenLoki = fs
      .readFileSync(path.join(brokenDir, "loki.yaml"), "utf8")
      .replace("retention_enabled: true", "retention_enabled: false");
    fs.writeFileSync(path.join(brokenDir, "loki.yaml"), brokenLoki);

    const brokenAlloy = fs
      .readFileSync(path.join(brokenDir, "config.alloy"), "utf8")
      .replace('values = ["service_name", "environment"]', 'values = ["service_name", "traceId"]');
    fs.writeFileSync(path.join(brokenDir, "config.alloy"), brokenAlloy);

    const failRes = runNodeScript(path.join(SCRIPTS_DIR, "validate-stack-config.mjs"), [brokenDir]);
    expect(failRes.status).toBe(1);
    const failReport = JSON.parse(failRes.stdout) as StackConfigReport;
    expect(failReport.ok).toBe(false);
    const failedIds = failReport.checks.filter((c) => c.status === "fail").map((c) => c.id);
    expect(failedIds).toContain("compose-grafana-loopback-only");
    expect(failedIds).toContain("compose-socket-proxy-least-privilege");
    expect(failedIds).toContain("compose-volume-isolation");
    expect(failedIds).toContain("loki-compactor-retention");
    expect(failedIds).toContain("alloy-low-cardinality-labels");
  });

  it("runs all 3 scripts standalone when copied outside repo without node_modules", () => {
    const detachedDir = path.join(tmpRoot, "detached");
    fs.cpSync(SCRIPTS_DIR, path.join(detachedDir, "scripts"), { recursive: true });
    fs.cpSync(GLA_STACK_DIR, path.join(detachedDir, "gla-stack"), { recursive: true });

    const stackOut = execFileSync(
      process.execPath,
      [
        path.join(detachedDir, "scripts", "validate-stack-config.mjs"),
        path.join(detachedDir, "gla-stack"),
      ],
      { cwd: detachedDir, encoding: "utf8" },
    );
    expect((JSON.parse(stackOut) as StackConfigReport).ok).toBe(true);

    const sampleRes = spawnSync(
      process.execPath,
      [path.join(detachedDir, "scripts", "validate-log-sample.mjs"), "--stdin"],
      {
        cwd: detachedDir,
        input: `${JSON.stringify({
          timestamp: "2026-12-21T08:00:00.000Z",
          level: "info",
          event: "http_request",
          status: 200,
          durationMs: 10.5,
        })}\n`,
        encoding: "utf8",
      },
    );
    expect(sampleRes.status).toBe(0);
    expect((JSON.parse(sampleRes.stdout) as LogSampleReport).ok).toBe(true);

    const auditOut = execFileSync(
      process.execPath,
      [path.join(detachedDir, "scripts", "audit-project.mjs"), path.join(detachedDir, "gla-stack")],
      { cwd: detachedDir, encoding: "utf8" },
    );
    expect((JSON.parse(auditOut) as ProjectAuditReport).readOnly).toBe(true);
  });
});
