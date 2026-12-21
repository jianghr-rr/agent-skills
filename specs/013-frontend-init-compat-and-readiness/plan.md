# Implementation Plan: `frontend-init` 最小兼容迁移、四级跨宿主验收与新 Skill 研发就绪

**Branch**: `feat/013-frontend-init-compat-and-readiness` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/013-frontend-init-compat-and-readiness/spec.md`

## Summary

本 Feature（M6 / `013`）作为 v2 工程化升级的收官里程碑：
1. 对 `skills/frontend-init/` 执行零业务扩张的最小兼容迁移（补齐 `metadata.kind: scaffold`、明确相对 Skill 目录执行脚本、脱敏泛化 `@oryxjs/*` 公开文本残留、删除 3 个冗余 `.gitkeep`、同步三处描述）；
2. 新增 `tests/frontend-init-compat.test.ts` 验证 `frontend-init` 贯通 v2 全链路（`list`/`validate --strict`/`version-sync --check`/三端全局与项目级去重安装卸载）；
3. 诚实归档 `evals/frontend-init/reports/0.4.0-readiness.md`；
4. 交付 `docs/new-skill-playbook.md`（标准新 Skill 研发手册、质量清单与后续 `logging` 启动准备 Prompt），并更新 `README.md` 与 `docs/roadmap.md`。

## Technical Context

**Language/Version**: Markdown + TypeScript (`tests/frontend-init-compat.test.ts`), Node.js `>= 22.13`

**Primary Dependencies**: 无新增依赖；不改动 `skills/frontend-init/scripts/*.mjs` 业务逻辑

**Storage**: 纯文件系统

**Testing**: Vitest 全量回归（原有 37 用例 + 新增 `frontend-init-compat.test.ts`）+ `validate --strict` + `version-sync --check` + `check-repo-integrity.mjs` + `./specifyw integration status`

**Constraints**: 严禁扩展 `frontend-init` 业务范围；严禁新建 `skills/logging/`；严禁将未实测的真实宿主 Tier 3 标为通过；零触碰真实用户全局目录

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）：
- **I–II. 单一源码与零私有信息**：PASS（清除公开文档中的 `@oryxjs/*` 与冗余 `.gitkeep`）
- **III–IV. 三端一致与无损安全**：PASS（明确脚本相对本 Skill 目录执行；三端安装卸载全在 `os.tmpdir()` 隔离验证）
- **V. 三层质量诚实边界**：PASS（`0.4.0-readiness.md` 如实区分 L1/L2 实测通过与 L3/L4 待验证状态）
- **VI. KISS / YAGNI**：PASS（零业务扩张，不提前开发 `logging`）

**Post-Design Re-check**: PASS。

## Project Structure

```text
skills/frontend-init/
├── SKILL.md                             # 更新：增 metadata.kind: scaffold、相对 Skill 目录脚本说明、泛化私有包示例
├── package.json                         # 更新：同步 description 与 SKILL.md 一致
├── agents/openai.yaml                   # 更新：同步 short_description 与 SKILL.md 一致
├── references/baseline-v1.md            # 更新：泛化 @oryxjs/* 文本说明
└── {references,scripts,assets}/.gitkeep # 删除 3 个冗余占位文件

evals/frontend-init/
└── reports/
    └── 0.4.0-readiness.md               # 新增：四级跨宿主与三层 QA 诚实归档报告

docs/
├── new-skill-playbook.md                # 新增：新通用 Skill 标准手册、质量核对表与 logging 启动 Prompt
└── roadmap.md                           # 更新：标记 v2 里程碑 M1–M6 全部完成

README.md                                # 更新：链接 new-skill-playbook.md 与最新状态
tests/
└── frontend-init-compat.test.ts         # 新增：frontend-init v2 三端生命周期兼容性回归测试
```

## Complexity Tracking

无宪章违规项，本表留空。
