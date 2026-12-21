# Implementation Plan: frontend-init 双框架工程创建与持续门禁（005）

**Spec**: [spec.md](spec.md)  
**Design**: [web-init-design.md](../../docs/frontend-init/web-init-design.md)  
**Precondition**: [004-frontend-init-foundation](../004-frontend-init-foundation/spec.md)（v1.0.0 标准已定版）  
**Date**: 2026-12-21

## 目录与职责设计

```text
skills/frontend-init/
├── package.json                        # 0.2.0，private: true，零 devDependencies
├── SKILL.md                            # 精简编排入口（004 + 005 已实现，006 待实现）
├── agents/openai.yaml                  # Codex 元数据（model-invoked）
├── references/                         # 004 标准引用（不变）
├── scripts/                            # 自包含零依赖 ESM .mjs（仅 node:* 内置模块）
│   ├── plan.mjs                        # 输入校验、框架/预设兼容判定、结构化创建计划
│   └── create.mjs                      # 并发锁、独占暂存、参数数组调用上游 CLI、模板叠层、清单与报告
├── adapters/
│   ├── registry.json                   # 适配器注册表、锁定上游 CLI 版本与兼容矩阵
│   ├── react-vite/
│   │   ├── adapter.json
│   │   └── template/                   # React SPA 叠层（TSX + React Router + 主题 + 错误边界 + 测试）
│   ├── vue-vite/
│   │   ├── adapter.json
│   │   └── template/                   # Vue SPA 叠层（SFC .vue + Vue Router + 主题 + 错误处理 + 测试）
│   └── react-start/
│       ├── adapter.json
│       └── template/                   # 可选 React 服务端契约叠层（/api/v1/ping、/health、/info、/metrics）
└── assets/shared/                      # 跨框架中性资源与脱离 Skill 可独立运行的工程脚本
    ├── engineering/policy.json         # 默认门禁预算（JS <= 250 KiB gzip / CSS <= 60 KiB gzip）与规则阈值
    ├── scripts/check-boundaries.mjs    # G02 依赖方向、跨功能深引、循环与客户端->服务端边界检查（支持 TS/TSX/Vue）
    ├── scripts/check-dist.mjs          # G06 构建产物预算、公开 .map 阻断、敏感哨兵扫描与 SHA-256 制品清单
    ├── scripts/release-rehearse.mjs    # G08–G10 本地 A -> B -> A 无重建回滚演练与摘要校验
    ├── src/shared/theme.css            # 中性语义 CSS 变量（无品牌依赖）
    ├── src/shared/request.ts           # 框架无关请求层（超时、Abort 取消、竞态保护、错误分类）
    └── src/shared/sample-data.ts       # 本地示例契约与校验逻辑（明确标注“本地示例”）
```

## 三步收口与诚实状态分级

| 步骤 | 交付 | 自动化验证层级 |
| --- | --- | --- |
| **A · 契约与创建核心** | `adapters/registry.json`、`plan.mjs`、`create.mjs`、三套适配器叠层、`assets/shared/`、G02 边界检查 | Tier 1（Vitest 离线 `--skip-upstream` 全流程 + 边界违规正/反例） |
| **B · 构建预算与交付检查** | `check-dist.mjs`、预算策略 `engineering/policy.json`、生成项目 CI 参考工作流 | Tier 1（超预算 / 公开 `.map` / 哨兵泄漏阻断测试） |
| **C · 本地恢复演练** | `release-rehearse.mjs`（两版隔离产物 `A → B → A` + 摘要防篡改） | Tier 1（摘要篡改拒绝 + 恢复耗时与产物一致性测试） |
| **Tier 2 · 真实上游脚手架验证** | 在隔离临时目录以真实上游 CLI 创建 React/Vue，移除 Skill 后安装、验证与构建 | 独立于 Tier 1，实测通过项与未执行项分别如实记录 |

## 关键安全与可移植性约束

- 所有脚本仅使用 `node:*` 内置模块，零第三方依赖、零 `tsx`、零 `shell: true`、零绝对路径。
- 创建目标必须位于 `--allowed-root`（默认当前工作目录）内，拒绝符号链接、路径越界、非空目录及并发写入（`wx` 锁文件）。
- 未明确框架或请求不兼容组合（如 `vue + web`）时在写入前中止并退出非零，零文件写入。
- 重跑完全一致且未修改的已生成目标返回 `noop-identical`，不覆盖用户内容。
