# Quickstart Validation Guide: Feature 013

```bash
find skills/frontend-init -name '.gitkeep'
./node_modules/.bin/biome check .
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/tsc -p tsconfig.build.json
node dist/cli/main.js version-sync --check
node dist/cli/main.js validate --strict
node scripts/check-repo-integrity.mjs
./specifyw integration status
```
