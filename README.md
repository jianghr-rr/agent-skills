# agent-skills

跨项目复用的通用 Agent Skills 仓库，基于 [Agent Skills 规范](https://agentskills.io)，一份源码同时给 OpenAI Codex、Claude Code 和 Google Antigravity 使用。

## Skills

| 名称 | 版本 | 说明 |
| --- | --- | --- |
| [frontend-init](skills/frontend-init/SKILL.md) | `0.4.0` | React / Vue 前端项目初始化（`create`）、工程审计（`audit`）与增量改进（`enhance`） |
| [logging](skills/logging/SKILL.md) | `0.2.0` | 跨语言/跨平台通用日志工程（盘点、审计、设计选型、脱敏、请求关联、GLA 参考栈、只读校验脚本与排障运维） |

## 使用

需要 Node.js `>= 22.13` 和 `pnpm`。

```bash
pnpm install
pnpm verify
```

### 安装与卸载

Skill 通过软链接安装到宿主目录，默认目标是 `codex` 和 `claude`。遇到冲突不会覆盖已有文件，卸载也只移除指向本仓库的链接。

```bash
# 查看仓库内的 Skill 与各宿主安装状态
pnpm skills:list

# 安装（默认目标：codex,claude）
pnpm skills:install frontend-init
pnpm skills:install frontend-init --target antigravity
pnpm skills:install frontend-init --all-targets
pnpm skills:install --all --dry-run

# 安装到指定项目目录（同路径自动去重）
pnpm skills:install frontend-init --scope project --project <dir> --all-targets

# 卸载
pnpm skills:uninstall frontend-init
pnpm skills:uninstall frontend-init --all-targets
```

支持的安装目标：

| Target | 全局目录 |
| --- | --- |
| `codex` | `~/.codex/skills/` |
| `claude` | `~/.claude/skills/` |
| `antigravity` | `~/.gemini/config/skills/` |
| `agents` | `~/.agents/skills/` |

`--all-targets` 对应 `codex`、`claude`、`antigravity` 三个宿主。各宿主差异见 [多宿主兼容性](docs/host-compatibility.md)。

### 开发与校验

```bash
pnpm skills:create <name>          # 创建新 Skill 及 evals/<name>/ 骨架（支持 --kind）
pnpm skills:validate [name]        # 静态校验（支持 --strict）
pnpm skills:doctor                 # 检查链接状态、冲突与高优先级目录遮蔽
pnpm skills:version-sync [name]    # 将 package.json 版本同步到 SKILL.md 和 evals.json
pnpm verify                        # 运行 Biome、tsc、测试、构建、严格校验与仓库完整性检查
```

## 目录结构

```text
skills/           对外分发的通用 Skill，每个目录可独立运行，不依赖本仓 node_modules
evals/            行为评估用例与报告，不随 Skill 运行时分发
src/              生命周期 CLI、宿主适配与静态校验器
tests/            单元测试与隔离环境集成测试（不触碰真实用户目录）
docs/             架构、规范、路线与 ADR
specs/            Spec Kit 功能规格与实施记录
.agents/ .claude/ 仅用于开发本仓库的 speckit-* 工具 Skill，不对外安装
```

## 文档

- [协作规范 (AGENTS.md)](AGENTS.md) · [项目宪章](.specify/memory/constitution.md)
- [架构设计](docs/architecture.md) · [架构决策 (ADR)](docs/adr/)
- [多宿主兼容性](docs/host-compatibility.md) · [实施路线](docs/roadmap.md)
- [Skill 编写规范](docs/skill-authoring.md) · [新增 Skill 手册](docs/new-skill-playbook.md)
- [开发与发布说明](docs/Contributing.md) · [Spec Kit 环境](tools/spec-kit/README.md)

## License

[MIT](LICENSE)
