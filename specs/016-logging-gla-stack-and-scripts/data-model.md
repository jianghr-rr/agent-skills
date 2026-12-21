# Data Model: Feature `016-logging-gla-stack-and-scripts`

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

本文件定义 3 个只读确定性 `.mjs` 脚本的输入输出 JSON 数据结构与 `adapters/registry.json` v0.2.0 状态跃迁。

---

## 1. `audit-project.mjs` 输出模型（`ProjectAuditReport`）

```json
{
  "script": "audit-project",
  "schemaVersion": "1.0.0",
  "targetDir": "<relative-or-display-name>",
  "readOnly": true,
  "detectedStacks": ["nodejs-typescript"],
  "loggingLibraries": ["pino"],
  "containerConfigs": [
    {
      "file": "docker-compose.yml",
      "hasLoggingBlock": true,
      "hasRotationLimits": false
    }
  ],
  "summary": {
    "scannedFiles": 42,
    "rawConsoleCalls": 3,
    "sensitiveLogRiskCount": 1,
    "missingRotationCount": 1
  },
  "findings": [
    {
      "gateId": "LG01 | LG07 | LG12",
      "severity": "error | warning | info",
      "rule": "raw-console-usage | sensitive-log-argument | docker-missing-rotation",
      "file": "src/server.ts",
      "line": 28,
      "summary": "Detected potential logging of raw request headers/body"
    }
  ]
}
```

- **退出码**：始终为 `0`（除非目标目录不存在/参数非法返回 `2`），作为只读盘点证据供审计报告消费；支持 `--fail-on-error` 时若存在 `severity: "error"` 返回 `1`。

---

## 2. `validate-log-sample.mjs` 输出模型（`LogSampleValidationReport`）

```json
{
  "script": "validate-log-sample",
  "schemaVersion": "1.0.0",
  "source": "<filename-or-stdin>",
  "maxLineBytes": 16384,
  "summary": {
    "totalLines": 10,
    "emptyLines": 0,
    "validJsonLines": 9,
    "invalidJsonLines": 1,
    "schemaIssueCount": 2,
    "redactionViolationCount": 1,
    "sizeViolationCount": 0
  },
  "schemaIssues": [
    {
      "line": 4,
      "gateId": "LG02 | LG03",
      "rule": "invalid-json | missing-timestamp | missing-level | field-type-drift | raw-ansi",
      "field": "durationMs",
      "message": "Field type drifted from number to string"
    }
  ],
  "redactionViolations": [
    {
      "line": 7,
      "gateId": "LG07",
      "rule": "sensitive-key | bearer-token | url-credentials | secret-prefix | query-secret | raw-control-char",
      "field": "headers.authorization",
      "message": "Sensitive field must be redacted (raw value omitted)"
    }
  ],
  "sizeViolations": [
    {
      "line": 9,
      "gateId": "LG08",
      "rule": "line-size-exceeded",
      "bytes": 20480,
      "maxLineBytes": 16384
    }
  ],
  "ok": false
}
```

- **关键约束**：
  - `redactionViolations` 绝不包含命中的原始敏感值；
  - 合法数值计数白名单键（归一化后匹配 `totaltokens`、`inputtokens`、`outputtokens`、`prompttokens`、`completiontokens`、`cachedtokens`、`tokencount`、`maxtokens`）且值为有限数字或 `null` 时不报 `sensitive-key`；
  - `ok` 为 `invalidJsonLines === 0 && schemaIssueCount === 0 && redactionViolationCount === 0 && sizeViolationCount === 0 && totalLines > emptyLines`；
  - **退出码**：`ok === true` 返回 `0`，`ok === false` 返回 `1`，参数或 I/O 错误返回 `2`。

---

## 3. `validate-stack-config.mjs` 输出模型（`StackConfigValidationReport`）

```json
{
  "script": "validate-stack-config",
  "schemaVersion": "1.0.0",
  "stackDir": "<display-path>",
  "checkedFiles": ["compose.yaml", "config.alloy", "loki.yaml"],
  "checks": [
    {
      "id": "compose-pinned-images",
      "gateId": "LG14",
      "status": "pass | fail",
      "file": "compose.yaml",
      "message": "All services pin explicit version tags and sha256 digests"
    }
  ],
  "summary": {
    "total": 14,
    "passed": 14,
    "failed": 0
  },
  "ok": true
}
```

- **退出码**：`ok === true` 返回 `0`，存在任意 `status: "fail"` 返回 `1`，缺必需文件或参数非法返回 `2`。

---

## 4. `adapters/registry.json` v0.2.0 状态矩阵

| 维度 | `verified-contract`（5 项） | `planned`（后续编号顺延） |
| --- | --- | --- |
| `languages` | `nodejs-typescript` (`adapters/languages/nodejs-typescript.md`) | `python`/`go`/`java-spring` (`017`)；`dotnet`/`php`/`rust`/`browser-frontend` (`018`) |
| `collectors` | `grafana-alloy` (`adapters/collectors/grafana-alloy.md`, `replaces: ["promtail"]`) | `fluent-bit`/`otel-collector` (`017`)；`vector`/`elastic-agent-filebeat` (`018`) |
| `storage` | `local-docker-jq` & `grafana-loki` (`adapters/storage/local-and-loki.md`) | `elasticsearch-opensearch`/`clickhouse`/`cloud-managed` (`018`) |
| `platforms` | `docker-compose` (`adapters/platforms/docker-compose-and-proxy.md`) | `kubernetes` (`017`)；`linux-systemd` (`018`) |
