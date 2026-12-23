#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const DEFAULT_MAX_LINE_BYTES = 16384;

const SENSITIVE_NORMALIZED_SUBSTRINGS = [
  "password",
  "passwd",
  "apikey",
  "secret",
  "authorization",
  "cookie",
  "setcookie",
  "webhook",
  "connectionstring",
  "databaseurl",
  "directurl",
  "privatekey",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "bearertoken",
  "sessiontoken",
  "csrftoken",
  "bottoken",
  "webtoken",
  "xapikey",
  "token",
];

const SAFE_NUMERIC_TOKEN_KEYS = new Set([
  "totaltokens",
  "inputtokens",
  "outputtokens",
  "prompttokens",
  "completiontokens",
  "cachedtokens",
  "tokencount",
  "maxtokens",
]);

const REDACTED_MARKER_RE =
  /^\[(?:REDACTED|TRUNCATED|CIRCULAR|MAX_DEPTH|UNSERIALIZABLE|REDACTION_FAILED)\]$/;
const URL_CREDENTIALS_RE =
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp|https?):\/\/[^\s/@]+@[^\s]+/i;
const BEARER_OR_BASIC_RE = /\b(?:Bearer|Basic)\s+(?!\[REDACTED\])[^\s,"';]{6,}/i;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/;
const QUERY_SECRET_RE =
  /[?&](?:api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|token|password|secret)=(?!\[REDACTED\])[^&#\s"']+/i;
const SECRET_PREFIX_RULES = [
  new RegExp(`\\b${"sk"}-[A-Za-z0-9_-]{16,}\\b`),
  new RegExp(`\\b${"gh"}[pousr]_[A-Za-z0-9_]{20,}\\b`),
  new RegExp(`\\b${"AKIA"}[0-9A-Z]{16}\\b`),
];

function normalizeKey(key) {
  return key.toLowerCase().replace(/[-_\s]+/g, "");
}

function isSensitiveKey(key, value) {
  const normalized = normalizeKey(key);
  if (
    SAFE_NUMERIC_TOKEN_KEYS.has(normalized) &&
    (value === null || (typeof value === "number" && Number.isFinite(value)))
  ) {
    return false;
  }
  return SENSITIVE_NORMALIZED_SUBSTRINGS.some((needle) => normalized.includes(needle));
}

function hasAnsiEscape(text) {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 27 && text.charCodeAt(i + 1) === 91) {
      return true;
    }
  }
  return false;
}

function hasDisallowedControlChar(text) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if ((code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31)) {
      return true;
    }
  }
  return false;
}

function hasPemPrivateKeyMarker(text) {
  return text.includes("-----BEGIN ") && text.includes("PRIVATE KEY-----");
}

function classifyJsonType(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function inspectStringValue(str, lineNumber, fieldPath, redactionViolations) {
  if (REDACTED_MARKER_RE.test(str.trim())) {
    return;
  }
  if (hasDisallowedControlChar(str)) {
    redactionViolations.push({
      line: lineNumber,
      gateId: "LG07",
      rule: "raw-control-char",
      field: fieldPath,
      message: "Field contains raw control characters (raw value omitted)",
    });
  }
  if (URL_CREDENTIALS_RE.test(str)) {
    redactionViolations.push({
      line: lineNumber,
      gateId: "LG07",
      rule: "url-credentials",
      field: fieldPath,
      message: "Field appears to contain embedded URL credentials (raw value omitted)",
    });
  }
  if (BEARER_OR_BASIC_RE.test(str)) {
    redactionViolations.push({
      line: lineNumber,
      gateId: "LG07",
      rule: "bearer-token",
      field: fieldPath,
      message:
        "Field appears to contain an unredacted Authorization credential (raw value omitted)",
    });
  }
  if (
    JWT_RE.test(str) ||
    hasPemPrivateKeyMarker(str) ||
    SECRET_PREFIX_RULES.some((regex) => regex.test(str))
  ) {
    redactionViolations.push({
      line: lineNumber,
      gateId: "LG07",
      rule: "secret-prefix",
      field: fieldPath,
      message: "Field matches a credential/token/private-key pattern (raw value omitted)",
    });
  }
  if (QUERY_SECRET_RE.test(str)) {
    redactionViolations.push({
      line: lineNumber,
      gateId: "LG07",
      rule: "query-secret",
      field: fieldPath,
      message: "Field contains a sensitive query parameter value (raw value omitted)",
    });
  }
}

function inspectObjectRecursive(value, lineNumber, fieldPath, redactionViolations) {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    inspectStringValue(value, lineNumber, fieldPath, redactionViolations);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      inspectObjectRecursive(value[i], lineNumber, `${fieldPath}[${i}]`, redactionViolations);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [key, entryValue] of Object.entries(value)) {
      const nextPath = fieldPath ? `${fieldPath}.${key}` : key;
      if (isSensitiveKey(key, entryValue)) {
        const isRedacted =
          typeof entryValue === "string" && REDACTED_MARKER_RE.test(entryValue.trim());
        if (!isRedacted && entryValue !== null && entryValue !== undefined) {
          redactionViolations.push({
            line: lineNumber,
            gateId: "LG07",
            rule: "sensitive-key",
            field: nextPath,
            message: "Sensitive field must be redacted (raw value omitted)",
          });
        }
        continue;
      }
      inspectObjectRecursive(entryValue, lineNumber, nextPath, redactionViolations);
    }
  }
}

export function validateLogSample(rawText, options = {}) {
  const maxLineBytes = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
  const source = options.source ?? "stdin";
  const lines = rawText.split(/\r?\n/);

  let emptyLines = 0;
  let validJsonLines = 0;
  let invalidJsonLines = 0;
  const schemaIssues = [];
  const redactionViolations = [];
  const sizeViolations = [];
  const fieldTypes = new Map();

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx] ?? "";
    const lineNumber = idx + 1;
    if (rawLine.trim().length === 0) {
      emptyLines++;
      continue;
    }

    const byteLength = Buffer.byteLength(rawLine, "utf8");
    if (byteLength > maxLineBytes) {
      sizeViolations.push({
        line: lineNumber,
        gateId: "LG08",
        rule: "line-size-exceeded",
        bytes: byteLength,
        maxLineBytes,
      });
    }

    if (hasAnsiEscape(rawLine)) {
      schemaIssues.push({
        line: lineNumber,
        gateId: "LG02",
        rule: "raw-ansi",
        field: "$line",
        message: "Production NDJSON log line must not contain ANSI escape sequences",
      });
    }

    let parsed;
    try {
      parsed = JSON.parse(rawLine);
    } catch {
      invalidJsonLines++;
      schemaIssues.push({
        line: lineNumber,
        gateId: "LG02",
        rule: "invalid-json",
        field: "$line",
        message: "Log line is not valid single-line JSON",
      });
      continue;
    }

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      invalidJsonLines++;
      schemaIssues.push({
        line: lineNumber,
        gateId: "LG02",
        rule: "invalid-json",
        field: "$line",
        message: "Structured log record must be a JSON object",
      });
      continue;
    }

    validJsonLines++;

    const hasTimestamp = "timestamp" in parsed || "time" in parsed;
    if (!hasTimestamp) {
      schemaIssues.push({
        line: lineNumber,
        gateId: "LG03",
        rule: "missing-timestamp",
        field: "timestamp",
        message: "Log record is missing required timestamp/time field",
      });
    }

    const hasLevel = "level" in parsed || "severity_text" in parsed;
    if (!hasLevel) {
      schemaIssues.push({
        line: lineNumber,
        gateId: "LG03",
        rule: "missing-level",
        field: "level",
        message: "Log record is missing required level/severity_text field",
      });
    }

    for (const [key, val] of Object.entries(parsed)) {
      const valueType = classifyJsonType(val);
      if (valueType === "null") continue;
      const prevType = fieldTypes.get(key);
      if (prevType === undefined) {
        fieldTypes.set(key, valueType);
      } else if (prevType !== valueType) {
        schemaIssues.push({
          line: lineNumber,
          gateId: "LG03",
          rule: "field-type-drift",
          field: key,
          message: `Field type drifted from ${prevType} to ${valueType}`,
        });
      }
    }

    inspectObjectRecursive(parsed, lineNumber, "", redactionViolations);
  }

  const nonEmptyLines = lines.length - emptyLines;
  const ok =
    nonEmptyLines > 0 &&
    invalidJsonLines === 0 &&
    schemaIssues.length === 0 &&
    redactionViolations.length === 0 &&
    sizeViolations.length === 0;

  return {
    script: "validate-log-sample",
    schemaVersion: "1.0.0",
    source,
    maxLineBytes,
    summary: {
      totalLines: lines.length,
      emptyLines,
      validJsonLines,
      invalidJsonLines,
      schemaIssueCount: schemaIssues.length,
      redactionViolationCount: redactionViolations.length,
      sizeViolationCount: sizeViolations.length,
    },
    schemaIssues,
    redactionViolations,
    sizeViolations,
    ok,
  };
}

function main() {
  const args = process.argv.slice(2);
  let useStdin = false;
  let filePath;
  let maxLineBytes = DEFAULT_MAX_LINE_BYTES;

  for (const arg of args) {
    if (arg === "--stdin") {
      useStdin = true;
    } else if (arg.startsWith("--max-line-bytes=")) {
      const parsed = Number.parseInt(arg.slice("--max-line-bytes=".length), 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        process.stderr.write("Invalid --max-line-bytes value\n");
        process.exitCode = 2;
        return;
      }
      maxLineBytes = parsed;
    } else if (!arg.startsWith("-")) {
      filePath = arg;
    }
  }

  if (!useStdin && !filePath) {
    process.stderr.write(
      "Usage: node scripts/validate-log-sample.mjs <filePath | --stdin> [--max-line-bytes=16384]\n",
    );
    process.exitCode = 2;
    return;
  }

  try {
    const rawText = useStdin ? fs.readFileSync(0, "utf8") : fs.readFileSync(filePath, "utf8");
    const report = validateLogSample(rawText, {
      maxLineBytes,
      source: useStdin ? "stdin" : path.basename(filePath),
    });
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
