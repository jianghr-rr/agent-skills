# ADR-0006：Spec Kit 三端共存与多 Feature 并行隔离规范

- **状态**：已采纳（2026-12-21）
- **关联**：[实施路线](../roadmap.md) · [Spec Kit 使用说明](../../tools/spec-kit/README.md) · [Phase 0 设计档案](../v2-upgrade/04-speckit-and-roadmap.md)

## 背景

本仓库通过项目内隔离的 `specify-cli==1.2.5`（`./specifyw` + `.venv-speckit/`）落地 Spec-Driven Development，当前已安装 `codex`（`.agents/skills/speckit-*`）与 `claude`（`.claude/skills/speckit-*`）双集成。引入 Google Antigravity 参与本仓库研发后，经源码与运行时核查发现两项关键事实：

1. **目录共享冲突**：`specify-cli 1.2.5` 内置的 `agy`（Antigravity）集成同样写入 `.agents/skills/speckit-<name>/SKILL.md`，与 `codex` 路径完全重合，因此 `agy` 被官方标记为 `multi_install_safe = False`。强行 `--force` 并装会覆盖文件并破坏 `codex.manifest.json` 完整性。
2. **原生复用可行**：本机 Antigravity 运行时已直接自动发现并加载 `.agents/skills/speckit-*/SKILL.md`，可在不安装第三套副本的前提下完整执行 Spec Kit 流程。
3. **并行写竞争**：`.specify/feature.json` 为单值状态文件，多 Agent 或多工作区并行开发不同 Feature 时易互相覆写当前 Feature 指向。

## 决策

1. **保持 `codex` + `claude` 双集成，Antigravity 原生共享 `.agents/skills/`**：
   - 不强行 `specify integration install agy --force`，确保 `./specifyw integration status` 始终保持 `Modified managed files: 0`；
   - 在 `AGENTS.md` 与 `tools/spec-kit/README.md` 明确三端调用方式差异（Codex 使用 `$speckit-*`，Claude Code 与 Antigravity 使用 `/speckit-*` 或直接要求执行对应 Skill），禁止手工复制第三套 `speckit-*` 文件。
2. **并行 Feature 强制使用只读环境变量覆盖**：
   - 并行开发或自动化脚本调用 `.specify/scripts/bash/*.sh` 时，必须同时设置 `SPECIFY_FEATURE_DIRECTORY=specs/<NNN>-<name>` 与 `SPECIFY_FEATURE_NO_PERSIST=1`，避免污染 `.specify/feature.json`。
3. **审慎管理 `specify-cli` 版本升级**：
   - 保持锁定 `specify-cli==1.2.5` 推进本次 M1–M6 重构；后续如需升级至 `1.5.1+`，必须在独立 `chore(speckit)` 分支提供升级评估与回滚方案后单独执行。
4. **严守研发工具边界**：
   - `.agents/skills/speckit-*` 与 `.claude/skills/speckit-*` 仅用于本仓开发，严禁进入 `skills/` 或软链至用户全局目录；最终用户使用通用 Skill 零 Spec Kit 依赖。

## 理由

- 零重复维护、零 manifest 污染、已获真实 Antigravity 会话验证，完全符合 Single Source of Truth 与 KISS。
- 利用 `specify-cli 1.2.5` 已内置的 `SPECIFY_FEATURE_NO_PERSIST` 机制消除多 Agent 状态漂移，无需自研额外状态锁。

## 影响与约束

- CI（Feature `011`）可新增只读检查确认 `.specify/integrations/*.manifest.json` 对应受管文件完整无缺失。
- 若未来仓库全面放弃 Codex 并需要 `specify workflow` 无头调用 `agy --print`，可通过官方 `specify integration switch agy` 干净切换。
