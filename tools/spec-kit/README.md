# Spec Kit 项目内隔离环境与三端使用说明

本仓库使用项目内隔离的 [Spec Kit](https://github.com/github/spec-kit) 工具链，避免污染全局 `specify` 命令，确保本地协作者与多 Agent 宿主行为一致（决策依据见 [ADR-0006](../../docs/adr/0006-speckit-three-host-coexistence-and-parallel-features.md)）。

## 1. 版本与目录约定

- **固定版本**：`specify-cli==1.2.5`（声明于 `tools/spec-kit/requirements.txt`）
- **本地虚拟环境**：`.venv-speckit/`（已在 `.gitignore` 忽略，不入库）
- **项目包装脚本**：`./specifyw`（始终调用本仓 `.venv-speckit/bin/specify`）
- **入库资产**：`.specify/`、`.agents/skills/speckit-*`、`.claude/skills/speckit-*`、`specifyw`、`tools/spec-kit/`
- **受管集成**：安装 `codex`（默认）与 `claude` 双集成（`--events false`），受管清单分别记录在 `.specify/integrations/codex.manifest.json` 与 `claude.manifest.json`。

> **严禁越界**：`.agents/skills/speckit-*` 与 `.claude/skills/speckit-*` 仅用于开发本仓库，**严禁**混入 `skills/` 或软链到全局 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/`、`~/.gemini/config/skills/`。最终用户安装和使用通用 Skill 零 Spec Kit 依赖。

## 2. 三端宿主共存规范（Codex / Claude Code / Google Antigravity）

`specify-cli 1.2.5` 虽然内置了 `agy`（Antigravity）集成，但 `agy` 与 `codex` 均写入 `.agents/skills/speckit-<name>/SKILL.md`，因此 `agy` 被官方标记为 `multi_install_safe = False`。强行执行 `./specifyw integration install agy --force` 会覆写文件并破坏 `codex.manifest.json` 校验和。

由于 **Google Antigravity 原生自动发现工作区 `.agents/skills/*/SKILL.md`**，本仓库采用**零冲突双集成三端共享策略**：

| 研发宿主 | 实际加载路径 | 调用方式 | 说明 |
| --- | --- | --- | --- |
| **OpenAI Codex** | `.agents/skills/speckit-*` | `$speckit-<command>` | 官方 `codex` 集成维护，清单校验保持 `OK` |
| **Anthropic Claude Code** | `.claude/skills/speckit-*` | `/speckit-<command>` | 官方 `claude` 集成维护（含 `argument-hint`） |
| **Google Antigravity** | `.agents/skills/speckit-*`（原生共享） | `/speckit-<command>` 或直接点名执行对应 Skill | 无需复制第三套副本；**禁止执行 `integration install agy --force`** |

## 3. 多 Feature 并行开发隔离规范

`.specify/feature.json`（已被 `.specify/.gitignore` 忽略）是单值本地指针。当多个 Agent 会话或多个 Git Worktree 并行推进不同 Feature 时，调用 `.specify/scripts/bash/*.sh` **必须**显式传入只读覆盖环境变量，防止互相覆写当前 Feature 指向：

```bash
SPECIFY_FEATURE_DIRECTORY=specs/009-multi-host-architecture \
SPECIFY_FEATURE_NO_PERSIST=1 \
  .specify/scripts/bash/check-prerequisites.sh --json --paths-only
```

- Feature 编号严格按 `specs/` 顺序自增（当前已用至 `007`，v2 升级从 `008` 起编），禁止复用或篡改已完成的历史规格目录。

## 4. 新检出仓库重建步骤

前置要求：本机已安装 Python `>= 3.11` 与 `uv`。

```bash
uv venv --no-cache --no-python-downloads --python '>=3.11' .venv-speckit
uv pip install --no-cache --python .venv-speckit/bin/python -r tools/spec-kit/requirements.txt
chmod +x specifyw .specify/scripts/bash/*.sh
```

验证环境就绪：

```bash
./specifyw version
./specifyw integration status
```

期望输出：`Integration status: OK`、`Modified managed files: 0`、`Missing managed files: 0`。

## 5. 标准研发流水线

```text
需求调研 → 设计文档 → speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement → 质量验证与总结
```

- **`speckit-constitution`**：仅在确需修订最高工程治理原则时独立执行，不在日常 Feature 中重写宪章。
- **`speckit-checklist`**：在涉及高危安全红线（生命周期防误删、多宿主迁移、密钥门禁）的 Feature 中按需启用。
- **`speckit-converge`**：仅在代码与 `tasks.md` 存在历史差量需收口时按需启用。

> 如未来需要升级 `specify-cli` 版本，必须在独立 `chore(speckit)` 分支提供版本对比、兼容性影响、迁移步骤与回滚方案后单独评估执行，禁止静默升级。
