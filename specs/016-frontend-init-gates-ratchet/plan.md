# Implementation Plan: `frontend-init` G02 现代架构边界与 G06 逐路由产物棘轮升级

**Branch**: `feat/016-frontend-init-gates-ratchet` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Summary

Feature `016` 将 `skills/frontend-init` 升级至 `0.6.0`，升级两份可脱离 Skill 独立运行的核心门禁脚本：
1. **`assets/shared/scripts/check-boundaries.mjs`（G02）**：合并解析 `package.json#imports`（如 `#/*`）与 `tsconfig.json#paths`；支持 `boundaries.entryMode`（`"barrel"` 默认 / `"direct"` 反 barrel）；支持无 `src/` 根目录布局、`boundaries.layerAliases` 与 `boundaries.serverEntryPatterns`（`app/api/` 服务端路由处理器合法调用 `server/*`）。
2. **`assets/shared/scripts/check-dist.mjs`（G06）**：新增 `--route-manifest=<path>` 逐叶子路由 preloads 首屏与最大 chunk 预算校验，以及 `--write-baseline` / `--ratchet` / `--baseline=<path>` 体积防劣化棘轮（兼容路由模式与 SPA 模式），全部纯静态零代码执行。

## Technical Context

- **Language/Version**: Node.js `>= 22.13` 原生 ESM `.mjs`（零外部运行时依赖，仅 `node:fs` / `node:path` / `node:crypto` / `node:zlib` / `node:url`）+ TypeScript（Vitest 测试）
- **Testing**: Vitest 隔离临时目录测试 + `biome check` + `tsc --noEmit` + `validate --strict` + `version-sync --check` + `check-repo-integrity.mjs`
- **Constraints**: 100% 向后兼容既有 `check-boundaries.mjs` 与 `check-dist.mjs` 调用契约；严禁动态 `import()` 不可信外部文件；零私有知识残留

## Constitution Check

- **I–II. 单一源码与运行时解耦**：PASS（仅使用 `node:*` 内置模块，脱离 Skill 独立运行）
- **III–IV. 三端一致与安全底线**：PASS（纯静态 JSON 解析路由清单，零目标代码执行，零越界写入）
- **V–VI. 诚实质量与规格一致**：PASS（先规格计划再编码，完整 Tier 1 覆盖）

## Project Structure

```text
skills/frontend-init/
├── package.json                                  # 0.6.0
├── CHANGELOG.md                                  # 0.6.0 条目
├── SKILL.md                                      # 同步 0.6.0 与 G02/G06 新能力说明
├── references/gates-v1.md                        # 补充反 barrel、#/* 别名与逐路由棘轮说明
└── assets/shared/
    ├── engineering/policy.json                   # 新增 maxChunkGzipBytes / ratchetSlackBytes / entryMode / serverEntryPatterns
    └── scripts/
        ├── check-boundaries.mjs                  # G02 升级
        └── check-dist.mjs                        # G06 逐路由与棘轮升级

evals/frontend-init/
├── evals.json                                    # 0.6.0 + 新增逐路由棘轮与反 barrel 边界用例
└── reports/0.6.0-readiness.md                    # 诚实验收报告

tests/
├── frontend-init.test.ts                         # 新增 G02 (#/*, direct, root-layout, app/api) 与 G06 (per-route + ratchet) 测试
└── frontend-init-compat.test.ts                  # version -> 0.6.0
```
