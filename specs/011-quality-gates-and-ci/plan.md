# Implementation Plan: 质量保障三层门禁与 CI 体系升级

**Branch**: `feat/011-quality-gates-and-ci` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/011-quality-gates-and-ci/spec.md`

## Summary

本 Feature（M4 / `011`）补齐三层质量保障与 CI/CD 的全部关键盲区：
1. **Tier 1 静态校验补强**：升级 `src/validators/skill-validator.ts` 与 `src/core/discovery.ts`，全面覆盖非二进制文本文件的密钥与绝对路径扫描、孤儿目录检测、内部软链拦截、`**/scripts/**` 脚本安全与零外依赖检查、`package.json` 禁止外部运行时 `dependencies`/`peerDependencies`、Antigravity `disable-slash-command` 字段校验、单宿主语法泄漏检测及 `--strict` 严格模式；
2. **仓级完整性检查**：新增零外部依赖的 `scripts/check-repo-integrity.mjs`（与 `package.json` `check:repo` 脚本），覆盖文档相对断链、`.specify/integrations/*.manifest.json` 受管文件 SHA-256 核验与非 `skills/` 文本密钥扫描；
3. **CI/CD 升级**：升级 `.github/workflows/ci.yml`（引入 `pnpm check:repo`、`validate --strict`、`pnpm audit --audit-level=high`）与 `.github/workflows/skill-artifact-verify.yml`（新增 `pull_request` 路径触发与可扩展 Tier 2 注释契约）；
4. **Tier 3 评估协议**：新建 `evals/README.md` 与 `evals/REPORT_TEMPLATE.md` 规范三端模型行为评估记录。

## Technical Context

**Language/Version**: TypeScript `^7.0.2`, Node.js `>= 22.13` ESM, GitHub Actions YAML

**Primary Dependencies**: 无新增外部依赖（仅使用既有 `zod`、`yaml` 与 Node 内置 `node:fs`/`node:path`/`node:crypto`）

**Storage**: 纯文件系统只读扫描

**Testing**: Vitest `^5.1.1`（扩展 `tests/validator.test.ts`、新增 `tests/repo-integrity.test.ts`）+ 真实仓库 `check-repo-integrity.mjs` 与 `validate --strict` 执行

**Target Platform**: macOS / Linux（GitHub Actions `ubuntu-latest`）

**Project Type**: 静态校验器、仓库完整性脚本与 CI 工作流

**Performance Goals**: 全量测试与校验在 2 秒内完成

**Constraints**: 不修改 `skills/frontend-init/`（留待 M6）；CI 严守最小 `permissions: contents: read`；零真实 `HOME` 改动

**Scale/Scope**: 涉及 `src/core/discovery.ts`、`src/schemas/skill.ts`、`src/validators/skill-validator.ts`、`src/lifecycle/validate.ts`、`src/cli/main.ts`、`scripts/check-repo-integrity.mjs`、`package.json`、`.github/workflows/*`、`evals/*`、`tests/*`、`docs/*`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）逐条核验：
- **I. 单一权威源码与清晰边界**：PASS（孤儿目录检测与 Spec Kit manifest 校验进一步强化边界）
- **II. 可移植、自包含、依赖解耦**：PASS（拦截非空 `dependencies`/`peerDependencies`、内部软链与 `**/scripts/**` 外部裸导入）
- **III. 规范兼容与三端一致**：PASS（支持 Antigravity `disable-slash-command`，拦截 `${CLAUDE_SKILL_DIR}` 与 `$skill-name` 单宿主硬编码）
- **IV. 无损生命周期与安全底线**：PASS（全文本密钥与 `shell: true` 扫描覆盖 `.conf`/`.ts`/`.vue`/`.env`）
- **V. 三层质量保障严禁混淆**：PASS（Tier 1 必过、Tier 2 PR 路径触发、Tier 3 独立协议与三态模板）
- **VI. KISS、DRY、YAGNI 与规格一致性**：PASS（零新增依赖、复用 `discovery.ts` 与纯 Node 完整性脚本）

**Post-Design Re-check**: PASS。

## Project Structure

```text
src/
├── core/discovery.ts                # 新增 listAllSkillDirNames(repoRoot)
├── schemas/skill.ts                 # 新增 disable-slash-command 字段
├── validators/skill-validator.ts    # 全文本扫描、孤儿目录、内部软链、**/scripts/**、零外依赖、单宿主语法、--strict
├── lifecycle/validate.ts            # 透传 strict?: boolean
└── cli/main.ts                      # 新增 --strict 选项

scripts/
└── check-repo-integrity.mjs         # 新增：文档断链 + Spec Kit manifest SHA-256 + 非 skills 密钥扫描

.github/workflows/
├── ci.yml                           # 接入 validate --strict、check:repo、pnpm audit
└── skill-artifact-verify.yml        # 新增 PR paths 自动触发 + 兼容 inputs.adapter == ''

evals/
├── README.md                        # Tier 3 评估协议（三态定义与执行方法）
└── REPORT_TEMPLATE.md               # 三端（Codex / Claude / Antigravity）评估报告模板

tests/
├── validator.test.ts                # 扩展全量新增规则与 --strict 正/反例单测
└── repo-integrity.test.ts           # 新增仓级完整性检查隔离单测
```

## Complexity Tracking

无宪章违规项，本表留空。
