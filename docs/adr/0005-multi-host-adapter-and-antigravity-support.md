# ADR-0005：轻量级多宿主适配器与 Google Antigravity 集成策略

- **状态**：已采纳（2026-12-21）
- **关联**：[ADR-0003](0003-safe-symlink-lifecycle-and-targets.md) · [多宿主兼容性矩阵](../host-compatibility.md) · [Phase 0 调研档案](../v2-upgrade/02-multi-host-compatibility.md)

## 背景

本仓库原设计（ADR-0003）仅面向 Codex（`~/.codex/skills/`）与 Claude Code（`~/.claude/skills/`）双端，并以可选 `agents`（`~/.agents/skills/`）作为补充。随着需要正式兼容 **Google Antigravity** 并支持项目级安装与未来持续扩展，出现三类现实问题：

1. **目标耦合**：安装目标与路径映射硬编码在 `src/index.ts`、`src/lib/paths.ts` 与 `src/cli/commands.ts` 中，缺少宿主能力模型与作用域（`global` / `project`）概念。
2. **Antigravity 路径与机制差异**：经官方一手文档与本机运行实例核实，Antigravity 与 Gemini CLI 截然不同，其官方全局 Skill 目录为 **`~/.gemini/config/skills/`**（高于 `~/.agents/skills/` 优先级），且官方额外提供声明式清单 **`~/.gemini/config/skills.json`**。同时社区反馈部分版本对目录软链存在兼容性风险，必须在真实宿主实测后定案。
3. **跨宿主调用语义差异**：Codex 使用 `$skill-name` 与 `agents/openai.yaml`，Claude Code 使用 `/skill-name` 与 `disable-model-invocation` / `${CLAUDE_SKILL_DIR}`，Antigravity 使用 `/skill-name` 与 `disable-slash-command`（其对 `disable-model-invocation` 的强制语义尚未在官方一手文档确认）。

## 决策

1. **保持单一权威源码**：全部对外 Skill 仍唯一存放在 `skills/<name>/`，严禁按宿主复制多套源码或在安装时动态改写 `SKILL.md`。
2. **引入极简声明式 `HostAdapter` 注册表（`src/hosts/`）**：统一注册 `codex`、`claude`、`antigravity`、`agents` 四个目标，声明各自全局路径、项目路径与宿主能力标志；**拒绝引入重型插件框架**。
3. **向后兼容默认目标**：
   - `codex` 继续解析至 `~/.codex/skills/`（项目级 `.agents/skills/`）；
   - `claude` 继续解析至 `~/.claude/skills/`（项目级 `.claude/skills/`）；
   - 新增 `antigravity` 解析至 `~/.gemini/config/skills/`（项目级 `.agents/skills/`）；
   - 新增 `--all-targets` 与 `--scope global|project`，并在项目级对同路径宿主自动去重；
   - 在真实 Antigravity 实测通过前，默认安装目标保持 `codex,claude`（实测通过且用户确认后可升级为 `codex,claude,antigravity`）。
4. **Antigravity 双轨兜底策略**：
   - M2 前置先在真实 Antigravity 实测 `~/.gemini/config/skills/<name>` 目录软链接；
   - 若软链稳定加载，优先采用与 Codex/Claude 一致的无状态软链接；
   - 若目录软链存在版本跳过风险，采用 Antigravity 官方 `skills.json` 受管 `inherits` 片段文件模式（`~/.gemini/config/agent-skills.managed.json`），零拷贝且不覆写用户已有 `skills.json` 条目。
5. **跨宿主语法中立约束**：校验器禁止/警告在可移植 `SKILL.md` 正文中硬编码 `${CLAUDE_SKILL_DIR}` 或单宿主调用符。

## 理由

- 用最小抽象清晰承接三端全局/项目级目录与能力差异，遵守 KISS 与 YAGNI。
- 避免将 `~/.agents/skills/` 误当作 Antigravity 完整支持，同时在 `doctor` 中主动发现 `~/.gemini/config/skills/` 与 `~/.agents/skills/` 的优先级遮蔽问题。
- 实测先行，不基于猜测在未验证机制上做出错误承诺。

## 影响与约束

- 需同步将 `.specify/memory/constitution.md` 从 `1.0.0` MINOR 修订至 `1.1.0`，将 `~/.gemini/config/skills/` 与 `~/.gemini/config/skills.json` 纳入受保护用户资产边界。
- 所有多宿主安装、去重、回滚与遮蔽诊断测试必须在临时隔离 `HOME` 与临时 `projectDir` 中执行。
