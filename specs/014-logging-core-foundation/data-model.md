# Data Model: Feature `014-logging-core-foundation`

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

本 Feature 无持久化数据库，所有核心实体为严格受 Schema 约束的声明式文件与运行时目录契约。

---

## 1. `SkillManifest`（`skills/logging/SKILL.md` Frontmatter + `package.json` + `agents/openai.yaml`）

| 字段来源 | 字段路径 | 类型与约束 | 同步规则 |
| --- | --- | --- | --- |
| `SKILL.md` | `name` | string，固定 `"logging"`（`^[a-z0-9-]+$`，与目录名一致） | 必须等于目录名 `logging` |
| `SKILL.md` | `description` | string，20–1024 字符，无 XML 标签，明确“做什么 + 何时用 + 何时不用（排除 login/主机指标/前端脚手架/普通反代）” | 与 `package.json.description` 保持一致 |
| `SKILL.md` | `license` | string，`"MIT"` | 与仓库根 LICENSE 一致 |
| `SKILL.md` | `metadata.version` | semver string，`"0.1.0"` | 必须与 `package.json.version`、`evals.json.version` 完全一致 |
| `SKILL.md` | `metadata.kind` | enum，固定 `"guidance"` | 合法集合：`guidance \| audit \| scaffold \| automation` |
| `SKILL.md` | `metadata.category` | string，`"logging-engineering"` | 分类标识 |
| `SKILL.md` | `metadata.status` | string，`"active"` | 生命周期状态 |
| `SKILL.md` | `disable-model-invocation` | **必须省略**（非 `true`） | 与 `agents/openai.yaml` 同步 |
| `package.json` | `name` / `version` / `private` / `description` | `"@local-skill/logging"` / `"0.1.0"` / `true` / 对齐描述 | **严禁**存在非空 `dependencies` / `devDependencies` / `peerDependencies` |
| `agents/openai.yaml` | `interface.display_name` / `interface.short_description` | `"Logging Engineering"` / 简洁中文或双语摘要 | 不得设置 `policy.allow_implicit_invocation: false` |

---

## 2. `AdapterRegistry`（`skills/logging/adapters/registry.json`）

```json
{
  "schemaVersion": "1.0.0",
  "fallbackPolicy": "When a target technology has status 'planned' or is unlisted, state the adapter status honestly and apply core references (L1-L7) with official ecosystem idioms without fabricating unverified templates.",
  "dimensions": {
    "languages": [AdapterEntry],
    "collectors": [AdapterEntry],
    "storage": [AdapterEntry],
    "platforms": [AdapterEntry]
  }
}
```

### `AdapterEntry` 字段校验规则

| 字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| `id` | string | 必填 | 小写短横线唯一标识（`^[a-z0-9-]+$`），同一维度内唯一 |
| `displayName` | string | 必填 | 非空展示名 |
| `status` | enum | 必填 | `"verified-contract"` 或 `"planned"` |
| `priority` | enum | 必填 | `"P0"` \| `"P1"` \| `"P2"` |
| `plannedFeature` | string | `planned` 时必填 | 例如 `"015"`、`"016"`、`"017"` |
| `doc` | string | `verified-contract` 时必填，`planned` 时省略 | 相对 `skills/logging/` 的路径，且文件必须真实存在 |
| `libraries` / `replaces` / `optionalIngress` / `contextMechanism` | string[] / string | 可选 | 补充生态探测信号与弃用替代关系（如 `grafana-alloy` 声明 `replaces: ["promtail"]`） |

### Feature `014` 初始状态矩阵

- `languages`: `nodejs-typescript`（`P0`, `verified-contract`, `doc: "adapters/languages/nodejs-typescript.md"`）；`python` / `go` / `java-spring`（`P1`, `planned`, `016`）；`dotnet` / `php` / `rust` / `browser-frontend`（`P2`, `planned`, `017`）
- `collectors`: `grafana-alloy`（`P0`, `planned`, `015`, `replaces: ["promtail"]`）；`fluent-bit` / `otel-collector`（`P1`, `planned`, `016`）；`vector` / `elastic-agent-filebeat`（`P2`, `planned`, `017`）
- `storage`: `local-docker-jq` / `grafana-loki`（`P0`, `planned`, `015`）；`elasticsearch-opensearch` / `clickhouse` / `cloud-managed`（`P2`, `planned`, `017`）
- `platforms`: `docker-compose`（`P0`, `planned`, `015`, `optionalIngress: ["nginx", "caddy", "baota"]`）；`kubernetes`（`P1`, `planned`, `016`）；`linux-systemd`（`P2`, `planned`, `017`）

---

## 3. `LoggingEvalsBaseline`（`evals/logging/evals.json`）

遵循 `src/schemas/evals.ts` 的 Zod 契约与 FR-005 质量要求：

| 字段 | 约束 |
| --- | --- |
| `skill` | 固定 `"logging"` |
| `version` | 固定 `"0.1.0"`（与 `skills/logging/package.json` 同步） |
| `cases` | 数组长度 `>= 16`；`id` 全局唯一（kebab-case） |
| `cases[type="positive"]` | `>= 8` 条，`expectedTrigger: true`，每条带明确 `assertions` |
| `cases[type="negative"]` | `>= 4` 条，`expectedTrigger: false`（覆盖 `login` 认证、Prometheus 主机指标、React 前端脚手架、宝塔 WordPress 反代） |
| `cases[type="boundary"]` | `>= 4` 条，`expectedTrigger: true`，验证只读拒写、`LG07` 脱敏不可豁免、未满保留期不虚报通过、`planned` 适配器诚实降级 |
