# Implementation Plan: Skill Studio — 本地优先的个人 Agent Skill 资产管理平台

**Branch**: `feat/021-skill-studio` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/021-skill-studio/spec.md` (derived from [docs/skill-studio/PRD.md](../../docs/skill-studio/PRD.md))

## Summary

构建本地优先、零云账户、首期零 AI 模型依赖的个人 Agent Skill 资产管理平台 **Skill Studio**（macOS 首发独立桌面应用 + macOS/Linux 兼容 CLI）。架构上采用 **Electron（Node.js `>= 22.13` 主进程）+ React 19 + TypeScript** 与 **`@skill-studio/cli`** 进程内共享纯 Node.js 核心管理引擎 **`@skill-studio/engine`**，通过四层物理隔离存储（Git 友好的纯文本用户资产库 L1、不可变快照与原子指针的应用受管存储 L2、基于 Node 22 内置 `node:sqlite` 的本地个人知识与多库状态库 L3、现场 `lstat/readlink/realpath` 宿主核验与零凭据离线备份包 L4）支撑独立资产 ID 同名并存、三端宿主（OpenAI Codex / Anthropic Claude Code / Google Antigravity）精细启停与共享目录联动、单资产子路径粒度更新与四级策略、开发态与稳定快照零漂移隔离、外部存量可信度核验与可回滚接管、两层 DAG 组合工作流双模式创作及可选受控 Git 同步，并按 `P1 → P2 → P3` 三个可独立验收里程碑在同仓物理隔离工作区中渐进交付。

## Technical Context

**Language/Version**: TypeScript `^7.0.2` (strict ESM), Node.js `>= 22.13`（CLI 与 Electron 主进程统一运行时）

**Primary Dependencies**:
- 共享契约与引擎（`packages/shared`、`packages/engine`）：`zod ^4.6.7`、`yaml ^2.9.1`、ULID 生成器、Node.js 内置模块（`node:fs`、`node:path`、`node:sqlite`、`node:crypto`、`node:child_process` `execFile`、`node:zlib`）
- 命令行（`packages/cli`）：Node.js 内置 `node:util` `parseArgs` + `@skill-studio/engine`
- 桌面应用（`apps/desktop`）：`electron`（内置 Node `>= 22.14`）、`electron-vite`、`electron-builder`（macOS `.app` / `.dmg`）、`react ^19`、`react-dom ^19`

**Storage**: 四层解耦存储——(L1) 用户资产库纯文本 JSON 清单与标准 `SKILL.md` 目录；(L2) `$SKILL_STUDIO_APPDATA_DIR/managed-store/` 不可变版本/快照目录与原子软链指针；(L3) `$SKILL_STUDIO_APPDATA_DIR/state/personal.sqlite`（Node 内置 `node:sqlite` WAL 模式）；(L4) 宿主现场符号链接 + `.skillstudio-backup.tar.gz` 无凭据校验归档包

**Testing**: Vitest `^5.1.1`（引擎单元、跨入口一致性与隔离文件系统集成测试）+ Playwright Electron（`_electron.launch` 桌面界面与文件系统端到端验收 `E2E-01`～`E2E-11`），100% 运行于 `os.tmpdir()` 隔离沙箱

**Target Platform**: 桌面应用首期支持并验收 **macOS**；核心管理引擎与 CLI 同时兼容 **macOS 与 Linux**（Windows 桌面打包与目录联接留待后续扩展）

**Project Type**: Monorepo (`desktop-app` + `cli` + `shared-engine`，过渡期与存量 `skills/*` 物理隔离共存)

**Performance Goals**: 百至千级本地 Skill 资产规模下，本地全文检索与宿主只读扫描 `< 500ms`，桌面应用冷启动可交互 `< 2s`，运行期异步更新检查零主界面阻塞且退出应用后零后台驻留进程

**Constraints**: 首期零云端账户、零自建云同步、零 AI/LLM/Embedding 服务接入；不注册开机自启守护进程；所有外部命令强制使用 `execFile` 参数数组（严禁 `shell: true`）；任何配置、资产库与备份包零凭据落盘；过渡期严禁破坏现有 `skills/*` 门禁与开发者真实全局宿主目录

**Scale/Scope**: 覆盖 8 个独立优先级用户故事（`US-01`～`US-27` / `AC-01`～`AC-27` / `E2E-01`～`E2E-11`），划分为 4 个新增工程包（`packages/shared`、`packages/engine`、`packages/cli`、`apps/desktop`）、3 份新增配套 ADR（`ADR-0009`～`ADR-0011`）及 `P1`（核心闭环 MVP）→ `P2`（快照/接管/诊断备份底座）→ `P3`（可视化两层工作流/双模式与 Git 助手）三阶段交付

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

对照 `.specify/memory/constitution.md`（**v2.0.0**, 2026-12-30）逐条核验：

| 宪章核心原则与治理条款 | Pre-Research 检查 | Post-Design 复核 | 核验依据 |
| --- | --- | --- | --- |
| **I. 软件与资产分离、独立身份与四层数据归属** | PASS | PASS | `packages/*`、`apps/desktop` 与过渡期 `skills/*` 物理隔离共存；采用 `ast_<ulid>` 独立主键支持同名多资产（首个标准扁平 `skills/<name>`、变体 `variants/<assetId>/<name>`）；L1–L4 四层物理分治且严禁纳管/接管 `.agents/skills/speckit-*` 与 `.claude/skills/speckit-*` |
| **II. 可移植自包含、依赖解耦与第三方原版只读边界** | PASS | PASS | 编译导出的标准 Skill 与组合工作流零 `@skill-studio/*` 运行时依赖；`workflow.spec.json` 可移植依赖槽位与 L3 `workflow_bindings` 本机 `assetId` 绑定分离，强制 `compositeLayer <= 2` 与 DAG 环检测；第三方原版只读存放于 L2 且拉取/更新/恢复全程零脚本执行 |
| **III. 规范兼容、三端一致与未核实能力诚实标注** | PASS | PASS | 继承三端 `HostAdapter`（Codex / Claude Code / Google Antigravity + 共享 `agents`），物理路径去重并在预览中强制展示联动宿主；宿主实际加载与调用统计缺乏实证时显式建模为 `"unknown"` |
| **IV. 无损生命周期、显式变更与受控接管安全底线** | PASS | PASS | 扫描、诊断与 `plan*` / `--dry-run` 严格零写入；区分受管同名显式确认一步切换与未接管外部资产严禁启用直覆；`Adopt` 具备黑名单阻断、迁移计划确认与 `staging/adopt-rollback` 100% 异常还原；复用系统 Git/SSH/`gh` + 系统钥匙串，备份包导出强制剥离与扫描凭据；`execFile` 禁用 `shell: true` |
| **V. 分层质量保障、外部验收边界与真实环境零污染** | PASS | PASS | Tier 1（Vitest 确定性规则与跨入口一致性）、Tier 2（导出包隔离独立校验）、Tier 3（组合工作流停止条件评估）与桌面 Playwright Electron + 真实宿主验证分层清晰；全部自动化测试强制注入临时 `SKILL_STUDIO_HOME_DIR` 与 `SKILL_STUDIO_APPDATA_DIR` |
| **VI. 本地优先、双入口统一引擎与克制演进** | PASS | PASS | 无云无 AI 独立闭环；CLI 与 Electron 主进程进程内直调 `@skill-studio/engine`；采用 Node 22 内置 `node:sqlite` 与原生 `pnpm` 工作区，避免 `better-sqlite3` 原生重编译与 Turborepo 额外复杂度 |
| **Governance · 配套 ADR 与存量迁移门禁** | PASS | PASS | 规划在 M1 落地 `ADR-0009`～`ADR-0011` 声明对 `ADR-0001`～`ADR-0003` 的继承与局部替代（保留旧 ADR 原文）；P1/P2 验收通过并经用户确认迁移清单前保持存量 `skills/*` 与 `pnpm verify` 原样运行 |

**Gate Evaluation**: **PASS（零违规项）**。

## Project Structure

### Documentation (this feature)

```text
specs/021-skill-studio/
├── checklists/
│   └── requirements.md                       # 需求质量检查清单（16/16 已通过）
├── spec.md                                   # 功能需求规格书（含 5 项深度澄清决策）
├── plan.md                                   # 本技术实施计划
├── research.md                               # Phase 0 技术选型、存储与安全协议调研结论
├── data-model.md                             # Phase 1 四层领域实体、校验规则与状态机
├── quickstart.md                             # Phase 1 隔离沙箱端到端验收运行指南
├── contracts/
│   ├── cli-contract.md                       # skill-studio CLI 子命令、JSON 信封与退出码契约
│   ├── desktop-ipc-and-ui-contract.md        # Electron 类型化 IPC 通道与八大视图可观察契约
│   └── storage-and-backup-formats.md         # L1 可移植清单与无凭据离线备份包格式契约
└── tasks.md                                  # Phase 2 任务拆解（由 /speckit-tasks 生成）
```

### Source Code (repository root)

```text
packages/
├── shared/                                   # @skill-studio/shared：跨端零副作用类型与 Zod 契约
│   ├── package.json
│   └── src/
│       ├── ids.ts                            # ast_ / lib_ / src_ / snap_ / lck_ ULID 工具
│       ├── schemas/                          # Library / Asset / Source / Lock / Workflow / Backup / IPC Schemas
│       └── errors.ts                         # 结构化错误码与退出码映射
├── engine/                                   # @skill-studio/engine：统一 Node.js 核心管理引擎
│   ├── package.json
│   └── src/
│       ├── context.ts                        # StudioEngineContext 装配与沙箱环境解析
│       ├── lib/                              # 安全 execFile、防越界原子文件/软链、treeSha256 与写互斥锁
│       ├── hosts/                            # 三端宿主与共享目录适配、遮蔽判定、多库归属解析
│       ├── storage/                          # L1 文件清单读写、L2 不可变快照/原子指针、L3 node:sqlite 仓储
│       ├── sources/                          # GitHub 子目录树比对、本地目录源、系统 Git/Keychain 零落盘认证
│       ├── lifecycle/                        # 收藏、启停预览与受管同名原子切换、四级更新策略、批量更新、回退
│       ├── authoring/                        # 自研开发态/稳定快照发布、只读保护、派生改编副本
│       ├── external/                         # 外部来源可信度分级、无损导入、带回滚显式接管（Adopt）
│       ├── workflows/                        # 两层 DAG 校验、本机资产绑定、可视化编译与外部修改冲突检测（P3）
│       ├── diagnostics/                      # 六类只读健康检查（Doctor）
│       ├── backup/                           # 无凭据扫描打包、SHA-256 完整性核验与离线全量/单项恢复
│       └── git/                              # 可选受控 Git 状态/差异/勾选提交/同步与冲突停机助手（P3）
└── cli/                                      # @skill-studio/cli：命令行入口（skill-studio）
    ├── package.json
    └── src/
        ├── bin.ts
        ├── runner.ts                         # CLI 参数分发与确定性退出码处理器
        ├── commands/                         # library / scan / asset / source / collect / enablement / update / rollback / snapshot / external / doctor / backup / workflow / git / cutover-plan
        └── formatters/                       # 人类可读表格摘要与稳定 --json 信封输出（output.ts）

playwright.electron.config.ts                 # Playwright Electron 隔离沙箱端到端配置

apps/
└── desktop/                                  # @skill-studio/desktop：Electron + React 19 桌面应用（macOS 首发）
    ├── package.json
    ├── electron.vite.config.ts
    ├── electron-builder.yml
    └── src/
        ├── main/                             # Electron 主进程：装配 @skill-studio/engine、IPC 路由、运行期异步检查调度、Keychain/对话框
        ├── preload/                          # contextBridge 类型化安全桥接（window.skillStudio）
        └── renderer/                         # React 19 前端界面
            ├── views/                        # Overview / Library / Sources / Workflows / Updates / Agents / Doctor / Settings
            ├── components/                   # 启停冲突预览弹窗、文件差异查看器、Markdown 编辑预览、阶段拖拽编排器
            └── state/                        # IPC 查询缓存与变更后同步刷新控制

docs/adr/
├── 0009-library-separation-and-four-layer-storage.md
├── 0010-expanded-managed-targets-and-safe-adoption.md
└── 0011-shared-node-engine-for-electron-and-cli.md

tests/
├── helpers/
│   └── studio-sandbox.ts                     # 临时 HOME / APPDATA / 内存钥匙串隔离夹具与防真实环境触碰断言
├── studio-engine/                            # Tier 1：引擎四层存储、千级性能基准、四级策略、快照、接管回滚、两层 DAG 与备份隔离测试
├── studio-cli/                               # Tier 1：CLI 子命令、--dry-run 零写入、退出码与桌面/CLI 跨入口一致性测试
├── studio-export/                            # Tier 2：导出标准 Skill 与编译工作流脱离管理端独立可用性验证
└── studio-e2e/                               # 桌面端到端：Playwright Electron 覆盖 E2E-01 ～ E2E-11（隔离沙箱）

# 过渡期原样保留（P1/P2 验收通过并经用户确认迁移清单后再执行无损拆仓收口，见 FR-026）：
skills/                                       # 存量通用产品（frontend-init, logging, brainstorming, grill-with-docs, to-prd）
src/                                          # 存量单仓校验与维护 CLI（继续支撑 pnpm verify 零回归）
evals/                                        # 模型行为与工作流停止条件评估集
```

**Structure Decision**: 采用原生 `pnpm-workspace.yaml` 多包架构（`packages/shared`、`packages/engine`、`packages/cli`、`apps/desktop` + 过渡期 `skills/*`），严格遵循 `packages/shared <- packages/engine <- {packages/cli, apps/desktop}` 单向依赖拓扑：核心规则只在 `@skill-studio/engine` 实现一次，从根源上杜绝桌面端与 CLI 行为分叉，同时确保过渡期内现有 `src/` + `skills/*` 校验体系不受干扰。

## Milestone Delivery Architecture (`FR-025`)

后续 `/speckit-tasks` 任务拆解严格遵循以下三个可独立构建、独立测试、独立演示的里程碑顺序：

1. **Milestone 1（P1 · 核心资产管理闭环 MVP，覆盖 Story 1～3）**
   - 落地配套 `ADR-0009`～`ADR-0011` 与 `packages/shared`、`packages/engine`（L1–L3 基础存储、多库切换与单活动库上下文、三端只读扫描、中文元数据检索与回顾归档、GitHub 子目录树比对与系统认证/钥匙串读取、来源关注与按需收藏、多宿主启停预览/共享目录去重/受管同名一步切换、四级更新策略与单资产回退）。
   - 落地 `packages/cli` 核心子集与 `apps/desktop` 基础壳层（`Overview`、`Library`、`Sources`、`Agents`、`Updates`、`Settings` 基础页），跑通 `E2E-01`、`E2E-02`、`E2E-03`、`E2E-07`、`E2E-10`。
2. **Milestone 2（P2 · 自研双态、存量纳管与离线安全底座，覆盖 Story 4～6）**
   - 扩展 `@skill-studio/engine`、CLI 与桌面端支持自研/改编开发态与稳定快照发布回退、内置文件浏览与 Markdown 编辑/只读保护/外部编辑器调用、外部安装三档来源可信度核验与无损导入/可回滚显式接管（`Adopt`）、六类只读健康检查（`Doctor`）及零凭据离线完整备份导出与恢复。
   - 跑通 `E2E-04`、`E2E-05`、`E2E-08`、`E2E-09` 及 macOS `.app`/`.dmg` 独立打包验证（具备触发 `FR-026` 存量资产无损迁出条件）。
3. **Milestone 3（P3 · 可视化工作流编排与 Git 同步增强，覆盖 Story 7～8）**
   - 落地两层组合工作流 DAG 校验、可移植依赖槽位与本机 `assetId` 显式绑定、`workflow.spec.json` 可视化拖拽编排与标准 `SKILL.md` 编译（含外部手改 SHA-256 冲突暂停保护）、底层更新影响分析，以及可选受控 Git 同步助手（勾选文件提交/拉取/推送与合并冲突停机）。
   - 跑通 `E2E-06`、`E2E-11` 及 Tier 2 导出工作流独立可用性验证。

## Complexity Tracking

无宪章违规项，本表无需豁免登记。
