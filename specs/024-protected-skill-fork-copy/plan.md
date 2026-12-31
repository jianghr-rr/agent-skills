# Implementation Plan: 受保护工具技能另存为二改副本（Protected Skill Fork Copy）

**Branch**: `024-protected-skill-fork-copy` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/024-protected-skill-fork-copy/spec.md`

## Summary

在严格守住 `speckit-*` 原目录只读不动、禁止原地纳管（`Adopt`）、禁止外部删除及禁止以 `speckit-*` 名称入库的前提下，扩展现有外部副本导入引擎（`importExternalCopy`）、CLI `external import` 命令与桌面端外部技能面板（`ExternalInstallationsPanel`），允许用户将受保护项目工具技能（如 `.agents/skills/speckit-plan`）强制重命名为非 `speckit-*` 的新技能名后，另存为个人技能库中可自由编辑的“我的修改版（`adapted`）”二改副本，并自动同步重写副本 `SKILL.md` 的 `name` 字段。

## Technical Context

**Language/Version**: TypeScript 5.x（`strict: true`, ESM）+ Node.js `>= 22.13`  
**Primary Dependencies**: `@skill-studio/shared`（Zod 契约）、`@skill-studio/engine`（核心引擎）、`@skill-studio/cli`、Electron + React 19（`@skill-studio/desktop`）  
**Storage**: L1 用户资产库明文清单与源码目录（`library-assets.json` + `skills/`）+ L3 `node:sqlite` 本地个人数据（复用既有结构，无 Schema 变更）  
**Testing**: Vitest（隔离临时沙箱单测与 CLI 集成测试）+ Biome + `tsc --noEmit`  
**Target Platform**: macOS 桌面应用（Electron）+ macOS/Linux CLI  
**Project Type**: Monorepo workspace（`packages/shared`, `packages/engine`, `packages/cli`, `apps/desktop`）  
**Performance Goals**: 单次副本派生（含目录体检与复制）< 300ms  
**Constraints**: 本地优先、零云依赖、零脚本执行、原目录 100% 只读零污染、严格隔离测试沙箱  
**Scale/Scope**: 复用现有 `external:importCopy` 契约与 3 处核心文件增量改动，最小侵入

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **原则 I（软件与资产分离 & `speckit-*` 隔离）**：✅ 通过。原 `.agents/skills/speckit-*` 与 `.claude/skills/speckit-*` 保持 100% 只读不动；强制禁止以 `speckit-*` 名称入库，派生副本以新名称落盘至用户独立个人资产库。
- **原则 II（可移植自包含 & 零脚本执行）**：✅ 通过。副本复制使用 `copyDirectorySafeSync`（拒绝越界软链）并自动重写 `SKILL.md` 的 `name` 字段，导出后完全脱离原项目与管理软件独立可用；全程不执行任何第三方脚本。
- **原则 III（规范兼容 & 三端一致）**：✅ 通过。目标新名称经 `SkillNameSchema` 严格校验（1–64 位 `[a-z0-9-]`），兼容 Codex / Claude Code / Antigravity。
- **原则 IV（无损生命周期 & 受控接管红线）**：✅ 通过。`Adopt` 与外部删除对 `speckit-*` 继续硬拦截；仅在用户显式输入新名称确认后执行只读副本复制；所有自动化测试在隔离临时 `HOME` 沙箱执行。
- **原则 V（分层质量保障）**：✅ 通过。覆盖引擎单测、CLI 集成测试、Biome、`tsc` 与桌面端构建。
- **原则 VI（双入口统一引擎 & 克制演进）**：✅ 通过。桌面端与 CLI 共享 `importExternalCopy` 单一实现，不新增冗余 IPC 通道与冗余数据库表。

**Post-Design Re-Check**: Phase 1 设计全部符合宪章 v2.0.0，无任何违规项。

## Project Structure

### Documentation (this feature)

```text
specs/024-protected-skill-fork-copy/
├── spec.md                            # Feature 规格说明
├── checklists/
│   └── requirements.md                # 规格质量检查清单
├── plan.md                            # 本文件（实现计划）
├── research.md                        # Phase 0 技术调研
├── data-model.md                      # Phase 1 数据模型与状态转换
├── quickstart.md                      # Phase 1 验证指南
├── contracts/
│   └── protected-fork-copy.md         # Phase 1 引擎/IPC/CLI/UI 契约
└── tasks.md                           # Phase 2 任务清单（由 /speckit-tasks 生成）
```

### Source Code (repository root)

```text
packages/
├── engine/src/external/
│   ├── provenance-analyzer.ts         # 导出受保护类型细分判定辅助函数（speckit-* vs 系统路径）
│   └── import-adopt-service.ts        # 扩展 importExternalCopy 支持受保护工具强制改名二改副本
└── cli/src/commands/
    └── external.ts                    # 补齐 external import --acknowledge-security-risks 与说明

apps/desktop/src/renderer/components/
└── ExternalAdoptModal.tsx             # 为受保护 speckit-* 渲染「另存为二改副本...」按钮与改名弹窗

tests/
├── studio-engine/
│   └── us5-external-import-adopt.test.ts  # 新增受保护工具强制改名派生与拦截单测
└── studio-cli/
    └── cli-parity-and-errors.test.ts      # 新增 CLI external import --name 对齐测试
```

**Structure Decision**: 复用现有 monorepo 四包结构与既有 `external:importCopy` 契约，在引擎层集中收口命名与受保护目标校验，桌面端与 CLI 仅做薄交互封装，避免逻辑分叉。

## Complexity Tracking

无宪章违规项，无需额外复杂度豁免。
