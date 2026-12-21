# CLI & API Contract: Feature 012 (`version-sync`)

## 命令用法

```bash
pnpm skills:version-sync [names...] [--dry-run] [--check] [--no-sync-evals] [--json]
```

| 选项 | 类型 | 默认 | 行为 |
| --- | --- | --- | --- |
| `--dry-run` | `boolean` | `false` | 仅报告计划同步的 Skill，零写入 |
| `--check` | `boolean` | `false` | 只读检查是否存在版本漂移；若有漂移返回退出码 `1` |
| `--no-sync-evals` | `boolean` | `false` | 仅同步 `SKILL.md` `metadata.version`，不修改 `evals/<name>/evals.json` |
| `--json` | `boolean` | `false` | 输出结构化 JSON |

## `package.json` 串联

- `"skills:version-sync": "pnpm build && node dist/cli/main.js version-sync"`
- `"changeset:version": "changeset version && pnpm skills:version-sync"`
