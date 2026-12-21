# CLI & Lifecycle Contract: Feature 010

## 新增 CLI 选项

| 命令 | 新增选项 | 类型 / 默认 | 行为 |
| --- | --- | --- | --- |
| `create` | `--kind <kind>` | `"guidance"` \| `"audit"` \| `"scaffold"` \| `"automation"`（默认 `"guidance"`） | 按类型生成无 `.gitkeep` 骨架并写入 `metadata.kind` |
| `install` | `--skip-validate` | `boolean`（默认 `false`） | 跳过阶段 0 安装前静态校验 |
| `install` | `--partial` | `boolean`（默认 `false`） | 允许在同批次存在单目标冲突时继续安装非冲突目标（默认遇冲突整组中止零写入） |
| `doctor` | `--fail-on-issues` | `boolean`（默认 `false`） | 当 `report.hasIssues === true` 时以退出码 `1` 退出；不传时保持退出码 `0` 向后兼容 |

## 既有导出向后兼容

`src/cli/commands.ts` 继续导出全部原有函数与类型（`createSkill`、`listSkills`、`installSkills`、`uninstallSkills`、`validateSkills`、`doctorSkills`、`parseTargets`、`parseScope`、`resolveCommandTargets`、`DOCTOR_DEFAULT_TARGETS`），并新增导出 `parseSkillKind` 与 `getDirectorySymlinkType`。
