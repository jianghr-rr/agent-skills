# Quickstart Validation Guide: Feature 011

```bash
./node_modules/.bin/biome check .
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/tsc -p tsconfig.build.json
node dist/cli/main.js validate --strict
node scripts/check-repo-integrity.mjs
./specifyw integration status
```

同时使用 `yaml` 解析验证 `.github/workflows/ci.yml` 与 `.github/workflows/skill-artifact-verify.yml` 语法合法且 `permissions.contents === "read"`。
