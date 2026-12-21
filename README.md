# agent-skills

独立的个人 Agent Skills 工程化仓库，用于长期研发、测试、评估、管理与分发跨项目复用的通用 Skills，遵循 [Agent Skills 开放规范](https://agentskills.io)，面向 **OpenAI Codex**、**Anthropic Claude Code** 与 **Google Antigravity** 三端兼容。

> **当前状态**：**v2 工程化升级（M1–M6 / Feature `008`–`013`）已全部完成验收**——具备三端多宿主适配（Codex / Claude Code / Google Antigravity）、三阶段原子生命周期 CLI、强化版三层质量门禁与自动化版本同步闭环，`skills/frontend-init/` **v0.4.0** 已完成最小兼容迁移与隔离回归验证，详见 [实施路线](docs/roadmap.md)。

## 可用 Skills

| Skill | 当前版本 | 用途 | 状态 |
| --- | --- | --- | --- |
| [frontend-init](skills/frontend-init/SKILL.md) | `v0.4.0` | React / Vue 通用前端项目初始化（`create`）、只读工程审计（`audit`）与受控增量改进（`enhance`），覆盖 W01–W08 与 G01–G10 | 可用（L1/L2 全通过；L3/L4 状态见 [就绪报告](evals/frontend-init/reports/0.4.0-readiness.md)） |

## 快速开始与生命周期命令

前置要求：Node.js `>= 22.13`、`pnpm`。

```bash
pnpm install
pnpm verify                          # 依次执行 Biome、tsc、Vitest、构建与 Skill 静态校验
```

### 当前已可用的生命周期命令

```bash
pnpm skills:list                                        # 列出 skills/ 下所有 Skill 及各目标安装状态
pnpm skills:create <name>                               # 创建新 Skill 骨架及独立 evals/<name>/ 评估骨架
pnpm skills:install <name>                              # 软链接安装（默认目标：codex,claude）
pnpm skills:install <name> --target antigravity         # 安装到 Google Antigravity (~/.gemini/config/skills/)
pnpm skills:install <name> --all-targets                # 一次安装到三一等宿主（codex,claude,antigravity）
pnpm skills:install <name> --scope project --project <dir> --all-targets  # 项目级安装（同路径自动去重）
pnpm skills:install --all                               # 批量幂等安装全部通用 Skill（支持 --dry-run）
pnpm skills:uninstall <name>                            # 仅移除确认归属本仓的受管软链接（绝不删用户目录）
pnpm skills:validate [name]                             # 执行 Tier 1 静态校验（支持 --strict 严格模式）
pnpm skills:doctor                                      # 只读巡检 codex/claude/antigravity/agents 链接、遮蔽与冲突（支持 --fail-on-issues）
pnpm skills:version-sync [name]                         # 将 package.json 版本同步至 SKILL.md 与 evals.json（支持 --check / --dry-run）
```

> **三端安装支持说明**：CLI 已完整支持 `codex`（`~/.codex/skills/`）、`claude`（`~/.claude/skills/`）、`antigravity`（`~/.gemini/config/skills/`）与跨工具共享目录 `agents`（`~/.agents/skills/`），并支持 `--all-targets` 与 `--scope project` 同路径去重；默认目标继续保持 `codex,claude` 向后兼容，详见 [多宿主兼容性矩阵](docs/host-compatibility.md)。

## 核心原则

1. **单一权威源码**：每个对外 Skill 唯一维护于扁平目录 `skills/<name>/`，绝不按宿主复制维护多套副本。
2. **产品与研发工具严格隔离**：`skills/` 仅放对外通用 Skill；本仓开发专用 `speckit-*` 隔离在 `.agents/skills/` 与 `.claude/skills/`，绝不软链至全局。
3. **可移植与依赖解耦**：零绝对路径、零业务私有知识、零外部运行时依赖（自包含 ESM `.mjs`）。
4. **无损安全底线**：本地安装幂等且拒写冲突，卸载仅移除受管目标，所有测试运行于隔离临时 `HOME`。
5. **诚实的三层质量保障**：严格区分确定性静态测试（Tier 1）、隔离生成物验证（Tier 2）与模型行为评估（Tier 3）。

## 目录边界

- `skills/`：对外分发的通用 Skill 产品（纯运行时包）。
- `.agents/skills/`、`.claude/skills/`：仅用于开发和维护本仓库的工具型 Skill（`speckit-*`）。
- `evals/`：与 Skill 运行时包分离的模型行为评估用例。
- `src/`、`tests/`、`fixtures/`：仓库生命周期 CLI、静态校验器与确定性隔离测试。
- `docs/`、`specs/`、`.specify/`：长期架构与规范文档、Spec Kit 实施规格与工程宪章。

## 文档导航

- [项目宪章（v1.1.0）](.specify/memory/constitution.md) · [三端 Agent 协作规范](AGENTS.md)
- [总体架构与技术设计](docs/architecture.md)
- [多宿主兼容性矩阵（Codex / Claude Code / Antigravity）](docs/host-compatibility.md)
- [分阶段实施路线与验收标准](docs/roadmap.md)
- [Skill 编写规范与质量标准](docs/skill-authoring.md)
- [新增通用 Skill 标准开发手册（New Skill Playbook）](docs/new-skill-playbook.md)
- [协作、Hooks、Changesets 与 Spec Kit 规范](docs/Contributing.md)
- [Spec Kit 隔离环境说明](tools/spec-kit/README.md)
- 架构决策记录（ADR）：
  - [ADR-0001：扁平 `skills/` 目录组织](docs/adr/0001-flat-skills-layout.md)
  - [ADR-0002：每 Skill 独立版本与运行时依赖解耦](docs/adr/0002-per-skill-versioning-and-runtime-decoupling.md)
  - [ADR-0003：安全软链接生命周期与安装目标](docs/adr/0003-safe-symlink-lifecycle-and-targets.md)
  - [ADR-0004：评估资产分离与三层质量保障](docs/adr/0004-evals-separation-and-three-tier-qa.md)
  - [ADR-0005：轻量级多宿主适配器与 Google Antigravity 集成策略](docs/adr/0005-multi-host-adapter-and-antigravity-support.md)
  - [ADR-0006：Spec Kit 三端共存与多 Feature 并行隔离规范](docs/adr/0006-speckit-three-host-coexistence-and-parallel-features.md)

## License

[MIT](LICENSE)
