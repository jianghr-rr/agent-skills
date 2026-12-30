# Implementation Plan: Skill Studio 核心基础管理模块完善与通俗化体验升级

**Branch**: `feat/021-skill-studio` (`specs/023-studio-foundations-v2`) | **Date**: 2026-12-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/023-studio-foundations-v2/spec.md` & approved PRD [foundations-v2-prd.md](../../docs/skill-studio/foundations-v2-prd.md)

## Summary

在 Skill Studio 首期四层存储引擎（`021`）与 Antigravity 风格深色分栏桌面工作台（`022`）的基础上，围绕日常高频“管好、用好个人技能”补齐五大基础模块并彻底去术语化：(1) 在 `@skill-studio/engine` 内聚**双轨三档安全与质量体检引擎**（`fatal` 硬阻断、`security` 自研阻断/外部默认拦截且须风险确认后只读挂红标、`compat` 温和提示）；(2) 在 L1 用户技能库新增便携式**常用组合（`presets.json`）**增量套用/批量关闭，并在详情卡与工具矩阵实现**原位智能分级开关**、工具安装检测提示与顶层零散非技能文件过滤；(3) 升级**技能结构化说明书概览卡、完整 Markdown 渲染器（表格/代码块/章节大纲）、3 类中文起手模板与草稿文件树文本 CRUD**；(4) 基于纯 Node `node:zlib` 实现**去隐私 `.zip` 分享导出**与安全只入库的 **`.zip` / `skills-lock.json` 导入**，并在引擎内置配套**“技能管家（`skill-studio-assistant`）”**自管理技能与 Tier 2/3 校验基线；(5) 全桌面端 8 个视图、弹窗与 CLI 默认输出改写为**通俗自然中文**，将路径、校验值与 ULID 统一收进默认折叠的“查看技术详情”组件。

## Technical Context

**Language/Version**: TypeScript `^7.0.2`（`strict: true`、`noUncheckedIndexedAccess: true`、`isolatedModules: true`、`verbatimModuleSyntax: true`），Node.js `>= 22.13` 全仓 ESM

**Primary Dependencies**: `@skill-studio/shared`（Zod `^4.6.7`、ULID）、`@skill-studio/engine`（纯 Node `node:fs` / `node:path` / `node:sqlite` / `node:zlib` / `node:crypto` + `yaml`）、`@skill-studio/cli`、`@skill-studio/desktop`（Electron `^45.8.3` + React `^19.3.1`，零新增第三方重型运行时依赖）

**Storage**: 四层物理隔离存储（[ADR-0009](../../docs/adr/0009-library-separation-and-four-layer-storage.md) + [ADR-0012](../../docs/adr/0012-dual-track-skill-audit-and-portable-presets.md)）——L1 用户技能库新增可选 `presets.json` 与 `AssetManifestEntry.securityRiskAcknowledgedAt?`；L2 受管只读原版与正式版快照；L3 `node:sqlite` 本地个人知识；L4 现场软链核验、无凭据完整备份包及去隐私 `.zip` 分享包

**Testing**: Vitest `^5.1.1`（引擎单测、CLI 跨入口一致性、Tier 2 导出独立性校验、Tier 3 `evals.json` Schema 校验）+ Playwright Electron `^1.66.1`（隔离沙箱桌面端到端验收 `E2E-01`～`E2E-13`）

**Target Platform**: macOS 桌面应用（`.app`）+ macOS / Linux 命令行 `skill-studio`，目标兼容宿主为 OpenAI Codex、Anthropic Claude Code 与 Google Antigravity（及共享 `.agents/skills`）

**Project Type**: Monorepo（共享核心引擎 + CLI + Electron 桌面工作台 + 内置配套自管理 Skill）

**Performance Goals**: 单技能目录三档安全与质量体检 `< 50ms`；零冲突原位单点开关响应 `< 150ms`；50 MiB 上限内 `.zip` 打包/安全校验解压 `< 1s`

**Constraints**: 离线优先、零云服务、零 AI/Embedding 调用、Electron 渲染层严格沙箱与离线 CSP（`default-src 'self'`）、所有自动化测试零触碰真实用户 `HOME`、CLI `--json` 机器字段向后兼容、存量 `skills/*` 5 个技能在用户确认拆仓前保持零修改

**Scale/Scope**: 覆盖 `@skill-studio/{shared,engine,cli}`、`apps/desktop` 全部 8 个视图与核心弹窗、内置配套技能 `skill-studio-assistant` 及 `evals/skill-studio-assistant/evals.json`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 宪章原则 | 合规核验结论 |
| --- | --- |
| **I. 软件与资产分离、独立资产身份与四层数据归属** | **PASS**：`presets.json` 作为用户跨设备资产编组声明存于 L1；私人备注继续严格隔离在 L3；配套 `skill-studio-assistant` 内聚在 `@skill-studio/engine` 按需安装至用户技能库，存量 `skills/*` 保持原封不动。 |
| **II. 可移植自包含、依赖解耦与第三方原版只读边界** | **PASS**：分享导出的 `.zip`、3 类中文模板与内置 `skill-studio-assistant` 均零管理端依赖；导入 `.zip` / `skills-lock.json` 与收藏外部技能严禁执行包内脚本且保持只读完整性。 |
| **III. 规范兼容、三端一致与未核实能力诚实标注** | **PASS**：三档体检遵循双轨制（自研严守三端零单宿主硬编码语法，第三方原版仅阻断 `fatal` 与未确认 `security`、对单宿主语法温和挂标）；“技能管家”开启技能后诚实提醒会话重载限制。 |
| **IV. 无损生命周期、显式变更与受控接管安全底线** | **PASS**：原位即时开关严格限定于引擎核实的零冲突/零跨宿主共享目录连带/零替换/无高危标记场景，其余场景及 Preset 批量套用 100% 走两步预览确认；Preset 默认增量合并绝不误关既有技能。 |
| **V. 分层质量保障、外部行为验收边界与真实环境零污染** | **PASS**：完整覆盖 Tier 1（Vitest 引擎 + CLI 双端一致性）、Tier 2（分享 `.zip` 解压与 `skill-studio-assistant` 脱离仓库 `validateSkills({ strict: true })`）、Tier 3（`evals/skill-studio-assistant/evals.json`）及隔离沙箱 Playwright Electron E2E。 |
| **VI. 本地优先、双入口统一引擎与克制演进** | **PASS**：全部体检、预设、模板、文件树 CRUD、ZIP 编解码与锁导入均在 `@skill-studio/engine` 单一实现，零新增外部重型运行时依赖，配套 [ADR-0012](../../docs/adr/0012-dual-track-skill-audit-and-portable-presets.md) 已先行归档。 |

*Post-Phase 1 Re-check*: 数据模型（[data-model.md](./data-model.md)）与接口契约（[contracts/engine-cli-and-ipc-contract.md](./contracts/engine-cli-and-ipc-contract.md)）全部符合宪章 v2.0.0，零违规项。

## Project Structure

### Documentation (this feature)

```text
docs/
├── adr/
│   └── 0012-dual-track-skill-audit-and-portable-presets.md
└── skill-studio/
    └── foundations-v2-prd.md

specs/023-studio-foundations-v2/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── checklists/
│   └── requirements.md
├── contracts/
│   └── engine-cli-and-ipc-contract.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/
├── shared/src/
│   ├── ids.ts                                     # 新增 prs_<ulid> PresetId 与 Schema
│   ├── ipc-channels.ts                            # 新增 audit/preset/share/assistant/editor/dialog 通道
│   └── schemas/
│       ├── domain.ts                              # SkillAuditReport、SkillPreset、AssetStructuredOverview 等契约
│       └── ipc-and-cli.ts                         # 新增与扩展 IPC / CLI 请求校验 Schema
├── engine/src/
│   ├── assistant/
│   │   └── assistant-skill-service.ts             # 内置配套“技能管家”生成与一键入库同步
│   ├── authoring/
│   │   ├── editor-service.ts                      # 扩展结构化概览提取与草稿文件树新建/重命名/删除
│   │   ├── personal-knowledge-service.ts          # getAssetDetail 聚合结构化概览与体检摘要
│   │   └── snapshot-service.ts                    # 扩展 3 类中文模板与发版前双轨体检门禁
│   ├── backup/
│   │   └── backup-restore-service.ts              # 离线备份与恢复自动纳管 L1 presets.json
│   ├── diagnostics/
│   │   ├── doctor-service.ts                      # 整合安全风险资产巡检与通俗中文修复提示
│   │   └── skill-audit-service.ts                 # 三档（fatal/security/compat）静态安全与规范体检引擎
│   ├── external/
│   │   └── import-adopt-service.ts                # 接入外部导入/接管三档安全体检与风险知情确认
│   ├── hosts/
│   │   ├── host-registry.ts                       # 本机三大宿主只读安装痕迹探测
│   │   └── host-scanner.ts                        # 过滤顶层非链接零散普通文件
│   ├── lib/
│   │   └── zip-archive.ts                         # 纯 Node node:zlib 标准 ZIP 打包与防穿越安全解压
│   ├── lifecycle/
│   │   ├── collect-service.ts                     # 收藏接入三档安全体检与风险知情确认
│   │   ├── enablement-service.ts                  # 原位开关 requiresConfirmation 判定与普通文件占用预检
│   │   └── preset-service.ts                      # 常用组合 CRUD 与增量合并开启/批量关闭计划执行
│   ├── sharing/
│   │   └── share-import-service.ts                # 去隐私 .zip 导出与 .zip / skills-lock.json 只入库导入
│   └── storage/
│       └── library-manifest-store.ts              # 新增 presets.json 原子读写
└── cli/src/
    ├── commands/
    │   ├── assistant.ts                           # skill-studio assistant install
    │   ├── audit.ts                               # skill-studio audit
    │   ├── preset.ts                              # skill-studio preset list|save|delete|enable|disable
    │   ├── share.ts                               # skill-studio share export|import
    │   └── [existing commands]                    # 通俗化中文 humanText 与新增模板/风险确认参数
    └── runner.ts                                  # 更新通俗中文帮助文本与新命令注册

apps/desktop/src/
├── main/ipc/
│   ├── [existing handlers]                        # 对接扩展参数与 dialog:pickFile / saveFile
│   └── foundations-v2-handlers.ts                 # audit / preset / share / assistant / editor entry IPC 路由
└── renderer/
    ├── components/
    │   ├── EnablementPlanModal.tsx                # 通俗化变更确认框 + 查看技术详情折叠区
    │   ├── ExternalAdoptModal.tsx                 # 通俗化外部发现/接管 + 安全体检提示与折叠技术详情
    │   ├── MarkdownRenderer.tsx                   # 支持表格、代码块、引用块与章节大纲的离线渲染器
    │   ├── PresetManagerPanel.tsx                 # 常用组合创建、编辑、一键增量套用与批量关闭面板
    │   ├── ShareImportModal.tsx                   # 去隐私 .zip 导出与 .zip / skills-lock.json 体检导入面板
    │   ├── SkillEditorPanel.tsx                   # 草稿文件树增删改名、实时排版预览与保存正式版体检反馈
    │   ├── SkillOverviewCard.tsx                  # 顶部技能说明书概览卡 + 原位智能开关
    │   └── TechnicalDetailsDisclosure.tsx         # 统一默认收起的“查看技术详情”折叠与复制组件
    └── views/
        └── [OverviewView, LibraryView, SourcesView, WorkflowsView, UpdatesView, AgentsView, DoctorView, SettingsView].tsx

evals/
└── skill-studio-assistant/
    └── evals.json                                 # 配套“技能管家”正例、负例与安全红线行为评估基线

tests/
├── studio-engine/
│   └── foundations-v2-engine.test.ts              # 三档体检、常用组合、原位分级开关、ZIP/锁互通、文件树 CRUD 单测
├── studio-cli/
│   └── foundations-v2-cli-parity.test.ts          # CLI 新命令、通俗输出、--json 兼容与跨入口一致性测试
├── studio-export/
│   └── share-and-assistant-portability.test.ts    # Tier 2 .zip 零隐私导出与技能管家严格独立校验 + Tier 3 evals 校验
└── studio-e2e/
    ├── [e2e-01..e2e-12]                           # 对齐通俗化可见文案断言并保持 100% 回归通过
    └── e2e-13-foundations-v2.spec.ts              # 五大基础模块与通俗化体验桌面端到端验收
```

**Structure Decision**: 完全沿用 [ADR-0009](../../docs/adr/0009-library-separation-and-four-layer-storage.md) 与 [ADR-0011](../../docs/adr/0011-shared-node-engine-for-electron-and-cli.md) 确立的 `@skill-studio/{shared,engine,cli,desktop}` 四包单向依赖拓扑，所有新增领域规则下沉至 `@skill-studio/engine`，桌面端复用 `022` 已落地的 `--ag-*` 语义样式系统。

## Complexity Tracking

无宪章违例，无需豁免项。
