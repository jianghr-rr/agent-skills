# Skill 编写规范与质量标准

本规范适用于 `agent-skills/skills/` 下的所有对外通用 Skills，同时兼容 **OpenAI Codex**、**Anthropic Claude Code** 与 **Google Antigravity**，遵循 [Agent Skills 开放规范](https://agentskills.io)。三端能力与实测状态见 [多宿主兼容性矩阵](host-compatibility.md)。

---

## 1. 目录结构与禁放约定

```text
skills/<name>/
├── package.json        # 必填：极简版本清单（name / version / private，严禁 devDependencies 与未内联外部运行时 dependencies）
├── CHANGELOG.md        # 独立变更记录（Changesets 维护）
├── SKILL.md            # 必填：开放规范入口（Frontmatter + 决策编排，建议正文 <= 500 行）
├── agents/
│   └── openai.yaml     # 可选（user-invoked 必填）：Codex 展示信息与隐式调用策略
├── references/         # 按需：详细规范、对照样例、排错手册
├── scripts/            # 按需：自包含 ESM .mjs 脚本（兼容 Node >= 22.13）
├── assets/             # 按需：静态模板与可复用资源
└── adapters/           # 按需：仅多框架/多目标扩展型 Skill 创建
```

- **禁止文件**：禁止在 `skills/<name>/` 内放置 `evals/`（统一放在仓库根 `evals/<name>/evals.json`）、禁止残留空 `.gitkeep`、禁止放置未编译 `.ts`/`.tsx` 脚本、禁止包含指向 Skill 外部的软链接。

---

## 2. 四类 Skill 类型分级（`metadata.kind`）

通过 `pnpm skills:create <name> --kind <kind>` 创建骨架并在 `SKILL.md` Frontmatter 的 `metadata.kind` 中声明类型，避免用脚手架类 Skill 的重型要求捆绑纯知识指导型 Skill：

| 类型 (`metadata.kind`) | 适用场景 | 推荐起始目录 | Tier 1 静态校验 | Tier 2 生成物验证 | Tier 3 评估重点 |
| --- | --- | --- | --- | --- | --- |
| **`guidance`**（默认） | 规范指导、架构决策、排错指南、配置说明（如 `logging`） | `SKILL.md`、`package.json`、`references/guide.md` | 必过（允许无 `scripts/`） | 不适用 | 正例/反例触发与边界判断 |
| **`audit`** | 只读工程审计、代码评审、合规检查（如 `code-review`、`project-audit`） | `SKILL.md`、`package.json`、`references/checklist.md`（可选只读 `scripts/`） | 必过 + 明确只读红线 | 若含只读脚本须有 Vitest 单测 | 断言严格只读、不篡改目标文件 |
| **`scaffold`** | 项目或模块脚手架、代码生成（如 `frontend-init`、`backend-init`） | `SKILL.md`、`package.json`、`references/`、`scripts/`（按需 `assets/`、`adapters/`） | 必过 + 脚本自包含零外依赖 | **必选**：隔离生成 → 脱离 Skill → 跑目标门禁 | 缺参拒写、冲突保护、诚实标注未核实 |
| **`automation`** | 确定性检查、迁移辅助、受控运维编排（如 `database`、`deployment`） | `SKILL.md`、`package.json`、`references/runbook.md`、`scripts/` | 必过 + 副作用操作须 `user-invoked` | 须提供隔离沙箱 `--dry-run` 与回滚测试 | 危险操作拒写、预览确认与回滚路径 |

---

## 3. 五层渐进式上下文加载

1. **L1 · Metadata（常驻启动上下文）**：`SKILL.md` Frontmatter 仅写精准 `name`（1–64 `a-z0-9-`，与目录一致）、`description`（20–1024 字符，第三人称，说明“做什么 + 何时用 + 何时不用”，禁 XML 标签）及 `metadata`（`version`、`kind`、`status`、`category`）。
2. **L2 · `SKILL.md` 正文（激活时加载）**：聚焦意图判断、模式分支、执行顺序、安全红线与资源导航；建议控制在 **≤ 500 行**。
3. **L3 · `references/`（按需加载）**：详细规范、对照表、长示例与排错手册；在 `SKILL.md` 中用相对链接明确告知“什么条件下才读”。
4. **L4 · `scripts/`（确定性下沉）**：校验、解析、文件写入、报告生成统一使用自包含 ESM `.mjs`（兼容 Node `>= 22.13`，仅依赖 `node:*` 与 Skill 目录内文件），脚本内使用 `import.meta.url` 定位 Skill 根目录。
5. **L5 · `assets/` & `adapters/`（静态模板与可扩展契约）**：中性配置模板与静态资源，零业务私有信息。

---

## 4. 三端兼容与调用模式约定

### 4.1 跨宿主语法中立

- **严禁**在可移植 `SKILL.md` 正文中硬编码单宿主路径变量或调用语法（如 `${CLAUDE_SKILL_DIR}`、`$skill-name`）。
- 引用脚本时统一说明“相对本 Skill 目录（`SKILL.md` 所在路径）执行 `node scripts/<name>.mjs`”。

### 4.2 调用模式（`model-invoked` vs `user-invoked`）

| 模式 | 适用场景 | `SKILL.md` Frontmatter | `agents/openai.yaml` | 正文护栏与 `description` 写法 |
| --- | --- | --- | --- | --- |
| **model-invoked（默认）** | 模型可自主判断触发的通用能力 | 不设置 `disable-model-invocation` | 省略 `policy.allow_implicit_invocation` | 说明“做什么 + 何时使用 + 不适用场景” |
| **user-invoked** | 有副作用或必须显式触发的工作流 | `disable-model-invocation: true` | `policy.allow_implicit_invocation: false` | 面向人类的一句话摘要，并在正文顶部声明人工显式确认护栏（兜底跨宿主实现差异） |

Codex 与 Claude Code 的调用开关必须严格同步，由 `pnpm skills:validate` 强制校验。

---

## 5. 十二项工程化质量清单

1. **结构与 Frontmatter**：通过 `SKILL.md` YAML Frontmatter Zod 校验（含 `metadata.kind`），符合 `agentskills.io`。
2. **名称、描述与触发条件**：`name` 与目录名一致（1–64 位 `a-z0-9-`）；`description` 20–1024 字符、无 XML 标签。
3. **文件引用与相对路径**：剥离代码块后全部 Markdown 相对链接存在且不越出 Skill 目录。
4. **独立安装与可移植性**：禁止硬编码 `/Users/...`、`/home/...`、`file:///Users/...`、`C:\Users\...` 与越界软链；脚本仅允许 `node:*` 或目录内相对引用，禁止交付 `.ts`/`.tsx`。
5. **脚本格式、Lint 与类型检查**：管理代码与脚本研发源码统一使用 Biome 与严格 TypeScript。
6. **单元与集成测试**：确定性脚本与 CLI 必须有 Vitest 隔离测试，严禁触碰真实全局目录。
7. **基于真实 Prompt 的行为评估**：`evals/<name>/evals.json` 记录正例、反例与边界断言（Tier 3）。
8. **触发与不应触发的反例**：`evals/<name>/evals.json` 至少包含 1 条 `positive` 与 1 条 `negative` 用例。
9. **敏感信息与依赖安全**：扫描私钥/Token 特征，禁止 `shell: true`，禁止 `package.json` 声明 `devDependencies` 与未内联外部运行时 `dependencies`。
10. **GitHub Actions 自动化门禁**：PR/Push 强制执行 `.github/workflows/ci.yml`（最小只读权限）。
11. **版本管理与变更记录**：Changesets 独立管理版本，保证 `metadata.version`、`package.json` 与 `evals.json` 同步。
12. **无损生命周期与回滚**：安装支持预检校验、全目标冲突拒写与中途失败自动回滚；卸载仅移除受管链接。

---

## 6. 三层质量保障边界

| 层级 | 定义 | 是否在每次 PR 阻断 | 说明 |
| --- | --- | --- | --- |
| **Tier 1** | 确定性静态校验与单元/集成测试（含 `--strict` 与 `pnpm check:repo`） | **是**（`ci.yml`） | 零 Token 消耗、可完全复现 |
| **Tier 2** | 生成物验证（隔离环境生成 → 移除 Skill → 跑目标门禁） | 对应 Skill PR 自动触发 / 按需（`skill-artifact-verify.yml`） | 面向 `scaffold` / `automation` 类 Skill |
| **Tier 3** | 模型行为评估（详见 [evals/README.md](../evals/README.md) 与 [评估报告模板](../evals/REPORT_TEMPLATE.md)） | 否（发版前 / 按需） | 严格区分 `cases-defined` / `schema-valid` / `host-evaluated` |
