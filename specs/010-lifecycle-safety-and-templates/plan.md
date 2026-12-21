# Implementation Plan: 生命周期事务安全升级与统一 Skill 类型模板

**Branch**: `feat/010-lifecycle-safety-and-templates` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/010-lifecycle-safety-and-templates/spec.md`

## Summary

本 Feature（M3 / `010`）将单体 `src/cli/commands.ts`（690+ 行）重构拆分为职责清晰的 `src/lifecycle/` 模块群（保留 `src/cli/commands.ts` 为向后兼容导出门面），并交付三项核心安全与工程能力：
1. **三阶段原子安装**：安装前静态校验（`--skip-validate` 可跳过）→ 全目标只读预检（默认整组冲突拒写，`--partial` 显式放行）→ 事务写入（失败自动逆序回滚本批次新建链接，Windows 使用 `"junction"`）；
2. **类型化无污染脚手架**：`create --kind <guidance|audit|scaffold|automation>`，写入 `metadata.kind`，`yaml.stringify()` 生成 `agents/openai.yaml`，彻底移除冗余 `.gitkeep`，`list` 返回 `kind`；
3. **跨宿主遮蔽诊断与退出码**：`doctor` 检出 Antigravity（`~/.gemini/config/skills/`）对 `agents`（`~/.agents/skills/`）的真实遮蔽（排除同源桥接软链），输出 `hasIssues` 并支持 `--fail-on-issues` 非零退出码；同步升级 `docs/skill-authoring.md`。

## Technical Context

**Language/Version**: TypeScript `^7.0.2` (ES2023 / NodeNext ESM), Node.js `>= 22.13`

**Primary Dependencies**: `zod ^4.6.7`, `yaml ^2.9.1`, Node.js built-ins（无新增外部依赖）

**Storage**: 纯文件系统（无状态 `lstat + readlink + realpath`）

**Testing**: Vitest `^5.1.1`（隔离 `os.tmpdir()` 沙箱，支持注入 `symlinkFn` 与 `platform` 确定性测试回滚与 Windows junction 分支）

**Target Platform**: macOS / Linux（实测）+ Windows `junction` 逻辑抽象（单测覆盖，未在真实 Windows 实测）

**Project Type**: CLI & library (`src/` → `dist/`)

**Performance Goals**: 全量单测与构建保持在 2 秒内

**Constraints**: 保留 `src/cli/commands.ts` 全部原有导出符号向后兼容；回滚绝不触碰已存在的 `already-linked` 或外部资产；不触碰真实 `HOME`

**Scale/Scope**: 新增 `src/lifecycle/` 7 个聚焦子模块，瘦身 `src/cli/commands.ts`，更新 `src/cli/main.ts`、`src/schemas/skill.ts`、`src/index.ts`、`docs/skill-authoring.md`、`docs/roadmap.md`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）核验：
- **I. 单一权威源码与清晰边界**：PASS（仅操作 `skills/`，脚手架生成的自包含模板不含仓根依赖）
- **II. 可移植、自包含、依赖解耦**：PASS（`scaffold`/`automation` 模板脚本仅依赖 `node:*` 且无 `.gitkeep` 垃圾文件）
- **III. 规范兼容与三端一致**：PASS（`SKILL.md` 模板三端中立，`metadata.kind` 经 Zod 校验）
- **IV. 无损生命周期与安全底线**：PASS（通过 `checklists/lifecycle-safety.md` 12/12 项审查；两阶段预检与严格范围回滚）
- **V. 三层质量保障严禁混淆**：PASS（Windows junction 明确区分单测覆盖与真实 Windows 未实测）
- **VI. KISS、DRY、YAGNI 与规格一致性**：PASS（拆分聚焦、不引入状态机框架，同步更新 `docs/skill-authoring.md`）

**Post-Design Re-check**: PASS。

## Project Structure

### Documentation (this feature)

```text
specs/010-lifecycle-safety-and-templates/
├── checklists/
│   ├── requirements.md          # 16/16 已通过
│   └── lifecycle-safety.md      # 12/12 安全核对已通过
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/
│   └── lifecycle-contract.md
├── quickstart.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── index.ts                     # 增导出 SKILL_KINDS / SkillKind
├── schemas/
│   └── skill.ts                 # 增 SKILL_KINDS / skillKindSchema，校验 metadata.kind
├── lifecycle/
│   ├── options.ts               # 目标/作用域/类型解析、管理仓守卫与 Skill 列表解析
│   ├── create.ts                # 按 kind 创建无 .gitkeep 骨架，yaml.stringify 生成 openai.yaml
│   ├── list.ts                  # 返回 kind + version + invocation + target 状态
│   ├── install.ts               # 三阶段事务安装（预检校验 + 全量冲突预检 + 自动回滚 + 平台链接类型）
│   ├── uninstall.ts             # 受管归属卸载与失效受管清理
│   ├── doctor.ts                # 跨宿主巡检 + Antigravity 遮蔽检测 + hasIssues
│   └── validate.ts              # 校验入口封装
└── cli/
    ├── commands.ts              # 薄向后兼容导出门面（re-export src/lifecycle/*）
    └── main.ts                  # 增 --kind / --skip-validate / --partial / --fail-on-issues
```

## Complexity Tracking

无宪章违规项，本表留空。
