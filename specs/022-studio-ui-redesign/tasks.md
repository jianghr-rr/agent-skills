# Tasks: Skill Studio 桌面端 UI/UE 架构升级（Antigravity 风格工作台）

**Input**: Design documents from `/specs/022-studio-ui-redesign/`

**Prerequisites**: [plan.md](./plan.md) (required), [spec.md](./spec.md) (required for user stories), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/ui-theme-and-layout-contract.md](./contracts/ui-theme-and-layout-contract.md), [quickstart.md](./quickstart.md)

**Tests**: 包含针对外部行为接缝（Playwright Electron 桌面端到端验收）的主题切换持久化、固定视口与主从分栏独立滚动专项测试及既有 8 套端到端回归验证。

**Organization**: 任务按用户故事（`US1`～`US6`）编排，确保每个故事在基础设施就绪后均可独立实现与验收。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（涉及不同文件，且不依赖尚未完成的前置任务）
- **[Story]**: 归属的用户故事标签（`[US1]`～`[US6]`；Setup、Foundational 与 Polish 阶段不带故事标签）
- 每条任务均指明精确仓库相对文件路径

---

## Phase 1: Setup (Shared Desktop Presentation Infrastructure)

**Purpose**: 补齐桌面渲染层样式模块类型声明与 Electron 主窗口平台级外观初始化配置

- [X] T001 [P] Add CSS side-effect import ambient declaration (`declare module "*.css";`) in `apps/desktop/src/renderer/env.d.ts`
- [X] T002 [P] Configure dark startup `BrowserWindow` `backgroundColor: "#0e1015"` and `process.platform === "darwin"` conditional `titleBarStyle: "hiddenInset"` (`trafficLightPosition: { x: 14, y: 14 }`, standard system titlebar fallback on non-darwin) in `apps/desktop/src/main/index.ts`

---

## Phase 2: Foundational (Design Tokens, Studio CSS Primitives, Theme Engine & Icons)

**Purpose**: 构建所有用户故事共同依赖的 Antigravity 语义令牌、布局/控件样式系统、本地主题状态机与零依赖线性图标/徽章原语

**⚠️ CRITICAL**: 所有用户故事实现均依赖本阶段完成

- [X] T003 [P] Create Antigravity dark (default `:root` & `[data-theme="dark"]`) and light (`[data-theme="light"]`) semantic CSS custom properties (`--ag-bg`, `--ag-sidebar`, `--ag-card`, `--ag-card-elevated`, `--ag-card-subtle`, `--ag-home-glow`, `--ag-backdrop`, `--ag-border`, `--ag-card-border`, `--ag-border-strong`, `--ag-focus-ring`, `--ag-fg`, `--ag-fg-secondary`, `--ag-fg-muted`, `--ag-primary`, `--ag-primary-hover`, `--ag-primary-fg`, `--ag-primary-soft`, `--ag-code-fg`, `--ag-code-bg`, `--ag-link`, `--ag-success`, `--ag-success-soft`, `--ag-warning`, `--ag-warning-soft`, `--ag-error`, `--ag-error-soft`) satisfying WCAG AA contrast (`>= 4.5:1` body/primary button, `>= 3:1` accents/badges) in `apps/desktop/src/renderer/styles/tokens.css`
- [X] T004 Create fixed `100vh` workspace shell, independent scroll panes, macOS drag/no-drag regions, cards, metric tiles, pill badges, segmented tabs, buttons, form controls, data tables, banners, unified diff lines, and backdrop-blurred modal styles in `apps/desktop/src/renderer/styles/studio.css`
- [X] T005 [P] Implement `useStudioTheme` and synchronous boot initializer `initStudioThemeOnBoot` enforcing `storageKey = "skill-studio.ui.theme-preference"`, enum `"dark" | "light" | "system"` (required default `"dark"`, mandatory fallback to `"dark"` on null/storage error/unknown value), `matchMedia("(prefers-color-scheme: light)")` subscription, and `document.documentElement.dataset.theme` (`"dark" | "light"`) / `dataset.themePreference` synchronization in `apps/desktop/src/renderer/theme/useStudioTheme.ts`
- [X] T006 [P] Implement zero-dependency linear SVG icon component (`StudioIcon`) and semantic capsule badge component (`StatusBadge` supporting tones `"neutral" | "primary" | "accent" | "success" | "warning" | "danger"`) in `apps/desktop/src/renderer/components/StudioIcons.tsx`
- [X] T007 Set static initial `data-theme="dark"` and `data-theme-preference="dark"` on `<html>` (preserving CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'` with zero inline scripts) in `apps/desktop/src/renderer/index.html` and import `./styles/tokens.css`, `./styles/studio.css`, and `initStudioThemeOnBoot()` before root render in `apps/desktop/src/renderer/main.tsx`

**Checkpoint**: 主题引擎、全局样式表与原语组件就绪，可进入各用户故事改造

---

## Phase 3: User Story 1 - 固定视口工作台壳层、沉浸式顶栏与心智分组导航 (Priority: P1) 🎯 MVP

**Goal**: 交付 `100vh` 固定视口工作台骨架、macOS 交通灯安全避让与拖拽顶栏、三组纯中文图标侧边导航及紧凑顶栏状态胶囊

**Independent Test**: 启动应用切换全部 8 个导航模块、缩放窗口至 `960×640` 并滚动超长主视图内容，核验侧栏按“工作台 / 资产与编排 / 宿主与系统”三组纯中文带图标呈现，侧栏与顶栏恒定固定在视口内，全部顶栏控件可正常交互。

### Implementation for User Story 1

- [X] T008 [US1] Refactor application shell in `apps/desktop/src/renderer/App.tsx` to `100vh` fixed-viewport layout (`[data-testid="skill-studio-shell"]`), macOS traffic-light safe inset & drag region, 3-group navigation (`groupId`: `"workspace" | "assets" | "operations"`, `groupLabel`: `"工作台" | "资产与编排" | "宿主与系统"`, pure Chinese `zhLabel` with `StudioIcon`, preserving `nav[aria-label="主导航"]`, `nav-${id}`, `aria-current="page"`, and `view-${activeNav}`), and compact top context bar
- [X] T009 [P] [US1] Upgrade `GitStatusBarBadge` in `apps/desktop/src/renderer/components/GitSyncPanel.tsx` to Antigravity semantic capsule styling with branch/conflict icon and monospace counters while preserving `data-testid="status-bar-git-badge"` and `aria-label="状态栏 Git 同步状态"`

**Checkpoint**: User Story 1 固定视口工作台壳层与分组导航独立可运行验证

---

## Phase 4: User Story 2 - 默认深色的双主题视觉系统与跨重启外观记忆 (Priority: P1)

**Goal**: 在工作台顶栏接入“深色 / 浅色 / 跟随系统”三态外观切换器，实现首次启动默认深色、单帧无闪烁全局换肤及跨重启 `localStorage` 记忆恢复

**Independent Test**: 清空本地存储首次启动验证默认 `html[data-theme="dark"]`；点击顶栏主题切换控件验证深色、浅色、跟随系统即时切换及跨重启恢复；注入非法存储值验证安全回退深色。

### Implementation for User Story 2

- [X] T010 [US2] Integrate `useStudioTheme` and accessible 3-mode theme switcher (`data-testid="theme-switcher"`, `aria-label="切换外观主题"`, supporting `"dark"` / `"light"` / `"system"`) into the top toolbar in `apps/desktop/src/renderer/App.tsx`
- [X] T011 [US2] Create Playwright Electron E2E test suite verifying default `"dark"` startup theme, `"dark" | "light" | "system"` live switching, `localStorage` persistence & invalid-value fallback across relaunch, `960×640` fixed-viewport non-overflow invariant, and `LibraryView` independent split-pane scrolling in `tests/studio-e2e/e2e-12-ui-theme-and-workspace.spec.ts`

**Checkpoint**: User Story 1 与 User Story 2 双主题工作台底座完备并具备自动化端到端覆盖

---

## Phase 5: User Story 3 - 技能库主从分栏独立滚动与同屏检视编辑 (Priority: P1)

**Goal**: 将“技能库”重构为紧凑顶部新建/筛选工具条 + 左右双栏各自独立滚动的主从工作台，右侧同屏承载资产身份徽章、双列个人知识维护表单与 IDE 风格三栏文档编辑器

**Independent Test**: 在存有多项资产的库中进入“技能库”，点击任一资产后将右侧检视工作台滚至底部，验证左侧 `section[aria-label="受管技能资产列表"]` 保持 `0` 被动位移，且同屏可直接编辑保存个人中文备注并修改预览 `SKILL.md` 或派生只读原版的本地改编副本。

### Implementation for User Story 3

- [X] T012 [US3] Refactor `LibraryView` in `apps/desktop/src/renderer/views/LibraryView.tsx` into a fixed-top toolbar (`form[aria-label="新建自研资产"]` + `[role="tablist"][aria-label="技能资产分类筛选"]` + search/category inputs) and a fixed-height two-column split workspace (`section[aria-label="受管技能资产列表"]` independent left scroll container + independent right inspector scroll container rendering an unselected empty-state guide or co-displaying asset identity header, two-column `aside[aria-label="资产详情与个人知识抽屉"]`, and `SkillEditorPanel`, plus themed `[role="dialog"][aria-label="移除受管资产确认"]`)
- [X] T013 [P] [US3] Refactor `SkillEditorPanel` in `apps/desktop/src/renderer/components/SkillEditorPanel.tsx` into an IDE-style three-column workspace (`nav[aria-label="资产文件树"]` monospace tree, themed `textarea[aria-label="Markdown 源码编辑器"]`, styled `section[aria-label="Markdown 实时预览"]`), amber `[role="note"][aria-label="只读原版提示"]` banner, line-highlighted `section[aria-label="开发态与稳定快照差异"]`, and backdrop-blurred `[role="dialog"][aria-label="发布稳定快照"]`

**Checkpoint**: 核心高频工作区“技能库”主从独立滚动与同屏知识/文档编辑闭环就绪

---

## Phase 6: User Story 4 - 语义徽章化状态矩阵与健康诊断快速扫读 (Priority: P2)

**Goal**: 将概览、来源、宿主管理与健康检查重构为语义胶囊徽章、等宽技术路径标识与高可读性数据矩阵卡片，完整保留只读安全声明与“未知”诚实标注

**Independent Test**: 在包含受管启用、同名优先级遮蔽、未核实外部安装及健康异常的隔离沙箱中访问概览、来源、宿主管理与健康检查，验证所有状态均通过 `StatusBadge` 呈现、技术路径采用等宽字体，且只读巡检零文件改动。

### Implementation for User Story 4

- [X] T014 [P] [US4] Refactor `OverviewView` in `apps/desktop/src/renderer/views/OverviewView.tsx` with Antigravity onboarding card (`section[aria-label="首次启动资产库引导"]`), 3-column metric surface cards (`section[aria-label="当前资产库统计概览"]`), badged `table[aria-label="宿主扫描归属结果表"]`, and compact `section[aria-label="定期回顾清单"]`
- [X] T015 [P] [US4] Refactor `SourcesView` in `apps/desktop/src/renderer/views/SourcesView.tsx` with compact `section[aria-label="添加与识别来源"]` toolbar, accented `section[aria-label="按需勾选收藏面板"]`, and badged `section[aria-label="已登记来源列表"]` & `section[aria-label="关注来源新发现列表"]`
- [X] T016 [P] [US4] Refactor `AgentsView` in `apps/desktop/src/renderer/views/AgentsView.tsx` with grouped `section[aria-label="多宿主精细启停控制"]`, compact `section[aria-label="项目级目标管理"]`, and semantic-badged `table[aria-label="宿主与项目启用状态矩阵"]`
- [X] T017 [P] [US4] Refactor `DoctorView` in `apps/desktop/src/renderer/views/DoctorView.tsx` with prominent `[role="note"][aria-label="健康检查只读安全声明"]` banner and two-column 6-category diagnostic surface cards (`0`-issue success pill vs `> 0`-issue danger pill with remediation guidance)

**Checkpoint**: 跨宿主状态扫描、来源收藏、启用矩阵与健康诊断视图全部完成徽章化与主题化

---

## Phase 7: User Story 5 - 工作流阶段编排视觉引导与代码级差异着色审阅 (Priority: P2)

**Goal**: 重构组合工作流编排工作台（嵌套层级与 DAG 徽章、槽位绑定状态、拖拽阶段高亮反馈）及统一行级红绿着色的文件差异审阅与更新中心界面

**Independent Test**: 创建可视化组合工作流验证阶段排序与槽位徽章；在更新中心执行更新检查并打开文件差异视图与回退历史，验证红绿行级着色代码块与四色批量结果汇总卡片。

### Implementation for User Story 5

- [X] T018 [P] [US5] Refactor `WorkflowStageBuilder` in `apps/desktop/src/renderer/components/WorkflowStageBuilder.tsx` with dashed active drag-target feedback, stage order pills, human-confirmation gate badge toggle, and two-column stage input grid (preserving `[data-testid="workflow-stage-card-${stage.stageId}"]`)
- [X] T019 [US5] Refactor `WorkflowsView` in `apps/desktop/src/renderer/views/WorkflowsView.tsx` with compact creation/switcher toolbar, `N / 2 层` & DAG validity badges, amber external drift alert banner, badged dependency slot binding rows, monospace compiled `SKILL.md` preview, `[role="dialog"][aria-label="外部 SKILL.md 修改冲突裁决"]`, and `section[aria-label="被引用反向影响分析"]`
- [X] T020 [P] [US5] Refactor `FileDiffViewer` in `apps/desktop/src/renderer/components/FileDiffViewer.tsx` with monospace SHA-256 summary header, semantic file-status pills, and green/red line-highlighted unified diff code blocks
- [X] T021 [US5] Refactor `UpdatesView` in `apps/desktop/src/renderer/views/UpdatesView.tsx` with global policy toolbar, 4-tone `section[aria-label="批量更新执行结果汇总"]` grid, badged `article[aria-label="更新资产卡片 ..."]` list, `[role="dialog"][aria-label="批量更新执行前确认"]`, and `[role="dialog"][aria-label="单资产历史版本回退"]`

**Checkpoint**: 组合工作流编排与更新中心/代码差异审阅体验全部升级完毕

---

## Phase 8: User Story 6 - 高风险两步变更确认对话框与安全阻断分级反馈 (Priority: P2)

**Goal**: 统一升级宿主启停确认弹窗、外部安装发现与接管弹窗、设置页（离线备份恢复、系统钥匙串认证、偏好配置）及受控 Git 同步与冲突停机面板的风险分级视觉层级

**Independent Test**: 依次触发宿主启停（含共享目录联动、同名切换与阻断冲突）、外部安装接管、离线备份恢复预览与 Git 合并冲突停机场景，验证毛玻璃遮罩模态框、主色/警示/危险三级确认按钮及红色冲突停机阻断横幅。

### Implementation for User Story 6

- [X] T022 [P] [US6] Refactor `EnablementPlanModal` in `apps/desktop/src/renderer/components/EnablementPlanModal.tsx` with backdrop-blurred `[role="dialog"][aria-label="宿主启停变更确认"]`, monospace install paths, shared-directory linkage callouts, amber switch-conflict comparison blocks, danger block callouts, and risk-tiered confirmation buttons
- [X] T023 [P] [US6] Refactor `ExternalAdoptModal` and `ExternalInstallationsPanel` in `apps/desktop/src/renderer/components/ExternalAdoptModal.tsx` with theme-adaptive provenance confidence `StatusBadge`s (`verified` / `probable` / `unverified`), monospace paths, and risk-tiered `[role="dialog"][aria-label="外部安装接管迁移计划"]`
- [X] T024 [US6] Refactor `GitSyncPanel` in `apps/desktop/src/renderer/components/GitSyncPanel.tsx` and `SettingsView` in `apps/desktop/src/renderer/views/SettingsView.tsx` with domain-grouped surface cards, themed `section[aria-label="离线恢复确认面板"]`, keychain status badge, red `[role="alert"][aria-label="Git 合并冲突安全停机提示"]` halt banner, and syntax-colored `section[aria-label="Git 文件差异预览"]`

**Checkpoint**: 全部 8 个视图与 6 个业务子组件均完成去内联样式化与风险分级统一

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: 全局硬编码色值清零复核、全仓静态与单测门禁及全量 Playwright Electron 隔离沙箱端到端验收

- [X] T025 Audit all files under `apps/desktop/src/renderer/` to confirm zero residual un-themed hardcoded hex surface/text colors and pass full repository verification gate (`pnpm verify`) via `package.json`
- [X] T026 Run full isolated Playwright Electron E2E test suite (`pnpm test:e2e` across `tests/studio-e2e/*.spec.ts`) verifying 100% pass rate for existing journeys (`e2e-01`..`e2e-11`) and new UI/theme/viewport suite (`e2e-12`) with zero real-home directory mutations

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 无前置依赖，可立即并行执行（`T001`、`T002`）
- **Foundational (Phase 2)**: 依赖 Phase 1 完成，阻塞所有后续用户故事（`T003`、`T005`、`T006` 可并行，随后完成 `T004`、`T007`）
- **User Stories (Phase 3–8)**: 全部依赖 Phase 2 完成：
  - `US1`（壳层与分组导航）→ `US2`（顶栏主题切换器与 E2E 专项验收）顺序衔接于 `App.tsx`；
  - `US3`（技能库与文档编辑器）、`US4`（概览/来源/宿主/健康）、`US5`（工作流/差异/更新）、`US6`（确认模态框/外部接管/Git/设置）在 Phase 2 完成后涉及互不冲突的独立组件文件，可按优先级依次或并行推进
- **Polish (Phase 9)**: 依赖 Phase 3–8 全部完成

### User Story Dependencies

- **User Story 1 (P1)**: 依赖 Phase 2，无其他故事依赖（MVP 壳层）
- **User Story 2 (P1)**: 在 `App.tsx` 顶栏集成主题切换器（衔接 `T008`），`e2e-12` 综合校验壳层、双主题与分栏契约
- **User Story 3 (P1)**: 依赖 Phase 2，与 `US4`/`US5` 文件独立（`ExternalInstallationsPanel` 在 `US6` `T023` 升级后自动在技能库“外部安装”标签与健康检查页同步生效）
- **User Story 4 (P2)**: 依赖 Phase 2，`T014`～`T017` 四个视图文件完全独立可并行
- **User Story 5 (P2)**: 依赖 Phase 2，`T018` 与 `T020` 可并行，随后完成 `T019`、`T021`
- **User Story 6 (P2)**: 依赖 Phase 2，`T022`、`T023`、`T024` 分别作用于独立模态框与设置视图文件

### Parallel Opportunities

- Phase 1: `T001` 与 `T002` 并行
- Phase 2: `T003`、`T005`、`T006` 并行
- Phase 5: `T012` 与 `T013` 并行
- Phase 6: `T014`、`T015`、`T016`、`T017` 四路并行
- Phase 7: `T018` 与 `T020` 并行
- Phase 8: `T022`、`T023`、`T024` 并行

---

## Parallel Example: User Story 4

```bash
# Phase 6 四个业务视图互不共享源码写入，可同时并行重构：
Task: "T014 [P] [US4] Refactor OverviewView in apps/desktop/src/renderer/views/OverviewView.tsx"
Task: "T015 [P] [US4] Refactor SourcesView in apps/desktop/src/renderer/views/SourcesView.tsx"
Task: "T016 [P] [US4] Refactor AgentsView in apps/desktop/src/renderer/views/AgentsView.tsx"
Task: "T017 [P] [US4] Refactor DoctorView in apps/desktop/src/renderer/views/DoctorView.tsx"
```

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + US1 + US2 + US3)

1. 完成 Setup 与 Foundational（建立 Antigravity 双主题 Token、`studio.css`、`useStudioTheme` 与 `StudioIcons`）；
2. 完成 `US1` + `US2`（交付沉浸式 `100vh` 工作台壳层、三组纯中文导航与默认深色三态主题切换）；
3. 完成 `US3`（交付核心高频视图“技能库”左右独立滚动分栏与 IDE 风格文档编辑器）；
4. 紧接完成 `US4`、`US5`、`US6` 全模块视觉统一与风险确认分级，最后通过 `pnpm verify` 与 `pnpm test:e2e` 全链路收口。
