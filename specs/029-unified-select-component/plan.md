# Implementation Plan: 桌面端轻量基础组件层与统一自定义下拉选择器（Unified Select Component）

**Branch**: `029-unified-select-component` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/029-unified-select-component/spec.md`

## Summary

在 Skill Studio 桌面端渲染层建立轻量基础组件目录 `apps/desktop/src/renderer/components/ui/`，按需引入单个无样式交互与定位原语 `@radix-ui/react-select`（严禁引入重型第三方 UI 框架），复用现有 `tokens.css` 与 `studio.css` 深浅双主题变量体系封装统一的 `<StudioSelect />` 组件（支持 `default` / `topbar` 30px 紧凑无边框 / `compact` 三种变体、空值哨兵透明映射、可选选项副标题说明、Portal 防裁切与贴边自动翻转、完整键盘导航与语义化无障碍属性），一次性替换全应用 7 个功能区域全部 15 处原生 `<select>`，并同步更新全部依赖 `.selectOption()` 的 Playwright Electron E2E 测试套件与新增专项验收测试。

## Technical Context

**Language/Version**: TypeScript 7.0.2（`strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, ESM）+ React 19.3.1  
**Primary Dependencies**: `@skill-studio/desktop`（Electron 45 + electron-vite + Vite 8 + React 19）、新增单个轻量无样式原语 `@radix-ui/react-select`、现有 `tokens.css` / `studio.css`  
**Storage**: N/A（纯渲染层 UI 组件与交互升级，不改动 SQLite、文件存储或 IPC 协议）  
**Testing**: Biome (`pnpm check`)、TypeScript (`pnpm typecheck`)、Vitest (`pnpm test`)、Desktop Vite Build (`pnpm studio:build`)、Playwright Electron E2E (`pnpm test:e2e`)  
**Target Platform**: macOS 桌面应用（Electron，960px+ 响应式窗口，支持深色/浅色/跟随系统外观与 `prefers-reduced-motion`）  
**Project Type**: Desktop Renderer 基础 UI 组件层与全量视图替换  
**Performance Goals**: 零额外 IPC 请求；浮层展开与主题切换无卡顿，支持长列表内部滚动与无障碍减动效  
**Constraints**:
- 严禁引入重型第三方样式/UI 框架（无 Tailwind、AntD、MUI 等）；
- 零影响 `skills/*` 技能包运行时依赖与 CLI/Engine 核心逻辑；
- 100% 保留全部 15 处既有 `aria-label` 无障碍名称与业务值契约（含 3 处 `value=""` 语义选项）；
- 同步适配所有受影响的 Playwright Electron E2E 测试并确保全量验证通过。  
**Scale/Scope**: 新增 1 个基础 UI 组件层目录（2 文件）+ 1 个 E2E 辅助工具，扩展 `StudioIcons.tsx` 与 `studio.css`，替换 8 个渲染层视图/组件中的全部 15 处 `<select>`，更新 8 个 E2E 测试文件。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **原则 I（软件与资产分离、独立资产身份与四层数据归属）**: ✅ 通过。仅改动 `apps/desktop` 渲染层与 `tests/`，完全不触碰 `skills/` 与用户资产存储结构。
- **原则 II（可移植自包含、依赖解耦与第三方原版只读边界）**: ✅ 通过。`@radix-ui/react-select` 仅安装于 `apps/desktop/package.json`（打包进 Electron renderer bundle），与单个 Skill 运行时彻底解耦。
- **原则 III（规范兼容、三端一致与未核实能力诚实标注）**: ✅ 通过。不涉及宿主适配与 Skill 契约变更。
- **原则 IV（无损生命周期、显式变更与受控接管安全底线）**: ✅ 通过。全部 E2E 测试继续在 `createStudioSandbox` 隔离临时 `HOME` 中执行，零触碰开发者真实宿主目录。
- **原则 V（分层质量保障、外部行为验收边界与真实环境零污染）**: ✅ 通过。E2E 辅助工具通过 `role="combobox"` / `role="listbox"` / `role="option"` 等用户可观察外部交互边界操作自定义下拉框，不耦合私有内部函数或样式类名。
- **原则 VI（本地优先、双入口统一引擎与克制演进）**: ✅ 通过。克制地仅引入单个无样式 Radix Select 原语，完全离线本地运行，先完成规格与设计文档同步。

*Post-Phase 1 Design Re-check*: ✅ 全部设计产出（`research.md`、`data-model.md`、`contracts/studio-select-ui.md`、`quickstart.md`）均满足宪章全部六项原则与技术栈硬约束，无违规项。

## Project Structure

### Documentation (this feature)

```text
specs/029-unified-select-component/
├── spec.md                           # 需求规格说明
├── checklists/
│   └── requirements.md               # 规格质量核验清单
├── plan.md                           # 本文件（技术方案与实施计划）
├── research.md                       # Phase 0 技术调研与决策记录
├── data-model.md                     # Phase 1 组件数据模型与 15 处映射清单
├── quickstart.md                     # Phase 1 验证与回归操作指南
├── contracts/
│   └── studio-select-ui.md           # Phase 1 组件接口、ARIA、样式与 E2E 契约
└── tasks.md                          # Phase 2 任务拆解（由 /speckit-tasks 生成）
```

### Source Code (repository root)

```text
apps/desktop/
├── package.json                                       # 新增轻量原语 @radix-ui/react-select
└── src/renderer/
    ├── components/
    │   ├── StudioIcons.tsx                            # 新增 chevron-down 与 check 矢量图标
    │   ├── ui/
    │   │   ├── StudioSelect.tsx                       # 统一自定义下拉选择器（基于 Radix Select）
    │   │   └── index.ts                               # 基础组件层统一导出入口
    │   ├── SkillOverviewCard.tsx                      # 替换 1 处（原位开关目标范围）
    │   └── WorkflowStageBuilder.tsx                   # 替换 1 处（阶段关联槽位，含空值）
    ├── styles/
    │   └── studio.css                                 # 新增 .ag-select-trigger / .ag-select-content / 3 变体 / 动效与降动效样式
    ├── App.tsx                                        # 替换 1 处（顶栏活动技能库切换，topbar 30px 无边框变体）
    └── views/
        ├── LibraryView.tsx                            # 替换 1 处（新建技能模板，含 3 项副标题定位说明）
        ├── AgentsView.tsx                             # 替换 4 处（资产 / 作用域 / 目标项目含空值 / 启用模式）
        ├── WorkflowsView.tsx                          # 替换 4 处（创作模式 / 当前工作流 / 绑定候选资产 / 影响树含空值）
        ├── UpdatesView.tsx                            # 替换 2 处（全局策略 / 单项资产策略）
        └── SettingsView.tsx                           # 替换 1 处（运行期异步检查周期）

tests/
├── helpers/
│   └── studio-e2e-select.ts                           # Playwright 自定义下拉交互辅助函数 selectStudioOption
└── studio-e2e/
    ├── e2e-01-07-library-knowledge.spec.ts            # 适配顶栏切换技能库
    ├── e2e-02-sources-lifecycle.spec.ts               # 适配应用工具页资产与作用域选择
    ├── e2e-05-native-snapshots.spec.ts                # 适配应用工具页资产、作用域与启用模式选择
    ├── e2e-06-workflows.spec.ts                       # 适配工作流 5 处下拉交互
    ├── e2e-08-09-backup-cli-parity.spec.ts            # 适配应用工具页目标资产选择
    ├── e2e-11-git-helper.spec.ts                      # 适配顶栏切换技能库
    ├── e2e-12-ui-theme-and-workspace.spec.ts          # 新增 StudioSelect 双主题、30px 顶栏、副标题与键盘导航 E2E 验证
    └── e2e-13-foundations-v2.spec.ts                  # 适配新建模板、应用工具与顶栏切换技能库
```

**Structure Decision**: 延续既有 `apps/desktop/src/renderer/` 单体渲染层结构，在 `components/` 下新设 `ui/` 子目录作为轻量基础原语层（首批落地 `StudioSelect`），所有视觉样式统一归口至 `styles/studio.css` 并消费 `styles/tokens.css` 语义变量；E2E 辅助工具归口至既有 `tests/helpers/` 目录。

## Complexity Tracking

无宪章违规项，无需额外复杂度豁免说明。
