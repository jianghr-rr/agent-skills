# Quickstart: Feature `016-frontend-init-gates-ratchet`

```bash
./node_modules/.bin/biome check .
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/tsc -p tsconfig.build.json
node dist/cli/main.js validate --strict
node dist/cli/main.js version-sync --check
node scripts/check-repo-integrity.mjs
./specifyw integration status
```
