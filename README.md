# agent-skills

独立的个人 Agent Skills 工程化仓库，用于长期维护、开发、测试、评估与分发跨项目通用的全局 Skills，同时兼容 **Codex** 与 **Claude Code**，遵循 [Agent Skills 开放规范](https://agentskills.io)。

> 当前状态：**Phase 0–5C 全部完成**，`skills/frontend-init/` **v0.4.0**（标准 + 创建 + 直连首页/主题/404/错误恢复/观测 + 只读审计 + 受控增量）已通过 Tier 1 与 Tier 2 三适配器全量验收，并已软链至全局试用。

## 文档导航

- [总体架构与技术设计](docs/architecture.md)
- [分阶段实施路线与验收标准](docs/roadmap.md)
- 架构决策记录（ADR）：
  - [ADR-0001：扁平 `skills/` 目录组织](docs/adr/0001-flat-skills-layout.md)
  - [ADR-0002：每 Skill 独立版本与运行时依赖解耦](docs/adr/0002-per-skill-versioning-and-runtime-decoupling.md)
  - [ADR-0003：安全软链接生命周期与安装目标](docs/adr/0003-safe-symlink-lifecycle-and-targets.md)
  - [ADR-0004：评估资产分离与三层质量保障](docs/adr/0004-evals-separation-and-three-tier-qa.md)

## 核心原则

1. 一个 Skill 只有一份权威源码（`skills/<name>/`）。
2. 严格区分对外产品 Skill（`skills/`）与本仓开发工具 Skill（`.agents/skills/`）。
3. 零绝对路径依赖、零业务私有知识、管理仓工具链与 Skill 运行时依赖彻底解耦。
4. 本地软链接安装幂等、可审计，禁止覆盖或误删用户已有文件。
5. 默认全仓文档使用中文，代码与规范保持开源友好。

## 规划中的目录边界

- `skills/`：对外提供的通用 Skill 产品（首个计划开发 `frontend-init`）。
- `.agents/skills/`（及 `.claude/skills/` 集成）：仅用于开发和维护本仓库的工具型 Skill（如 `speckit-*`）。
- `evals/`：与 Skill 运行时包分离的模型行为评估用例。
- `src/`、`tests/`、`fixtures/`：仓库生命周期 CLI、静态校验器与确定性测试。
- `docs/`、`specs/`：设计文档、ADR 与 Spec Kit 规格。

## 规划中的生命周期命令（Phase 2 交付）

```bash
pnpm skills:create <name>
pnpm skills:list
pnpm skills:install <name>          # 默认目标：codex,claude
pnpm skills:install --all
pnpm skills:uninstall <name>
pnpm skills:validate
pnpm skills:doctor
```

## License

[MIT](LICENSE)
