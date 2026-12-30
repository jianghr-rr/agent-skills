# Implementation Plan: Skill Studio 桌面端 UI/UE 架构升级（Antigravity 风格工作台）

**Branch**: `feat/021-skill-studio` | **Date**: 2026-12-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/022-studio-ui-redesign/spec.md` and finalized PRD `/docs/skill-studio/ui-ux-redesign-prd.md`

## Summary

围绕已评审定稿的 UI/UE 架构升级需求，在不改动 `@skill-studio/shared`、`@skill-studio/engine`、`@skill-studio/cli` 及任何 IPC 协议的前提下，对 `@skill-studio/desktop` 桌面应用进行系统性视觉设计系统与固定视口分栏工作台重构：

1. **Antigravity 同源语义 Token 与双主题引擎**：基于原生 CSS Custom Properties 构建深色（`dark`，首次启动默认）与浅色（`light`）两套语义表面令牌（`sidebar` / `background` + `homeGlow` / `card`、带 Alpha 透明度的 1px 发丝边框、等宽代码前景色及四类状态色），支持“深色 / 浅色 / 跟随系统”顶栏三态切换并通过渲染层 `localStorage` 安全持久化。
2. **沉浸式桌面壳层与心智分组导航**：在 macOS 启用 `BrowserWindow` `hiddenInset` 内嵌交通灯顶栏（非 macOS 自动回退标准系统标题栏），将应用根容器升级为 `100vh` 固定视口骨架，左侧常驻三组纯中文线性图标导航，顶部收纳上下文状态胶囊栏。
3. **主从独立滚动分栏与全模块表现层升级**：将“技能库”升级为左右双栏独立滚动工作台（右侧同屏承载个人知识维护区与三栏文档编辑器），统一重构全部 8 个功能视图与 6 个业务子组件的胶囊状态徽章、数据矩阵表、行级着色代码差异视图与三级风险确认模态框，100% 保持现有无障碍语义标签与 Playwright Electron 端到端契约兼容。

## Technical Context

**Language/Version**: TypeScript `^7.0.2` (strict ESM), Node.js `>= 22.13`, CSS3 (Native Custom Properties)

**Primary Dependencies**: Electron `^45.8.3`, React `^19.3.1`, React DOM `^19.3.1`, `electron-vite` `^6.0.0`（零新增第三方 UI 运行时依赖）

**Storage**: 桌面渲染层 `window.localStorage`（仅持久化外观主题偏好键 `skill-studio.ui.theme-preference`；核心业务存储维持 `@skill-studio/engine` 既有四层存储零变更）

**Testing**: Playwright Electron (`@playwright/test` `^1.66.1` via `playwright.electron.config.ts`), Vitest `^5.1.1`, Biome `^2.6.9`, `tsc --noEmit`

**Target Platform**: macOS 首发桌面应用（`darwin` 启用 `hiddenInset` 沉浸顶栏；Linux / Windows 安全回退标准窗口标题栏）

**Project Type**: desktop-app（Monorepo 子包 `apps/desktop`）

**Performance Goals**: 主题切换在单帧内全局同步生效无闪烁（首屏默认深色底色 `#0e1015` 预置，零白屏闪现）；长列表与长 Markdown 编辑滚动独立流畅（60 fps 原生容器滚动）

**Constraints**: 严格遵守离线自包含 CSP（`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'`），零远程字体/图标请求；渲染进程保持 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；正文与主按钮对比度 `>= 4.5:1`，强调色与状态徽章对比度 `>= 3:1`；100% 兼容既有 8 套 Electron E2E 无障碍角色与语义选择器

**Scale/Scope**: 桌面端主进程窗口配置 1 处 + 渲染层主题/样式/图标基础设施 + 应用壳层 1 处 + 业务视图 8 个 + 业务子组件 6 个 + Electron E2E 视觉与视口行为验收测试扩展

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 宪章原则 | 核验结论 | 依据说明 |
| --- | --- | --- |
| **I. 软件与资产分离、独立资产身份与四层数据归属** | PASS | 仅改动 `apps/desktop` 桌面表现层；外观主题偏好存于渲染层 `localStorage`，不写入用户资产库、不污染 `skills/<name>/` 扁平目录与 `.agents/skills/` 工具隔离边界。 |
| **II. 可移植自包含、依赖解耦与第三方原版只读边界** | PASS | 零新增外部 UI 运行时依赖，不触碰任何 Skill 包结构；界面升级强化第三方原版琥珀色只读提示条与派生本地改编副本引导。 |
| **III. 规范兼容、三端一致与未核实能力诚实标注** | PASS | 胶囊徽章化完整保留 OpenAI Codex、Anthropic Claude Code、Google Antigravity 与共享目录的联动提示，缺乏宿主实证的加载与调用状态继续如实展示为“未知”。 |
| **IV. 无损生命周期、显式变更与受控接管安全底线** | PASS | 全部 `plan*` / `execute*` 两步预览模态框、只读扫描零改动声明、工作流外部漂移暂停横幅与 Git 复杂合并冲突停机横幅均完整保留并强化风险色彩分级；测试全程在 `StudioSandbox` 临时隔离目录运行，零触碰开发者真实主目录。 |
| **V. 分层质量保障、外部行为验收边界与真实环境零污染** | PASS | 通过 `pnpm verify`（Tier 1）与 `pnpm test:e2e`（Playwright Electron 真实桌面端到端接缝）双重验证，断言聚焦外部可观察语义状态、视口滚动隔离与主题属性，不耦合私有内部实现。 |
| **VI. 本地优先、双入口统一引擎与克制演进** | PASS | 100% 离线自包含（内置线性 SVG 图标与系统原生字体栈），零云服务/CDN 依赖；桌面与 CLI 继续共享同一 `@skill-studio/engine`，无任何业务逻辑分叉。 |

*Post-Phase-1 Re-check*: 已复核 `research.md`、`data-model.md`、`contracts/ui-theme-and-layout-contract.md` 与 `quickstart.md`，无新增依赖或跨层越界，全部 6 项宪章门禁保持 **PASS**。

## Project Structure

### Documentation (this feature)

```text
specs/022-studio-ui-redesign/
├── plan.md                                    # 本实施计划
├── research.md                                # Phase 0 技术决策与替代方案比选
├── data-model.md                              # Phase 1 表现层主题、令牌与壳层分区状态模型
├── quickstart.md                              # Phase 1 本地运行、主题与端到端验证指南
├── contracts/
│   └── ui-theme-and-layout-contract.md        # Phase 1 语义视觉 Token、无障碍地标与视口契约
├── checklists/
│   └── requirements.md                        # 规格质量校验清单
└── tasks.md                                   # Phase 2 输出（由 speckit-tasks 生成）
```

### Source Code (repository root)

```text
apps/desktop/
├── src/
│   ├── main/
│   │   └── index.ts                           # BrowserWindow 深色初始背景与 darwin hiddenInset 顶栏配置
│   └── renderer/
│       ├── index.html                         # 首屏防闪烁主题初始化与离线 CSP 承载
│       ├── main.tsx                           # 全局 Token 与 Studio 样式表挂载入口
│       ├── env.d.ts                           # CSS 模块导入 TypeScript 类型声明
│       ├── App.tsx                            # 100vh 工作台壳层、macOS 拖拽顶栏、三组图标侧栏与主题切换器
│       ├── styles/
│       │   ├── tokens.css                     # Antigravity 同源 Dark / Light 语义 CSS Variables
│       │   └── studio.css                     # 工作台布局骨架、分栏滚动容器、表面卡片、徽章、表格、表单、Diff 与模态框样式体系
│       ├── theme/
│       │   └── useStudioTheme.ts              # 主题偏好状态机（默认 dark、支持 dark/light/system 与 localStorage 容错持久化）
│       ├── components/
│       │   ├── StudioIcons.tsx                # 零依赖内置线性 SVG 图标集与语义状态徽章原语
│       │   ├── EnablementPlanModal.tsx        # 宿主启停与同名切换两步预览模态框视觉升级
│       │   ├── ExternalAdoptModal.tsx         # 外部安装发现面板与显式接管模态框视觉升级
│       │   ├── FileDiffViewer.tsx             # 行级红绿着色等宽文件差异对比面板
│       │   ├── GitSyncPanel.tsx               # 顶栏 Git 胶囊徽章与受控 Git 勾选同步/冲突停机面板
│       │   ├── SkillEditorPanel.tsx           # IDE 风格三栏文件树 + 源码编辑 + Markdown 预览 + 快照差异面板
│       │   └── WorkflowStageBuilder.tsx       # 可视化工作流阶段拖拽卡片编排器
│       └── views/
│           ├── OverviewView.tsx               # 首次引导欢迎卡、三列核心指标卡、只读宿主扫描表与定期回顾清单
│           ├── LibraryView.tsx                # 紧凑新建/筛选工具条 + 左右独立滚动主从分栏工作台
│           ├── SourcesView.tsx                # 来源识别工具条、高亮勾选收藏面板、已登记来源与新发现列表
│           ├── WorkflowsView.tsx              # 工作流新建/切换条、DAG 层级徽章头、槽位绑定、编译预览与反向影响分析
│           ├── UpdatesView.tsx                # 全局策略工具栏、四色分类结果卡、资产更新卡片与回退历史弹窗
│           ├── AgentsView.tsx                 # 精细启停控制面板、项目登记条与多宿主现场启用状态矩阵表
│           ├── DoctorView.tsx                 # 只读安全提示条与 6 类健康诊断双列响应式状态卡网格
│           └── SettingsView.tsx               # 离线备份恢复向导、系统钥匙串状态、运行期偏好栅格与已登记库清单
└── tests/ (位于仓库根 tests/studio-e2e/)
    ├── e2e-01-07-library-knowledge.spec.ts    # 既有 E2E 回归（资产库引导、扫描表、技能库与个人知识）
    ├── e2e-02-sources-lifecycle.spec.ts       # 既有 E2E 回归（来源识别、收藏与宿主启停矩阵）
    ├── e2e-03-10-updates-recovery.spec.ts     # 既有 E2E 回归（更新中心、文件差异与单资产回退）
    ├── e2e-04-external-migration.spec.ts      # 既有 E2E 回归（外部安装置信度徽章、导入与接管）
    ├── e2e-05-native-snapshots.spec.ts        # 既有 E2E 回归（文档编辑器、快照发布与只读改编派生）
    ├── e2e-06-workflows.spec.ts               # 既有 E2E 回归（组合工作流槽位绑定、拖拽阶段与冲突裁决）
    ├── e2e-08-09-backup-cli-parity.spec.ts    # 既有 E2E 回归（健康检查、离线备份恢复与 CLI 双端一致性）
    ├── e2e-11-git-helper.spec.ts              # 既有 E2E 回归（顶栏 Git 徽章、勾选提交与冲突停机）
    └── e2e-12-ui-theme-and-workspace.spec.ts  # 新增 E2E 验收（默认深色、三态主题切换跨重启持久化、技能库分栏独立滚动与壳层固定视口）
```

**Structure Decision**: 严格沿用现有 Monorepo `apps/desktop/src/` 与 `tests/studio-e2e/` 结构，在 `apps/desktop/src/renderer/` 下仅新增 `styles/`、`theme/` 与自包含图标/徽章原语 `components/StudioIcons.tsx`，不触碰 `packages/shared`、`packages/engine`、`packages/cli` 或 `skills/*`。

## Complexity Tracking

无宪章违例，无需额外复杂度豁免。
