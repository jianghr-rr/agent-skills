# 新增通用 Skill 标准开发手册（New Skill Playbook）

本手册面向在 `agent-skills` 仓库中研发任意新通用 Skill（如 `logging`、`backend-init`、`database`、`deployment`、`observability`、`code-review`、`project-audit`）的标准闭环流程，直接复用本仓库 v2 工程底座，避免重复搭建基础设施。

---

## 1. 标准 6 步研发流水线

### Step 1：确定定位与 Skill 类型（`metadata.kind`）

先确认目标能力满足**跨项目通用、零业务私有知识**边界，并在 4 种标准类型中选择其一（详见 [Skill 编写规范](skill-authoring.md)）：

- `guidance`：规范指导、排错指南、配置选型（默认）；
- `audit`：只读审计、代码评审、合规体检；
- `scaffold`：项目/模块脚手架与代码生成；
- `automation`：确定性脚本检查与受控运维编排（有副作用须加 `--user-invoked`）。

### Step 2：切独立分支并走 Spec Kit 规格流程

从干净 `main` 切出新分支（如 `feat/014-logging-skill`），依次执行：

```text
需求调研 → docs/<skill>-design.md → speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement
```

- 多 Agent 并行开发时显式传入 `SPECIFY_FEATURE_DIRECTORY=specs/<NNN>-<name>` 与 `SPECIFY_FEATURE_NO_PERSIST=1`。
- Codex 使用 `$speckit-*`，Claude Code 与 Antigravity 使用 `/speckit-*`。

### Step 3：用 CLI 生成零污染脚手架

```bash
pnpm skills:create <name> --kind <guidance|audit|scaffold|automation> --description "<一句清晰触发描述>"
# 若为有副作用的手动工作流，追加：--user-invoked
# 可先加 --dry-run 预览计划创建的文件
```

生成的骨架自动包含：
- `skills/<name>/SKILL.md`（含 `metadata.version`、`metadata.kind` 与按需链接）
- `skills/<name>/package.json`（极简版本清单，零 `devDependencies` 与外部 `dependencies`）
- `skills/<name>/agents/openai.yaml`（标准 YAML 序列化）
- 按类型生成的 `references/` 与（如适用）自包含 ESM `scripts/*.mjs`（零 `.gitkeep`）
- 独立 `evals/<name>/evals.json`（含正/反例基线）

### Step 4：按五层渐进式原则实现与测试

1. 保持 `SKILL.md` 正文精炼（建议 ≤ 500 行），把详尽规范与样例放入 `references/`。
2. 所有脚本须为兼容 Node.js `>= 22.13` 的自包含 ESM `.mjs`，仅依赖 `node:*` 与 Skill 内部文件，严禁 `shell: true`、`process.cwd()` 假定脚本位置或单宿主硬编码语法（`${CLAUDE_SKILL_DIR}`、`$skill-name`）。
3. 在 `tests/` 编写隔离临时目录单元测试；若为 `scaffold` / `automation` 类型，按 `.github/workflows/skill-artifact-verify.yml` 契约补充 PR 路径触发的 Tier 2 生成物验证。

### Step 5：质量验收（严禁混淆三层门禁）

```bash
pnpm verify                          # Biome -> tsc -> Vitest -> build -> validate --strict -> check:repo
pnpm skills:version-sync -- --check  # 确认 package.json / SKILL.md / evals.json 版本一致
./specifyw integration status        # 确认 Spec Kit 受管集成完好
```

- 发版前在真实 Codex / Claude Code / Antigravity 会话中按 [evals/README.md](../evals/README.md) 与 [evals/REPORT_TEMPLATE.md](../evals/REPORT_TEMPLATE.md) 记录 Tier 3 实测报告；未实测项如实标注“待验证”。

### Step 6：版本记录与本地安全试用

```bash
pnpm changeset                       # 记录语义化版本变更
pnpm changeset:version               # 消费变更单、更新 CHANGELOG 并自动运行 skills:version-sync
pnpm skills:install <name> --all-targets --dry-run
pnpm skills:install <name> --all-targets
pnpm skills:doctor -- --fail-on-issues
```

---

## 2. 新增 Skill 发布前质量核对清单

- [ ] 仅位于扁平目录 `skills/<name>/`，未混入 `.agents/skills/` 或业务私有知识
- [ ] `SKILL.md` `name` 与目录一致、`description` 明确“做什么 + 何时用 + 何时不用”、正文 ≤ 500 行、无单宿主语法
- [ ] `package.json` 零 `devDependencies`、零未内联外部 `dependencies`
- [ ] 全目录零 `.gitkeep`、零内部软链接、零本机绝对路径、零明文凭据
- [ ] 所有 `scripts/`（含 `assets/**/scripts/`）脚本自包含且零 `shell: true`
- [ ] `evals/<name>/evals.json` 包含正例、反例与边界断言，版本与 `package.json` 同步
- [ ] `pnpm verify` 与 `pnpm skills:version-sync -- --check` 退出码均为 `0`
- [ ] 若为 `scaffold` / `automation` 类 Skill，已规划或接入 Tier 2 隔离生成物验证

---

## 3. 后续 `logging` Skill 启动准备 Prompt（可直接复制执行）

> 说明：以下为后续开发通用 `logging` Skill 时可直接使用的 Spec Kit 启动 Prompt；当前阶段未进入 `logging` 正式开发。

```text
请先做简短需求调研并输出设计文档 docs/logging-design.md，然后执行 speckit-specify 创建通用 `logging` Skill 的 Feature 规格（目录按 specs/ 下最新顺序编号递增，不覆盖历史规格）。

目标定位：
- 创建一个跨语言/跨项目复用的通用工程化日志 Skill（skills/logging/，metadata.kind 初步评估为 guidance 或 audit/automation 组合，请先论证）。
- 覆盖结构化日志字段设计（traceId / requestId / level / duration / error 分类）、敏感信息脱敏红线、日志级别规范、高基数与采样控制、跨服务链路关联与常见问题排错清单。
- 严格遵守 .specify/memory/constitution.md（v1.1.0）与 docs/skill-authoring.md：
  1. 零具体业务项目私有知识、零内网域名与凭据、零单宿主硬编码语法；
  2. 遵循五层渐进式上下文加载，SKILL.md 控制在 200 行以内，详细规范拆入 references/；
  3. 同步规划 evals/logging/evals.json（含正例、反例与脱敏/只读边界用例）。

完成 spec.md 后按 speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze 推进，确认无阻塞项后再使用 `pnpm skills:create logging --kind <kind>` 实施。
```
