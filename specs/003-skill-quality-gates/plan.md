# Implementation Plan: Skill 编写规范、质量门禁与 CI

**Spec**: [spec.md](spec.md)  
**Date**: 2026-12-19

## 模块与文件清单

- `docs/skill-authoring.md`：Skill 编写规范与 12 项质量标准。
- `src/schemas/evals.ts`：`evalsFileSchema`、`evalCaseSchema`（要求至少含 1 条 `positive` 与 1 条 `negative` 用例）。
- `src/validators/skill-validator.ts`：独立的 Tier 1 静态校验引擎（由 `src/cli/commands.ts` 的 `validateSkills` 委托调用）。
- `fixtures/valid-skill/` 与配套 `evals`（测试中复制到临时仓验证）：完整合法样本。
- `tests/validator.test.ts`：覆盖全部静态规则、代码块链接剔除、安全扫描（动态构造密钥文本避免触发提交扫描）、脚本可移植性与评估校验。
- `.github/workflows/ci.yml`：Tier 1 必过 CI（只读权限）。
- `.github/workflows/skill-artifact-verify.yml`：Tier 2 独立手动/按需入口。
- `.github/rulesets/main-protection.json`：远端 `main` 分支保护参考模板。
- `package.json`：`verify` 串联 `skills:validate`（使用已构建 `dist/cli/main.js`）。

## 校验规则清单（16 项）

| 规则 ID | 级别 | 作用 |
| --- | --- | --- |
| `skill-md-exists` | error | 存在 `SKILL.md` |
| `frontmatter-parse` / `frontmatter-schema` | error | YAML Frontmatter 合法且符合 Zod Schema |
| `frontmatter-name-match` | error | `name` 与目录名一致 |
| `frontmatter-no-xml` | warning | `name`/`description` 避免含 XML 标签 |
| `description-quality` | warning | `description` 长度过短（< 20 字符）提示补充触发条件 |
| `invocation-sync` / `openai-yaml-*` | error | `disable-model-invocation` 与 `agents/openai.yaml` 同步 |
| `package-json-*` | error | 极简 `package.json` 存在且合法 |
| `decoupled-dev-deps` | error | 禁止声明仓级 `devDependencies` |
| `version-sync` | error / warning | `metadata.version` 与 `package.json` `version` 一致 |
| `link-exists` / `portability-escape` / `portability-no-absolute-link` | error | 剥离代码块后校验 Markdown 相对链接 |
| `portability-no-abs-path` | error | 禁止硬编码 `/Users/...`、`/home/...`、`file:///Users/...`、`C:\Users\...` |
| `no-evals-in-runtime` | error | 禁止在 `skills/<name>/` 内放置 `evals/` |
| `script-no-raw-ts` | error | `scripts/` 下禁止直接交付 `.ts`/`.tsx` |
| `script-portability` | error | `.mjs`/`.js` 仅允许 `node:*`、不出界的相对路径或已声明依赖 |
| `unsafe-shell` | error | 禁止 `shell: true` |
| `secret-scan` | error | 阻断私钥/Token 等敏感信息模式 |
| `skill-md-size` | warning | 正文超过 500 行提示拆分至 `references/` |
| `evals-baseline` / `evals-schema` | warning / error | 检查 `evals/<name>/evals.json` 存在性与正/反例完整性 |
