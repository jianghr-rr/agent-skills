# Skill 编写规范与质量标准

本规范适用于 `agent-skills/skills/` 下的所有对外通用 Skills，同时兼容 **Codex** 与 **Claude Code**，遵循 [Agent Skills 开放规范](https://agentskills.io)。

## 1. 目录结构约定

```text
skills/<name>/
├── package.json        # 极简清单：name / version / private（严禁 devDependencies）
├── CHANGELOG.md        # 独立变更记录（Changesets 维护）
├── SKILL.md            # 核心入口：决策与流程编排（建议正文 <= 500 行）
├── agents/
│   └── openai.yaml     # Codex 界面信息与隐式调用策略
├── references/         # 按需加载的详细规范、兼容表与验收文档
├── scripts/            # 自包含 ESM .mjs 脚本（兼容 Node >= 22.13）
├── adapters/           # 可选：自定义扩展目录（如框架适配器）
└── assets/             # 可选：中性模板与静态资源
```

模型行为评估用例统一放在仓库根 `evals/<name>/evals.json`，**禁止**放入 `skills/<name>/evals/`。

## 2. 渐进式上下文加载

1. **元数据层（常驻）**：`SKILL.md` Frontmatter 只写清晰的 `name`、`description` 和必要元信息。
2. **指令层（激活时加载）**：`SKILL.md` 正文负责意图判断、分支决策、步骤编排与安全红线；尽量控制在 500 行以内。
3. **资源层（按需加载）**：详尽规范、对照表、长示例放到 `references/`，在 `SKILL.md` 中用相对链接明确告知“什么情况下读取”。
4. **执行层（确定性下沉）**：校验、解析、文件写入、报告生成全部下沉到 `scripts/` 下的自包含 ESM `.mjs` 脚本，减少模型手工操作出错。

## 3. 双端调用模式（`model-invoked` vs `user-invoked`）

| 模式 | 适用场景 | `SKILL.md` Frontmatter | `agents/openai.yaml` | `description` 写法 |
| --- | --- | --- | --- | --- |
| **model-invoked（默认）** | 模型可自主判断触发的通用能力 | 不设置 `disable-model-invocation` | 省略 `policy.allow_implicit_invocation` | 说明“做什么 + 何时使用” |
| **user-invoked** | 有副作用或必须显式触发的工作流 | `disable-model-invocation: true` | `policy.allow_implicit_invocation: false` | 面向人类的一句话摘要，移除触发词清单 |

两者必须严格同步，由 `pnpm skills:validate` 强制检查。

## 4. 十二项工程化质量清单

1. **结构与 Frontmatter**：通过 `SKILL.md` YAML Frontmatter Zod 校验，符合 `agentskills.io`。
2. **名称、描述与触发条件**：`name` 与目录名一致（1–64 位 `a-z0-9-`）；`description` 非空、≤ 1024 字符、避免 XML 标签。
3. **文件引用与相对路径**：剥离代码块后检查所有 Markdown 相对链接存在且不出界。
4. **独立安装与可移植性**：禁止硬编码 `/Users/...`、`/home/...`、`file:///Users/...`、`C:\Users\...`；脚本仅允许 `node:*`、不出界的相对引用或已声明依赖，禁止直接交付 `.ts`/`.tsx`。
5. **脚本格式、Lint 与类型检查**：管理代码与脚本研发源码统一使用 Biome 与严格 TypeScript（`strict`、`noUncheckedIndexedAccess`）。
6. **单元与集成测试**：确定性脚本与 CLI 必须有 Vitest 测试；涉及全局目录操作必须在临时隔离 `HOME` 中执行。
7. **基于真实 Prompt 的行为评估**：`evals/<name>/evals.json` 记录正例与边界断言（Tier 3）。
8. **触发与不应触发的反例**：`evals/<name>/evals.json` 至少包含 1 条 `positive` 与 1 条 `negative` 用例。
9. **敏感信息与依赖安全**：扫描私钥/Token 特征，禁止 `shell: true`，禁止 `devDependencies` 混入 Skill `package.json`。
10. **GitHub Actions 自动化门禁**：PR/Push 强制执行 `.github/workflows/ci.yml`（最小只读权限）。
11. **版本管理与变更记录**：Changesets 管理每个 Skill 的独立版本，校验 `metadata.version` 与 `package.json` `version` 一致。
12. **安装、升级、卸载与回滚**：本地软链接安装幂等且拒写冲突；卸载仅移除受管链接；回滚通过 Git 切换版本并重跑 `pnpm skills:validate` 即可恢复。

## 5. 三层质量保障边界

| 层级 | 定义 | 是否在每次 PR 阻断 | 说明 |
| --- | --- | --- | --- |
| **Tier 1** | 确定性静态校验与单元/集成测试 | **是**（`ci.yml`） | 零 Token 消耗、可完全复现 |
| **Tier 2** | 生成物验证（隔离环境生成 → 移除 Skill → 跑目标门禁） | 对应 Skill 变更 / 按需（`skill-artifact-verify.yml`） | 面向 `frontend-init` 等脚手架类 Skill |
| **Tier 3** | 模型行为评估（`evals/<name>/evals.json`） | 否（发版前/按需） | 非确定性结果必须单独记录，严禁与 Tier 1 混淆 |
