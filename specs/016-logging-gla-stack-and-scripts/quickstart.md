# Quickstart Validation Guide: Feature `016-logging-gla-stack-and-scripts`

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

完成 Feature `016`（`logging` `v0.2.0`）实施后，按以下顺序运行全部确定性验收：

---

## 1. Tier 1 · 格式、类型、单测、严格校验与仓级完整性

```bash
./node_modules/.bin/biome check .
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/tsc -p tsconfig.build.json
./node_modules/.bin/vitest run
HOME=/tmp/isolated-list-check node dist/cli/main.js list
node dist/cli/main.js validate --strict
node dist/cli/main.js version-sync --check
node scripts/check-repo-integrity.mjs
./specifyw integration status
```

## 2. 脱离管理仓独立运行 3 个 `.mjs` 脚本验证（Tier 2 本地隔离实测）

```bash
TMP_ISOLATED="$(mktemp -d)"
cp -R skills/logging/scripts "$TMP_ISOLATED/scripts"
cp -R skills/logging/assets/gla-stack "$TMP_ISOLATED/gla-stack"

# 1. 离线校验 GLA 栈配置（预期退出码 0，ok: true）
node "$TMP_ISOLATED/scripts/validate-stack-config.mjs" "$TMP_ISOLATED/gla-stack"

# 2. 校验合法 NDJSON 样本（预期退出码 0，ok: true）
printf '%s\n' '{"timestamp":"2026-12-21T08:00:00.000Z","level":"info","module":"http","event":"http_request","traceId":"req-001","status":200,"durationMs":12.5,"totalTokens":120}' \
  | node "$TMP_ISOLATED/scripts/validate-log-sample.mjs" --stdin

# 3. 对隔离目录执行只读项目扫描（预期退出码 0）
node "$TMP_ISOLATED/scripts/audit-project.mjs" "$TMP_ISOLATED/gla-stack"

rm -rf "$TMP_ISOLATED"
```

## 3. 可选 Docker 配置展开与镜像内校验（仅当宿主机可用 Docker daemon 时执行）

```bash
# 如本地环境无可用 Docker daemon，诚实标注“已纳入 .github/workflows/logging-artifact-verify.yml，本地无 Docker 待验证”
docker compose --env-file <(printf 'GRAFANA_ADMIN_PASSWORD=rehearsal-only-placeholder\nGRAFANA_ROOT_URL=http://127.0.0.1:3030/\nTARGET_CONTAINER_NAME=example-web\nLOG_ENVIRONMENT=rehearsal\n') \
  -f skills/logging/assets/gla-stack/compose.yaml config >/dev/null
```

## 4. 诚实质量分层核对

- **Tier 1**：§1 全部退出码为 `0` 后标为通过。
- **Tier 2**：§2 脱离仓库隔离脚本与模板校验本地实测通过；Docker/Alloy/Loki 镜像内验证已在 `.github/workflows/logging-artifact-verify.yml` 配置路径触发守卫（若本地无 Docker daemon 则如实标注待 CI/Docker 宿主机实测）。
- **Tier 3**：`evals/logging/evals.json` 为 `cases-defined` + `schema-valid`（`v0.2.0`，`>= 20` 用例）；三端真实宿主会话触发实测在未执行前标为 `host-evaluated: 待验证`。
