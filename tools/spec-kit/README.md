# Spec Kit 项目内隔离环境

本仓库使用项目内隔离的 [Spec Kit](https://github.com/github/spec-kit) 工具链，避免污染全局 `specify` 命令，确保本地与协作者版本一致。

## 版本与目录约定

- **固定版本**：`specify-cli==1.2.5`（声明于 `tools/spec-kit/requirements.txt`）
- **本地虚拟环境**：`.venv-speckit/`（已在 `.gitignore` 忽略，不入库）
- **项目包装脚本**：`./specifyw`（始终调用本仓 `.venv-speckit/bin/specify`）
- **入库资产**：`.specify/`、`.agents/skills/speckit-*`、`.claude/skills/speckit-*`、`specifyw`、`tools/spec-kit/`
- **默认集成**：同时安装 `codex` 与 `claude` 双集成（`--events false`），默认激活 `codex`。

> 重要：`.agents/skills/speckit-*` 仅用于开发本仓库，**严禁**软链到全局 `~/.codex/skills/` 或 `~/.claude/skills/`。

## 新检出仓库重建步骤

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

## 开发流程

```text
需求调研 → 设计文档 → speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement → 验收
```
