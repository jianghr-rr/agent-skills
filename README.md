# agent-skills

跨项目复用的通用 Agent Skills 仓库，基于 [Agent Skills 规范](https://agentskills.io)，一份源码同时给 OpenAI Codex、Claude Code 和 Google Antigravity 使用。

## Skills

| 名称 | 版本 | 类型 / 调用模式 | 说明 |
| --- | --- | --- | --- |
| [frontend-init](skills/frontend-init/SKILL.md) | `0.7.0` | `scaffold` · `model-invoked` | React（Vite、TanStack Start、Next.js App Router）与 Vue 前端项目初始化（`create`）、工程审计（`audit`）与增量改进（`enhance`） |
| [logging](skills/logging/SKILL.md) | `0.2.0` | `guidance` · `model-invoked` | 跨语言/跨平台通用日志工程（盘点、审计、设计选型、脱敏、请求关联、GLA 参考栈、只读校验脚本与排障运维） |
| [brainstorming](skills/brainstorming/SKILL.md) | `0.1.0` | `guidance` · `model-invoked` | 前置需求动机澄清、强制 2–3 个实质不同方案比选、分节设计回述、四项规格自检 + 实施者视角复核（批准前零实施） |
| [grill-with-docs](skills/grill-with-docs/SKILL.md) | `0.1.0` | `guidance` · `user-invoked` | 代码与文档事实先行查证、设计决策树前沿苏格拉底式追问（默认只读，经明确授权后受控维护纯领域词典与三重门槛 ADR） |
| [to-prd](skills/to-prd/SKILL.md) | `0.1.0` | `guidance` · `user-invoked` | 基于既定讨论结论与项目领域语言零虚构综合产出 9 节结构化 PRD 草稿（不重做访谈，线上发布置于独立四要素确认门禁后） |

### 前置需求探索与 PRD 推荐协作流

`brainstorming`、`grill-with-docs` 与 `to-prd` 彼此**零硬依赖**（任意单包复制到外部项目均可独立运行），组合使用时可构成从模糊想法到正式工程规格的前置漏斗（详见 [前置需求技能集设计](docs/upstream-req-skills-design.md)）：

```text
模糊构想 ──▶ brainstorming（动机探索 + 2–3 方案比选 + 分节设计自检）
               │
               ▼ （按需显式调用：压测复杂业务边界与统一领域术语）
         grill-with-docs（查证代码事实 + 决策树追问 + 可选授权同步词典/ADR）
               │
               ▼ （显式调用：将已拍板结论凝固为跨会话文档）
            to-prd（9 节结构化 PRD 预览 / 授权本地草稿 / 四要素受控发布）
               │
               ▼ （可选：进入工程规格与任务实施流水线）
         speckit-specify / 目标项目实施计划
```

- **调用约定**：`brainstorming` 支持模型在开放式方案探索时自动激活；`grill-with-docs` 与 `to-prd` 为显式手动触发（Codex 使用 `$grill-with-docs` / `$to-prd`，Claude Code 使用 `/grill-with-docs` / `/to-prd`，Google Antigravity 使用 `/grill-with-docs` / `/to-prd` 或在提示词中直接点名调用）。仓库不分发同名 `grill-me`，以避免与 Antigravity 内置 `/grill-me` 命令冲突。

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
