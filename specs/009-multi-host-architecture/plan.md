# Implementation Plan: 多宿主基础架构与 Google Antigravity 集成

**Branch**: `feat/009-multi-host-architecture` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/009-multi-host-architecture/spec.md`

## Summary

本 Feature（M2 / `009`）在不破坏任何现有双端默认行为的前提下，落地三端多宿主基础架构：
1. 抽出唯一 Skill 发现入口 `src/core/discovery.ts`，消除 `src/cli/commands.ts` 与 `src/validators/skill-validator.ts` 的重复逻辑；
2. 新建极简声明式宿主适配层 `src/hosts/types.ts` 与 `src/hosts/registry.ts`，统一管理 `codex`、`claude`、`antigravity`、`agents` 四个目标的全局/项目路径映射、能力声明与物理路径去重；
3. 升级 CLI（`src/cli/main.ts`、`src/cli/commands.ts`、`src/lib/paths.ts`、`src/schemas/skill.ts`、`src/index.ts`），支持 `--target antigravity`、`--all-targets`、`--scope global|project`、`--project <dir>` 及禁止向管理仓自身执行项目级安装的安全边界；
4. 在临时隔离 `HOME` 与临时 `projectDir` 中补齐完整 Vitest 测试，并更新 `docs/host-compatibility.md`、`README.md`、`docs/roadmap.md`。

## Technical Context

**Language/Version**: TypeScript `^7.0.2` (ES2023 / NodeNext ESM), Node.js `>= 22.13`

**Primary Dependencies**: `zod ^4.6.7`, `yaml ^2.9.1`, Node.js built-ins (`node:fs`, `node:path`, `node:os`, `node:util`) — 无新增外部依赖

**Storage**: 纯文件系统（无状态 `lstat + readlink + realpath` 软链接归属判定）

**Testing**: Vitest `^5.1.1`（`tests/hosts.test.ts`、`tests/lifecycle.test.ts`、`tests/smoke.test.ts`），全部运行在 `os.tmpdir()` 隔离环境

**Target Platform**: macOS / Linux（Windows 路径兼容留由 M3 补强 `junction` 分支）

**Project Type**: CLI & library (`src/` 编译输出至 `dist/`)

**Performance Goals**: 单次全量测试与验证套件保持在 2 秒内完成

**Constraints**: 严格保持 `DEFAULT_INSTALL_TARGETS = ["codex", "claude"]` 与既有 API/CLI 参数向后兼容；严禁触碰真实 `~/.codex/`、`~/.claude/`、`~/.agents/`、`~/.gemini/config/`；拒绝过度插件抽象（遵循 KISS 与 ADR-0005）

**Scale/Scope**: 新增 3 个源码模块（`src/core/discovery.ts`、`src/hosts/types.ts`、`src/hosts/registry.ts`）、更新 5 个现有源码文件、新增 1 个测试文件并扩展现有测试、同步更新 3 份文档

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）逐条核验：

| 宪章原则 | 检查结果 | 核验依据 |
| --- | --- | --- |
| **I. 单一权威源码与清晰边界** | PASS | 全部 Skill 仍唯一源自 `skills/<name>/`；显式禁止 `--scope project` 安装到管理仓根目录，保护 `.agents/skills/speckit-*` 不被污染 |
| **II. 可移植、自包含、依赖解耦** | PASS | 零新增运行时依赖；不改动任何 `skills/` 内容 |
| **III. 规范兼容与三端一致** | PASS | 正式支持 Codex、Claude Code、Google Antigravity 三个一等宿主，严格区分 Antigravity（`~/.gemini/config/skills/`）与 Gemini CLI 及跨工具 `agents`（`~/.agents/skills/`） |
| **IV. 无损生命周期与安全底线** | PASS | 复用无状态 `lstat + readlink + realpath` 归属判定与冲突拒写；所有测试运行于 `os.tmpdir()` 隔离目录，零触碰真实用户全局目录 |
| **V. 三层质量保障严禁混淆** | PASS | 仅将已实证的 Antigravity 目录软链标为“实际验证通过”，未实测的 `disable-model-invocation` 仍诚实保留“尚未确认” |
| **VI. KISS、DRY、YAGNI 与规格一致性** | PASS | 极简声明式 `HostAdapter` 注册表（无插件加载框架）；消除重复 `listSkillDirNames`；不越界提前实现 M3/M4 内容 |

**Post-Design Re-check**: PASS（零违规项）。

## Project Structure

### Documentation (this feature)

```text
specs/009-multi-host-architecture/
├── checklists/
│   └── requirements.md          # 需求质量清单（16/16 已通过）
├── spec.md                      # 需求规格
├── plan.md                      # 本技术计划
├── research.md                  # Antigravity 实证与去重/兼容设计决策
├── data-model.md                # HostAdapter / ResolvedTargetDirectory / InstallScope 模型
├── contracts/
│   └── cli-host-contract.md     # CLI 参数与选项契约
├── quickstart.md                # 验收步骤
└── tasks.md                     # 由 speckit-tasks 生成
```

### Source Code (repository root)

```text
src/
├── index.ts                     # 扩展：PRIMARY_HOST_TARGETS / OPTIONAL_INSTALL_TARGETS / InstallScope + 导出 hosts
├── core/
│   └── discovery.ts             # 新增：唯一 listSkillDirNames() 实现
├── hosts/
│   ├── types.ts                 # 新增：HostId / InstallScope / HostCapabilities / HostAdapter / ResolvedTargetDirectory
│   └── registry.ts              # 新增：4 宿主声明式注册表 + resolveTargetDir + resolveUniqueTargetDirs
├── lib/
│   └── paths.ts                 # 扩展：RepoContext 增 projectDir；getTargetDir 委托 hosts/registry（保持旧签名兼容）
├── schemas/
│   └── skill.ts                 # 扩展：installTargetSchema 含 antigravity；新增 installScopeSchema
├── cli/
│   ├── commands.ts              # 扩展：使用 discovery + hosts/registry；支持 scope/project/allTargets/去重/管理仓拦截
│   └── main.ts                  # 扩展：解析 --all-targets、--scope、--project 及互斥检查
└── validators/
    └── skill-validator.ts       # 重构：复用 src/core/discovery.ts 的 listSkillDirNames()

tests/
├── hosts.test.ts                # 新增：宿主注册表、能力、路径解析、去重与边界拦截单测
├── lifecycle.test.ts            # 扩展：antigravity 全局、--all-targets、--scope project 与去重集成测试
└── smoke.test.ts                # 核验：默认目标向后兼容与新增目标导出
```

**Structure Decision**: 延续现有 `src/` 轻量目录结构，仅新增 `src/core/discovery.ts` 与 `src/hosts/`，将大型 `commands.ts` 拆分留给 M3（Feature `010`），确保本次 diff 高度聚焦且风险最小。

## Complexity Tracking

无宪章违规项，本表留空。
