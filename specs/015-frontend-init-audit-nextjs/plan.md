# Implementation Plan: `frontend-init` 存量审计深度升级与 Next.js App Router 全链路支持

**Branch**: `feat/015-frontend-init-audit-nextjs` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/015-frontend-init-audit-nextjs/spec.md`

## Summary

本 Feature（`015`）将 `skills/frontend-init` 升级至 `0.5.0`，实现三个核心增量：
1. **存量只读审计深度升级（`scripts/audit.mjs`）**：修复 Next.js 被误判为 `spa` 与传统/现代工具链（`.eslintrc.cjs`、`.prettierrc.js`、Oxlint/Oxfmt/Ultracite、Knip、Git Hooks）漏检问题；新增 5 类零执行静态工程反例诊断（Next.js 构建忽略类型/Lint、子包 `packageManager` 漂移、`"latest"`/`"*"` 浮动依赖、占位失败测试脚本、服务端 env 样例缺失与公开前缀敏感键风险）。
2. **Next.js App Router 适配器与显式选择（`adapters/react-nextjs/`、`scripts/plan.mjs`、`scripts/create.mjs`）**：新增 `--adapter=<id>` 参数与 `react-nextjs` 适配器，保持 `react + web` 默认 `react-start` 向后兼容并输出 `alternativeAdapters`，交付零私有知识、天然通过 G02/G06 的中性 Next.js App Router 模板。
3. **运行时感知的受控增量补齐与文档/评估/版本同步（`scripts/enhance.mjs`、`SKILL.md`、`references/`、`evals/`、`tests/`）**：`enhance.mjs` 按 `nextjs` / `tanstack-start` / `spa` 精准写入 `check:dist` 命令，同步升级参考规范、评估用例、测试与 `0.5.0` 版本元数据。

## Technical Context

**Language/Version**: Node.js `>= 22.13` 原生 ESM `.mjs`（Skill 运行时脚本） + TypeScript（模板源码与 Vitest 自动化测试）

**Primary Dependencies**: Skill 运行时零外部依赖（仅 `node:fs`、`node:path`、`node:crypto`、`node:child_process`、`node:url`）；仓级开发测试工具沿用 Biome、TypeScript、Vitest、Zod（严禁引入任何新依赖）

**Storage**: 纯本地文件系统（无数据库、无远端服务）

**Testing**: Vitest 隔离临时目录测试（`tests/frontend-init.test.ts`、`tests/frontend-init-enhance.test.ts`、`tests/frontend-init-compat.test.ts`）+ `pnpm verify`（Biome、`tsc --noEmit`、Vitest 全量、Build、`validate --strict`、`check:repo`）+ `pnpm skills:version-sync -- --check`

**Target Platform**: 跨平台 Node.js `>= 22.13`（macOS / Linux / Windows），兼容 OpenAI Codex、Anthropic Claude Code、Google Antigravity 三端宿主

**Project Type**: Agent Skill（`metadata.kind: scaffold`）

**Performance Goals**: 只读审计与离线创建在常规测试夹具上均为毫秒级完成；零网络调用下 100% 确定性通过 Tier 1 套件

**Constraints**: 严禁触碰真实全局 Skill 目录；严禁泄露任何业务私有名称、域名或凭据；严禁执行目标项目代码；严禁使用 `shell: true`；不触碰并行的 `014-logging-core-foundation` 资产与 `.specify/feature.json`

**Scale/Scope**: 聚焦 `skills/frontend-init/`、`evals/frontend-init/`、`tests/frontend-init*.test.ts` 及对应设计/路线文档

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（v1.1.0）：
- **I. 单一权威源码与清晰边界**：PASS（仅修改 `skills/frontend-init/`，绝不混入 `.agents/skills/` 或业务私有知识）
- **II. 可移植、自包含、依赖解耦**：PASS（所有脚本均为纯 `node:*` ESM `.mjs`；`skills/frontend-init/package.json` 零 `dependencies`/`devDependencies`；评估用例保留在 `evals/frontend-init/`）
- **III. 规范兼容与三端一致**：PASS（无单宿主语法；`SKILL.md` 保持简洁 ≤ 500 行；Frontmatter + `agents/openai.yaml` 同步通过 Zod 校验）
- **IV. 无损生命周期与安全底线**：PASS（`audit.mjs` 零写入零执行；`enhance.mjs` 与 `create.mjs` 冲突拒写、防越界软链、零 `shell: true`；所有测试在 `os.tmpdir()` 隔离执行）
- **V. 三层质量保障严禁混淆**：PASS（明确区分 Tier 1 离线确定性验证、Tier 2 真实 CLI 生成验证与 Tier 3 宿主模型触发评估，诚实标注未执行项）
- **VI. KISS、DRY、YAGNI 与规格一致性**：PASS（严格收敛在 Phase 1 范围，先落设计文档与 Spec Kit 资产再编码）

**Post-Design Re-check**: PASS，无任何宪章违规或豁免项。

## Project Structure

### Documentation (this feature)

```text
specs/015-frontend-init-audit-nextjs/
├── plan.md                                  # 本技术方案
├── research.md                              # 架构选型与静态解析研究结论
├── data-model.md                            # AuditAppReport / AuditDiagnostic / AdapterContract 模型
├── quickstart.md                            # 端到端验证清单
├── contracts/
│   └── cli-and-adapter-contract.md          # CLI 参数、输出 JSON 与适配器契约
├── checklists/
│   └── requirements.md                      # 规格质量核对表
└── tasks.md                                 # 可执行任务清单
```

### Source Code (repository root)

```text
docs/
├── frontend-init/
│   └── v0.5-optimization-design.md          # 总体优化设计文档（Phase 1-3 蓝图）
└── roadmap.md                               # 补充 Feature 015 / v0.5.0 演进记录

skills/frontend-init/
├── package.json                             # 升级 version -> 0.5.0，同步 description
├── CHANGELOG.md                             # 记录 0.5.0 变更条目
├── SKILL.md                                 # 更新 metadata.version -> 0.5.0、--adapter=react-nextjs 与审计说明
├── agents/openai.yaml                       # 同步 short_description
├── adapters/
│   ├── registry.json                        # 新增 runtime 字段与 react-nextjs 适配器条目
│   └── react-nextjs/
│       ├── adapter.json                     # Next.js App Router 适配器元信息与脚本注入契约
│       └── template/
│           ├── README.frontend-init.md
│           ├── src/shared/contracts.ts
│           ├── src/server/env.ts
│           ├── src/app/error.tsx
│           ├── src/app/not-found.tsx
│           ├── src/app/api/health/route.ts
│           ├── src/app/api/info/route.ts
│           └── src/app/api/v1/ping/route.ts
├── references/
│   ├── baseline-v1.md                       # 补充 Next.js App Router 与现代工具链等价说明
│   └── gates-v1.md                          # 补充构建门禁旁路、packageManager 漂移、env 公开前缀等反例
└── scripts/
    ├── plan.mjs                             # 支持 --adapter=<id>、自动推导、ADAPTER_MISMATCH 与 alternativeAdapters
    ├── create.mjs                           # 透传 --adapter=<id> 与 --skip-upstream 兼容 react-nextjs
    ├── audit.mjs                            # Next.js/Nuxt 识别、现代/存量工具链探测与 5 类反例诊断
    └── enhance.mjs                          # 按 appReport.runtime 精准选择 check:dist 命令

evals/frontend-init/
├── evals.json                               # 升级 version -> 0.5.0，新增 Next.js 与审计反例用例
└── reports/
    └── 0.5.0-readiness.md                   # 如实归档 0.5.0 四级跨宿主与三层验证状态

tests/
├── frontend-init.test.ts                    # 新增 react-nextjs plan/create/boundary/dist 与 --adapter 冲突测试
├── frontend-init-enhance.test.ts            # 新增 Next.js/现代工具链/5 类反例审计与运行时差异化 enhance 测试
└── frontend-init-compat.test.ts             # 同步 version 断言至 0.5.0
```

**Structure Decision**: 延续既有扁平自包含 `skills/frontend-init/` 目录结构，不新增外部构建步骤或运行时依赖；新增适配器遵循既有 `adapters/<id>/{adapter.json,template/}` 契约。

## Complexity Tracking

无宪章违规项，本表留空。
