# AGENTS.md

本文件是 `agent-skills` 仓库的**三端 Agent 协作指令单一事实来源**（OpenAI Codex 与 Google Antigravity 原生读取；`CLAUDE.md` 为指向本文件的软链接）。

## 仓库定位与当前状态

`agent-skills` 是独立的个人 Agent Skills 工程化仓库，维护可跨项目复用、遵循 [Agent Skills 开放规范](https://agentskills.io)、兼容 **OpenAI Codex**、**Anthropic Claude Code** 与 **Google Antigravity** 的通用 Skills。

- **当前演进阶段**：历史 Phase 0–5C（工程骨架、生命周期 CLI、质量门禁、`frontend-init` v0.4.0）已完成；现正按 **v2 里程碑（M1–M6 / Feature 008–013）** 推进三端多宿主架构、生命周期安全与质量体系升级。
- **最高治理原则**：[.specify/memory/constitution.md](.specify/memory/constitution.md)（v1.1.0）。
- **核心文档导航**：
  - [总体架构与技术设计](docs/architecture.md)
  - [多宿主兼容性矩阵](docs/host-compatibility.md)
  - [实施路线与验收标准](docs/roadmap.md)
  - [Skill 编写规范](docs/skill-authoring.md)
  - [协作与开发规范](docs/Contributing.md)
  - [架构决策记录](docs/adr/) · [Spec Kit 使用说明](tools/spec-kit/README.md)

## 必须遵守的硬边界

1. **单一权威源码**：对外分发的通用 Skill 统一维护在扁平目录 `skills/<name>/`；本仓开发专用工具型 Skill（`speckit-*`）严格隔离在 `.agents/skills/` 与 `.claude/skills/`，严禁混入 `skills/` 或软链到全局目录。
2. **保护用户全局环境**：开发与测试过程中严禁修改开发者真实的 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/`、`~/.gemini/config/skills/` 与 `~/.gemini/config/skills.json`；自动化测试必须在临时隔离 `HOME` / 临时项目目录中执行。严禁将 Google Antigravity 与 Gemini CLI 混为一谈。
3. **可移植与零私有知识**：`skills/` 中严禁包含具体业务项目私有规范、凭据、本机绝对路径、越界软链或单宿主硬编码语法（如 `${CLAUDE_SKILL_DIR}`、`$skill-name`）。
4. **运行时依赖解耦**：`skills/<name>/scripts/`（及模板可执行脚本）必须为兼容 Node.js `>= 22.13` 的自包含 ESM `.mjs`，严禁依赖管理仓 `node_modules`，`skills/<name>/package.json` 严禁声明非空 `devDependencies` 或未内联的外部运行时 `dependencies`。
5. **三层质量严禁混淆**：严格区分 Tier 1（确定性校验与单测）、Tier 2（隔离生成物验证）、Tier 3（模型行为评估）与真实宿主实测；未执行的检查严禁标为通过。
6. **语言与提交约定**：设计文档、规范与 ADR 默认使用中文；提交信息与 PR 标题遵循 Conventional Commits；未经确认不得创建或推送远端仓库。

## Spec-First 三端研发工作流

- **标准流水线**：`需求调研 → 设计文档 → speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement → 验收与总结`（仅在确实修订治理原则时单独执行 `speckit-constitution`）。
- **三端调用约定**：仓库通过 `./specifyw`（锁定 `specify-cli==1.2.5`）维护 `codex` + `claude` 双集成，Antigravity 原生共享 `.agents/skills/speckit-*`（严禁执行 `integration install agy --force`）。Codex 中使用 `$speckit-*`，Claude Code 与 Antigravity 中使用 `/speckit-*` 或直接要求执行对应 Skill。
- **并行 Feature 防冲突**：多 Agent 或多工作区并行开发时，调用 `.specify/scripts/bash/*.sh` 必须显式设置 `SPECIFY_FEATURE_DIRECTORY=specs/<NNN>-<name>` 与 `SPECIFY_FEATURE_NO_PERSIST=1`。

## 常用验证命令

```bash
pnpm verify                    # check -> typecheck -> test -> build -> validate
pnpm skills:list               # 查看当前通用 Skills 与安装状态
pnpm skills:doctor             # 只读巡检目标目录链接与冲突
./specifyw integration status  # 核验 Spec Kit 受管集成完整性
```
