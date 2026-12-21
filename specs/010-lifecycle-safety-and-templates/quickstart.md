# Quickstart Validation Guide: Feature 010

```bash
./node_modules/.bin/biome check .
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/tsc -p tsconfig.build.json
node dist/cli/main.js validate
node dist/cli/main.js --help
./specifyw integration status
```

额外确认：
- `src/cli/commands.ts` 行数 `< 60`（纯向后兼容导出门面）；
- 所有 4 种 `--kind` 脚手架生成零 `.gitkeep` 且零警告通过 `validate`；
- 隔离测试完整覆盖原子预检、中途 I/O 回滚、Windows `junction` 映射、Antigravity 遮蔽检测与 `doctor --fail-on-issues` 退出码。
