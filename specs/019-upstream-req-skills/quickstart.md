# Quickstart & Validation Guide: Feature `019-upstream-req-skills`

本指南用于在本地沙箱与隔离临时目录中端到端核验 `brainstorming`、`grill-with-docs`、`to-prd` 三个技能包的创建、契约合规性、独立可移植性与生命周期安全性。**全程严禁触碰开发者真实的 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/`、`~/.gemini/config/skills/` 与 `~/.gemini/config/skills.json`，且严禁创建任何真实线上 Issue。**

---

## 1. 前置环境要求

- Node.js `>= 22.13`
- `pnpm`（仓库锁定 `pnpm@11.5.2`）
- Python Spec Kit 隔离虚拟环境（`./specifyw`）

---

## 2. 标准骨架初始化命令（实施阶段首步）

```bash
pnpm skills:create brainstorming --kind guidance
pnpm skills:create grill-with-docs --kind guidance --user-invoked
pnpm skills:create to-prd --kind guidance --user-invoked
```

随后按 `contracts/req-skills-contract.md` 写入各包 `SKILL.md`、`LICENSE`、`references/*.md`、`agents/openai.yaml` 与 `evals/<name>/evals.json`，并通过 Changesets + `pnpm skills:version-sync` 对齐初始版本 `0.1.0` 与 `CHANGELOG.md`。

---

## 3. 必过确定性验收命令（目标退出码全部为 `0`）

```bash
# 1. 全量技能与评估集严格静态校验（0 error, 0 warning）
pnpm skills:validate -- --strict

# 2. 仓库全链路质量门禁（Biome -> tsc -> Vitest -> build -> validate --strict -> check:repo）
pnpm verify

# 3. 检查 package.json / SKILL.md metadata.version / evals.json 三处版本严格一致
pnpm skills:version-sync -- --check

# 4. 核验 Spec Kit 双端受管集成完整性（Modified managed files: 0）
./specifyw integration status
```

---

## 4. 专项隔离验证场景

1. **三端发现与调用模式检查**：
   - 运行 `pnpm skills:list`，确认 `brainstorming`（`0.1.0`, `guidance`, `model-invoked`）、`grill-with-docs`（`0.1.0`, `guidance`, `user-invoked`）、`to-prd`（`0.1.0`, `guidance`, `user-invoked`）全部被准确列出，且不存在 `grill-me`。
2. **单包独立复制自包含检查**（由 `tests/upstream-req-skills-compat.test.ts` 自动化执行）：
   - 将 `skills/brainstorming/`、`skills/grill-with-docs/`、`skills/to-prd/` 分别单独复制到 `os.tmpdir()` 下的空白目录，验证包内无软链、无 `.gitkeep`、无空目录、所有 Markdown 相对链接在单包内 100% 闭合有效、`LICENSE` 与上游 MIT 原文一致、`references/upstream-attribution.md` 包含完整 40 位 commit SHA 与源文件路径。
3. **三端隔离安装、冲突保护、回滚与卸载检查**（由 `tests/upstream-req-skills-compat.test.ts` 自动化执行）：
   - 在临时 `HOME` 与临时 `projectDir` 中对 `codex`、`claude`、`antigravity` 执行全局安装、项目级同路径去重安装、`doctor --fail-on-issues`、预设同名冲突目录拒写与原子回滚、以及无损受管卸载。
