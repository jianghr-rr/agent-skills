# Implementation Plan: 跨框架前端工程与交付标准（004）

**Spec**: [spec.md](spec.md)  
**Design**: [web-foundation-design.md](../../docs/frontend-init/web-foundation-design.md)  
**Date**: 2026-12-19

## 交付范围（Phase 5A · `004` 定版）

本阶段在 `skills/frontend-init/` 下落地完全自包含、可脱离本仓和 OryxJS 独立评审的版本化标准资产，为 `005`（双框架创建生成器）与 `006`（存量只读审计与增量补齐）建立单一验收依据。

```text
skills/frontend-init/
├── package.json                        # 极简包清单（0.1.0，无 devDependencies）
├── SKILL.md                            # 精简入口（明确 004 已定版，005/006 待实现）
├── agents/
│   └── openai.yaml                     # Codex UI 元数据（model-invoked）
├── references/
│   ├── baseline-v1.md                  # 四层规则模型 + W01–W08 验收清单 + 通用/产品取舍表
│   ├── gates-v1.md                     # G01–G10 十大门禁（含 20+ 通过/失败样例 + 4 组反例）
│   ├── evidence-schema.md              # 规则/执行记录最小字段、5 种来源、豁免与不可豁免项
│   └── comparison-samples.md           # React SPA、Vue SPA、OryxJS 外部案例共 24 项完整对照
├── scripts/                            # 预留给 005/006 自包含 ESM .mjs
├── assets/                             # 预留给 005/006 中性模板
└── evals/                              # 不存在（遵守 ADR-0004，统一放在仓库根 evals/frontend-init/）

evals/frontend-init/
└── evals.json                          # 正例、反例、边界输入（Tier 3 评估基线）
```

## 关键约束

- 全部 `references/*.md` 保持自包含，**禁止**引用本仓或 OryxJS 的相对路径，**禁止**硬编码本机绝对路径。
- `SKILL.md` 正文遵循渐进式加载（远低于 500 行），明确区分“已定版标准（004）”与“尚未实现生成器（005/006）”。
- 所有 24 项对照记录无空白项，未观察运行结果一律标为 **未核实**，静态配置与运行证据严格分离。
- React 与 Vue 在通用基线中地位完全平等，仅在框架适配器层体现工具差异（如 `tsc` vs `vue-tsc`）。
