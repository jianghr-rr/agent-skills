# Quality Gates Contract: Feature 011

## 1. 新增与强化静态校验规则

| 规则 ID | 严重级别 | 触发条件 |
| --- | --- | --- |
| `skill-md-exists` | `error` | `skills/` 下存在非隐藏子目录但缺少 `SKILL.md`（全量校验亦检出） |
| `portability-no-internal-symlink` | `error` | `skills/<name>/` 内部出现任意符号链接 |
| `decoupled-runtime-deps` | `error` | `skills/<name>/package.json` 声明非空 `dependencies` 或 `peerDependencies` |
| `portability-no-abs-path` | `error` | Skill 内**任意非二进制文本文件**出现 `/Users/...`、`/home/...`、`file:///Users/...`、`C:\Users\...` |
| `secret-scan` | `error` | Skill 内**任意非二进制文本文件**命中私钥/AWS Key/GitHub Token/API Secret 模式 |
| `script-no-raw-ts` / `unsafe-shell` / `script-portability` | `error` | 任意路径含 `scripts/` 段的目录中存在未编译 TS、`shell: true`、越界导入或外部裸包导入 |
| `portability-no-host-syntax` | `error` (`${CLAUDE_SKILL_DIR}`) / `warning` (`$<skill-name>`) | `SKILL.md` 正文出现单宿主路径变量或单宿主调用符 |

## 2. CLI 与脚本契约

- `pnpm skills:validate [names...] --strict`：当 `issues.length > 0`（含任意 `warning`）时返回退出码 `1`。
- `pnpm check:repo`：执行 `node scripts/check-repo-integrity.mjs`，检查文档断链、Spec Kit manifest SHA-256 与非 `skills/` 密钥扫描，发现问题返回退出码 `1`。
