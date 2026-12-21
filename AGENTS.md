# AGENTS.md

本文件是 `agent-skills` 仓库的 Agent 协作指令单一事实来源（`CLAUDE.md` 为指向本文件的软链接）。

## 仓库定位

`agent-skills` 是独立的个人 Agent Skills 工程化仓库，维护可跨项目复用、同时兼容 Codex 与 Claude Code 的全局通用 Skills。

当前处于 **Phase 0（设计收敛）** 阶段，相关依据见：

- [总体架构与技术设计](docs/architecture.md)
- [实施路线与验收标准](docs/roadmap.md)
- [架构决策记录](docs/adr/)

## 必须遵守的边界

1. **单一权威源码**：对外分发的 Skill 统一维护在 `skills/<name>/`；本仓开发专用工具型 Skill（如 `speckit-*`）放在 `.agents/skills/`，严禁混放或把 `.agents/skills/` 软链到全局。
2. **保护全局环境**：开发与测试过程中禁止直接修改用户真实的 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/`；自动化测试必须在临时隔离 `HOME` 中执行。
3. **禁止私有知识与硬编码路径**：`skills/` 中不得包含具体业务项目私有规范、凭据或当前仓库绝对路径。
4. **解耦运行时依赖**：`skills/<name>/scripts/` 中交付的脚本必须为自包含 ESM `.mjs`（兼容 Node.js >= 22），不得依赖管理仓根 `node_modules`。
5. **语言与提交约定**：设计文档、说明与 ADR 默认使用中文；提交信息遵循 Conventional Commits。
6. **Spec-First 流程**：Phase 1 建好 Spec Kit 后，按 `speckit-constitution → speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement` 推进。

## 当前阶段约束

- 除非用户明确要求进入下一阶段，不要跳过路线图提前实现全部功能。
- 不要在未确认的情况下创建或推送远端仓库。
