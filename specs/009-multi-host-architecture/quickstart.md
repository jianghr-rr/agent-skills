# Quickstart Validation Guide: Feature 009

## 1. 全量确定性验证（含新增多宿主与作用域测试）

```bash
./node_modules/.bin/biome check .
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/tsc -p tsconfig.build.json
node dist/cli/main.js validate
```

## 2. CLI 帮助与隔离冒烟检查

```bash
node dist/cli/main.js --help
```

验证输出包含 `--target <list>`（含 `antigravity`）、`--all-targets`、`--scope <global|project>`、`--project <dir>`。

## 3. 单一发现逻辑核查

确认 `listSkillDirNames` 仅在 `src/core/discovery.ts` 定义，在 `src/cli/commands.ts` 与 `src/validators/skill-validator.ts` 中均通过导入复用。

## 4. 真实环境零污染与 Spec Kit 完整性检查

```bash
./specifyw integration status
```

确认全部测试仅操作 `os.tmpdir()` 隔离目录，真实用户全局目录未发生任何变动。
