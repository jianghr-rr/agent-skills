---
name: frontend-init
description: Initializes, audits, and incrementally enhances React (Vite, TanStack Start, Next.js App Router) and Vue frontend projects against cross-framework engineering standards (W01-W08) and ten delivery gates (G01-G10). Use when scaffolding a new frontend SPA or web app, auditing existing engineering readiness and anti-patterns, or planning safe incremental quality-gate adoption.
license: MIT
metadata:
  version: "0.7.0"
  kind: scaffold
  status: complete-v0
  category: frontend-engineering
---

# frontend-init

通用前端工程化初始化、只读审计与增量治理 Skill，覆盖 **React**（Vite SPA、TanStack Start、Next.js App Router）与 **Vue**（Vite SPA，且审计层平等识别 Nuxt 等服务端形态）。

> **版本状态（v0.7.0）**：已完成三期演进——支持 **Next.js App Router 全链路**、**现代/存量工具链全量探测与 5 类反例诊断**、**G02 `#/*` 子路径别名/反 barrel/根目录布局**、**G06 逐叶子路由 `preloads` 与 `bundle-baseline.json` 棘轮**、**Monorepo `--workspace` 子应用创建**、**模块化 `--modules` 增量补齐**及 **2026 现代工程实战准则**。

## 渐进式参考文档（按需读取）

1. **评估项目能力与边界**：读取 [baseline-v1.md](references/baseline-v1.md)（四层规则模型、W01–W08、默认取舍表、React/Vue 与服务端契约）。
2. **判断门禁与交付结论**：读取 [gates-v1.md](references/gates-v1.md)（G01–G10、通过/失败样例、高频反例、三种交付结论）。
3. **填写评估报告与豁免**：读取 [evidence-schema.md](references/evidence-schema.md)（五种结论、最小字段、5 种证据来源、不可豁免项）。
4. **校准 React / Vue / 多应用判定**：读取 [comparison-samples.md](references/comparison-samples.md)（24 项完整对照样例）。
5. **现代工程实战准则（SSR / Monorepo / AI-Native）**：读取 [modern-patterns-v1.md](references/modern-patterns-v1.md)（真值上移、SSR 防 FOUC、有意分叉、测试分层、容器边界与 AI 协作就绪）。
6. **可选全栈扩展（F01/F02）**：仅服务端全栈场景读取 [fullstack-checklist.md](references/fullstack-checklist.md)。

## 三种操作工作流

> **路径约定**：下列 `scripts/*.mjs` 均位于本 Skill 安装目录（即本 `SKILL.md` 所在目录）；跨项目调用时请相对本 Skill 目录解析脚本路径，并将 `--allowed-root` 或 `<repoPath>` 指向目标业务项目目录。

### 1. 创建新工程（`create`）

1. 先运行计划：
   - 独立工程：`node scripts/plan.mjs --name=<app> --framework=<react|vue> --preset=<spa|web> --allowed-root=<dir>`
   - 显式适配器（如 Next.js App Router）：`node scripts/plan.mjs --name=<app> --adapter=react-nextjs --allowed-root=<dir>`（可选：`react-vite`、`vue-vite`、`react-start`、`react-nextjs`；`react + web` 默认仍选中 `react-start` 并提示 `alternativeAdapters`）。
   - Monorepo 子应用：`node scripts/plan.mjs --name=<app> --adapter=<id> --workspace [--port=<n>] --allowed-root=<workspace/apps>`（自动定位工作区根、扫描同仓已有应用端口避让、冲突报 `PORT_CONFLICT`）。
   - 未指定框架/适配器、参数冲突（`ADAPTER_MISMATCH`）或组合不兼容（如 `vue + web`）时立即停止，禁止擅自切换框架或提前写入。
2. 确认后运行 `node scripts/create.mjs`（支持 `--dry-run`、`--adapter=<id>`、`--workspace`、`--port=<n>`）。`--workspace` 模式下自动清理子目录锁文件与嵌套 `.git`、移除子包 `packageManager`、写入无冲突 `dev` 端口并输出工作区根级安装与验证步骤。

### 2. 只读审计存量工程（`audit`）

- 运行 `node scripts/audit.mjs <repoPath> [--app=<relPath>]`（绝不写文件、联网或执行目标代码）。
- 自动区分 `nextjs`、`tanstack-start`、`nuxt`、`vite-spa` 运行时，识别根继承与应用级传统/现代工具链，并静态检出 5 类工程反例：`NEXT_IGNORE_BUILD_ERRORS` / `NEXT_IGNORE_ESLINT_DURING_BUILDS`、`SUBPACKAGE_PACKAGE_MANAGER_DRIFT`、`FLOATING_LATEST_DEPENDENCY`、`PLACEHOLDER_TEST_SCRIPT`、`ENV_EXAMPLE_MISSING` / `ENV_PUBLIC_SECRET_KEY`（严格脱敏，仅报键名）。
- 对比可信历史基线与候选报告：`node scripts/audit.mjs --compare --baseline=<base.json> --candidate=<cand.json>`（按指纹区分 `new` / `legacy` / `fixed`，拦截口径变化、豁免到期、预算回升与不可豁免项）。

### 3. 受控增量补齐（`enhance`）

- 先预览：`node scripts/enhance.mjs <repoPath> [--app=<relPath>] [--modules=core,agents,ci,hooks,env] --dry-run`。
- 默认 `--modules=core`（4 个门禁文件 + 3 个运行时感知脚本键）；可按需组合补齐 `agents`（项目级 `AGENTS.md`）、`ci`（单应用写 `.github/workflows/frontend-quality.yml`，多应用严守单应用隔离写 `engineering/ci-workflow.yml`）、`hooks`（`lefthook.yml`）与 `env`（`.env.example` + `src/shared/env.ts`）。任何冲突或非法模块整组中止、零写入，严禁影响相邻应用或根配置。

## 安全红线与诚实报告

- 未实际执行的运行检查一律标为 **未核实**；补齐配置后仅报告“配置已补，运行待核实”与“强制合并检查未核实”。
- 严禁引入任何来源仓库私有工作区包（如 `@internal/*`）、业务宪章、默认登录/数据库或云凭据。
- 敏感值泄漏（G05，含客户端公开前缀敏感键）与产物摘要不符（G08）不可豁免；禁止用 `passWithNoTests`、占位失败测试脚本或构建忽略类型/Lint 开关伪造绿灯。
