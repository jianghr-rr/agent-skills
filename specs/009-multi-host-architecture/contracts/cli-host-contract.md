# CLI & API Contract: Feature 009（多宿主选项与作用域契约）

## 1. CLI 选项扩展（作用于 `list` / `install` / `uninstall` / `doctor`）

| 选项 | 类型 | 默认值 | 适用命令 | 约束与行为 |
| --- | --- | --- | --- | --- |
| `--target <list>` | `string`（可重复、逗号分隔） | `list/install/uninstall`: `codex,claude`；`doctor`: 全部 4 目标 | `list`, `install`, `uninstall`, `doctor` | 允许值：`codex`, `claude`, `antigravity`, `agents`；与 `--all-targets` 互斥 |
| `--all-targets` | `boolean` | `false` | `list`, `install`, `uninstall`, `doctor` | 展开为三个一等宿主 `["codex", "claude", "antigravity"]`；若同时传 `--target` 立即报错退出码 `1` |
| `--scope <scope>` | `string` | `"global"` | `list`, `install`, `uninstall`, `doctor` | 允许值：`global` \| `project`；其他值报错退出码 `1` |
| `--project <dir>` | `string` | `--scope project` 时默认 `process.cwd()` | `list`, `install`, `uninstall`, `doctor` | 仅允许在 `--scope project` 使用；在 `--scope global` 传入则报错；目录必须存在且为目录；在 `install`/`uninstall` 时禁止指向 `repoRoot` 或落入 `repoRoot` 内部 |

## 2. 项目级同路径去重行为

- 输入：`--scope project --project /tmp/demo --all-targets`（展开为 `codex`, `claude`, `antigravity`）
- 解析目录：
  - `codex` → `/tmp/demo/.agents/skills`
  - `claude` → `/tmp/demo/.claude/skills`
  - `antigravity` → `/tmp/demo/.agents/skills`（与 `codex` 物理目录相同，合并去重！）
- 执行结果：
  - `install` / `uninstall` 产生 2 条去重后的物理目录操作：
    1. `target: "codex"`, `sharedTargets: ["codex", "antigravity"]`, `entryPath: "/tmp/demo/.agents/skills/<skill>"`
    2. `target: "claude"`, `sharedTargets: ["claude"]`, `entryPath: "/tmp/demo/.claude/skills/<skill>"`
  - `list` 仍为每个请求的宿主返回准确状态（共享目录的宿主看到一致的状态）。
  - `doctor` 按去重后的目标目录扫描一次，避免将同一物理目录中的 Skill 误报为跨目标 `duplicate-copy`。

## 3. 向后兼容性保证

- `parseTargets()` 无参数仍返回 `["codex", "claude"]`。
- `getTargetDir(homeDir, target)` 仍保持向后兼容，支持新增的 `"antigravity"` 返回 `<homeDir>/.gemini/config/skills`。
- 所有既有命令行用法与退出码语义保持不变。
