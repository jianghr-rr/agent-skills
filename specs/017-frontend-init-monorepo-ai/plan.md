# Implementation Plan: `frontend-init` Monorepo 子应用初始化、模块化增量补齐与 2026 现代工程基线

**Branch**: `feat/017-frontend-init-monorepo-ai` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Summary

Feature `017`（Phase 3 → `v0.7.0`）完成总体优化设计的收官闭环：
1. **Monorepo 子应用初始化模式（`plan.mjs` / `create.mjs`）**：新增 `--workspace` 与可选 `--port=<n>`，自动定位工作区根、扫描同仓已有应用端口并分配无冲突端口、交付前清理独立锁文件/`.git`/子包 `packageManager`、写入无冲突 `dev` 端口、标记浮动依赖并输出工作区根级 `nextSteps`。
2. **模块化按需增量补齐（`enhance.mjs` + `assets/shared/modules/`）**：支持 `--modules=core,agents,ci,hooks,env`（默认 `core` 100% 向后兼容），严格单应用作用域隔离（多应用下 `ci` 写入应用内 `engineering/ci-workflow.yml`），非法模块拒写、冲突中止、幂等重跑。
3. **2026 现代工程基线参考文档与 `0.7.0` 同步**：新增 `references/modern-patterns-v1.md`，更新 `SKILL.md`、`package.json`、`CHANGELOG.md`、`evals.json`、`0.7.0-readiness.md`、`docs/roadmap.md` 与 `docs/frontend-init/v0.5-optimization-design.md`。

## Technical Context & Constitution Check

- **Runtime**: Node.js `>= 22.13` 原生 ESM `.mjs`，零外部运行时依赖
- **Constitution Check**: 单一权威源码、可移植零私有知识、三端一致、无损安全、三层质量诚实、KISS/Spec-First — **全部 PASS**。

## Project Structure

```text
skills/frontend-init/
├── package.json                                    # 0.7.0
├── CHANGELOG.md                                    # 0.7.0 条目
├── SKILL.md                                        # 更新 --workspace、--modules 与 modern-patterns-v1.md 导航
├── references/modern-patterns-v1.md                # 新增：2026 跨框架现代工程实践准则
├── assets/shared/modules/
│   ├── agents/AGENTS.md                            # 精简项目级 AI 协作与最小验证规范模板
│   ├── ci/frontend-quality.yml                     # 路径过滤 + 并发取消 + 门禁参考 CI 模板
│   ├── hooks/lefthook.yml                          # Lefthook pre-commit + commit-msg 模板
│   └── env/
│       ├── .env.example                            # 公开/私密分层环境变量契约模板
│       └── src/shared/env.ts                       # 零依赖环境变量读取校验骨架
└── scripts/
    ├── plan.mjs                                    # 新增 --workspace / --port / 端口冲突检测
    ├── create.mjs                                  # 新增 Monorepo 清理、端口写入、浮动依赖报告与根级 nextSteps
    └── enhance.mjs                                 # 新增 --modules=core,agents,ci,hooks,env 模块化补齐
```
