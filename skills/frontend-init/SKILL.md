---
name: frontend-init
description: Initializes, audits, and incrementally enhances React and Vue frontend projects against cross-framework engineering standards (W01-W08) and ten delivery gates (G01-G10). Use when scaffolding a new React/Vue SPA or web app, evaluating existing frontend engineering readiness, or planning safe incremental quality-gate adoption.
license: MIT
metadata:
  version: "0.4.0"
  kind: scaffold
  status: complete-v0
  category: frontend-engineering
---

# frontend-init

通用前端工程化初始化、只读审计与增量治理 Skill，首期聚焦 **React** 与 **Vue**（两者在通用基线中地位平等）。

> **版本状态（v0.4.0）**：`004` 标准与十大门禁、`005` 双框架创建脚本（生成即直连首页、主题切换、错误恢复、404 与本地隐私安全观测）、`react-start` `--ssr-client` 产物检查，以及 `006` 存量只读 `audit.mjs` 与受控增量 `enhance.mjs` 均已落地。

## 渐进式参考文档（按需读取）

1. **评估项目能力与边界**：读取 [baseline-v1.md](references/baseline-v1.md)（四层规则模型、W01–W08、默认取舍表）。
2. **判断门禁与交付结论**：读取 [gates-v1.md](references/gates-v1.md)（G01–G10、20 个通过/失败样例、4 组反例、三种交付结论）。
3. **填写评估报告与豁免**：读取 [evidence-schema.md](references/evidence-schema.md)（五种结论、最小字段、5 种证据来源、不可豁免项）。
4. **校准 React / Vue / 多应用判定**：读取 [comparison-samples.md](references/comparison-samples.md)（24 项完整对照样例）。
5. **可选全栈扩展（F01/F02）**：仅服务端全栈场景读取 [fullstack-checklist.md](references/fullstack-checklist.md)。

## 三种操作工作流

> **路径约定**：下列 `scripts/*.mjs` 均位于本 Skill 安装目录（即本 `SKILL.md` 所在目录）；跨项目调用时请相对本 Skill 目录解析脚本路径，并将 `--allowed-root` 或 `<repoPath>` 指向目标业务项目目录。

### 1. 创建新工程（`create`）

1. 先运行 `node scripts/plan.mjs --name=<app> --framework=<react|vue> --preset=<spa|web> --allowed-root=<dir>`。未指定框架或组合不兼容（如 `vue + web`）时立即停止，禁止擅自切换框架或提前写入。
2. 确认后运行 `node scripts/create.mjs`（支持 `--dry-run`）。生成项目自带脱离 Skill 可执行的 G02/G06/G10 脚本。

### 2. 只读审计存量工程（`audit`）

- 运行 `node scripts/audit.mjs <repoPath> [--app=<relPath>]`（绝不写文件、联网或执行目标脚本）。
- 对比可信历史基线与候选报告：`node scripts/audit.mjs --compare --baseline=<base.json> --candidate=<cand.json>`（按指纹区分 `new` / `legacy` / `fixed`，拦截口径变化、豁免到期、预算回升与不可豁免项）。

### 3. 受控增量补齐（`enhance`）

- 先预览：`node scripts/enhance.mjs <repoPath> --app=<relPath> --dry-run`。
- 确认无冲突后去除 `--dry-run` 执行：仅在选定应用内新增缺失文件与缺失 `package.json` script 键，任何冲突整组中止、零写入，严禁影响相邻应用或根配置。

## 安全红线与诚实报告

- 未实际执行的运行检查一律标为 **未核实**；补齐配置后仅报告“配置已补，运行待核实”与“强制合并检查未核实”。
- 严禁引入任何来源仓库私有工作区包（如 `@internal/*`）、业务宪章、默认登录/数据库或云凭据。
- 敏感值泄漏（G05）与产物摘要不符（G08）不可豁免；禁止用 `passWithNoTests` 伪造绿灯。
