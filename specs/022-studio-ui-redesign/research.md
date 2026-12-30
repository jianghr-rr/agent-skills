# Research & Architecture Decisions: Skill Studio 桌面端 UI/UE 架构升级

**Feature**: `022-studio-ui-redesign` | **Date**: 2026-12-30

## 1. 样式与主题引擎技术选型

- **Decision**: 采用**原生 CSS Custom Properties（`tokens.css` + `studio.css`）+ 根节点 `data-theme` 属性驱动**的双主题架构，不引入 Tailwind CSS、styled-components、Emotion 或重型组件库（如 Ant Design / MUI / Radix）。
- **Rationale**:
  1. `apps/desktop` 基于 `electron-vite`（Vite 8）与 React 19 构建，原生 CSS 文件由 Vite 直接静态打包，零运行时 JS 样式注入开销，且 100% 满足当前离线 CSP（`style-src 'self' 'unsafe-inline'`）与 Biome 2.6 原生 CSS 格式化/静态检查；
  2. 对标 Google Antigravity 的表面分层模型（`background`、`sidebar`、`card`、`homeGlow`、`border`、`cardBorder`、`primary`、`codeForeground`、`success`、`warning`、`error`）天然适合映射为语义 CSS 变量，在 `:root[data-theme="dark"]` 与 `:root[data-theme="light"]` 间单点切换即可实现整窗零闪烁瞬时换肤；
  3. 遵守宪章第 VI 条“克制选型”，避免为桌面管理端引入庞大的外部样式工具链与依赖审计负担。
- **Alternatives considered**:
  - *Tailwind CSS v4*：需新增 PostCSS/Vite 插件依赖并引入大量原子类模板改造，对当前已有 15 个紧凑组件的桌面工程收益低于语义化 BEM/Studio 样式类；
  - *CSS-in-JS 运行时方案*：增加包体积与渲染开销，且不利于首屏加载前同步锁定深色背景防白闪。

## 2. 首屏防白闪（FOUC Prevention）与三态主题持久化机制

- **Decision**:
  1. Electron `BrowserWindow` 初始化设置 `backgroundColor: "#0e1015"`（与深色主题 `--ag-bg` 完全一致）；
  2. `tokens.css` 默认 `:root` 即定义深色（Dark）令牌值，并在 React 挂载及 `useStudioTheme` Hook 初始化阶段同步读取 `window.localStorage.getItem("skill-studio.ui.theme-preference")`（合法枚举：`"dark" | "light" | "system"`，缺省或异常回退 `"dark"`）；
  3. 当偏好为 `"system"` 时监听 `window.matchMedia("(prefers-color-scheme: light)")` 的 `change` 事件实时更新 `document.documentElement.dataset.theme` 与 `style.colorScheme`。
- **Rationale**: 彻底杜绝 Electron 窗口创建到 React 首次渲染之间出现刺眼的默认白屏闪烁，同时满足 `AC-2` 对“首次启动默认深色、三态即时切换、跨重启恢复、脏值安全回退”的全部确定性验收要求，且不改动 `@skill-studio/shared` 的 `StudioPreferences` SQLite 契约。
- **Alternatives considered**:
  - *写入 `@skill-studio/engine` SQLite 偏好表*：需要异步 IPC 往返才能拿到主题值，首屏必然存在异步等待或闪烁，且违背用户已拍板的 `B-02`（仅保存在桌面渲染层 `localStorage`）。

## 3. macOS 沉浸式窗口顶栏与跨平台安全回退

- **Decision**:
  1. 在 `apps/desktop/src/main/index.ts` 中按平台条件配置：`process.platform === "darwin"` 时启用 `titleBarStyle: "hiddenInset"` 与 `trafficLightPosition: { x: 14, y: 14 }`；非 `darwin` 平台保持默认系统标准标题栏；
  2. 在渲染层侧栏顶部与主区顶栏设置 `-webkit-app-region: drag` 拖拽带，当检测到 macOS 平台（`/Mac/i.test(navigator.platform || navigator.userAgent)`）时为左侧栏头部预留顶部交通灯安全内边距（`padding-top: 38px`），并为所有 `<button>`、`<select>`、`<input>`、`<label>` 显式声明 `-webkit-app-region: no-drag`。
- **Rationale**: 获得与 Google Antigravity / Cursor / Linear 一致的 macOS 原生无边框沉浸工作台质感，同时保证：
  - 红黄绿窗口按钮绝不遮挡“Skill Studio”品牌标题；
  - 顶栏右侧的资产库 `<select>`、Git 状态胶囊、主题切换按钮与刷新按钮在真实鼠标点击和 Playwright 自动化点击中 100% 可响应；
  - 在 Linux / Windows 下不出现多余的左上角空白凹陷。
- **Alternatives considered**:
  - *全平台 `frame: false` 自绘红黄绿/最小化关闭按钮*：在 Linux/Windows/macOS 上需要额外新增窗口最小化/最大化/关闭 IPC 通道并破坏原生系统窗口手势（如 macOS 全屏分屏菜单），过度设计且违反不改 IPC 协议的约束。

## 4. 固定视口（`100vh`）与“技能库”主从双栏同屏兼容架构

- **Decision**:
  1. 将根壳层（`[data-testid="skill-studio-shell"]`）设为 `height: 100vh; overflow: hidden`：左侧 `aside` 固定宽度（`228px`）内部导航列表可独立滚动；右侧主列由固定高度上下文顶栏（`header`）与占满剩余高度的主视口容器（`flex: 1; min-height: 0`）组成；
  2. 普通单流模块（概览、来源、工作流、更新中心、宿主管理、健康检查、设置）在主视口容器内纵向独立滚动；
  3. “技能库”（`LibraryView`）在受管资产标签下采用占满主视口剩余高度的**双栏弹性工作台**：顶部紧凑固定工具区（快速新建条 + 分段筛选胶囊 + 搜索过滤栏），下方双栏网格（左侧受管资产卡片列表 `overflow-y: auto`；右侧检视工作台 `overflow-y: auto`，内部自上而下依次渲染“资产身份头 + 双列紧凑个人知识维护区 + 三栏资产文档编辑器”）。
- **Rationale**:
  - 既彻底解决了“编辑长 `SKILL.md` 时把左侧资产列表顶出屏幕”的核心 UE 痛点（`AC-3` / `SC-002`），又严格满足既有 Playwright Electron 测试（如 `e2e-08-09-backup-cli-parity.spec.ts` 与 `e2e-01-07-library-knowledge.spec.ts`）在点击资产卡片后无需切换页签即可连续操作“资产文档编辑器”与“个人知识维护表单”的同屏无障碍契约（`SC-003`）。
- **Alternatives considered**:
  - *将个人知识与文档编辑器拆成互斥 Tab 页签*：已在方案比选中作为方案 C 排除，会增加高频编辑点击步数并破坏既有跨端一致性 E2E 测试。

## 5. WCAG AA 色彩对比度校验矩阵

- **Decision**: 锁定经过相对亮度（Relative Luminance）对比度验算的深/浅双套色彩种子：
  - **Dark 主题**：主画布 `#0e1015` / 卡片 `#151821` 搭配正文 `#eef2f9`（对比度 `> 15:1`）、次级文字 `#9ba4b8`（对比度 `> 6.8:1`）、辅助说明 `#848fa6`（对比度 `>= 5.1:1`）；主操作按钮 `#4f46e5` 搭配白字 `#ffffff`（对比度 `6.29:1 >= 4.5:1`）；成功/警示/错误徽章文字分别采用高明度 `#34d399` / `#fbbf24` / `#f87171` 搭配低透明同色系底色（对比度均 `>= 6.2:1 >= 3:1`）。
  - **Light 主题**：主画布 `#f6f8fb` / 卡片 `#ffffff` 搭配正文 `#0f172a`（对比度 `> 16:1`）、次级文字 `#475569`（对比度 `> 7.0:1`）、辅助说明 `#5b677a`（对比度 `>= 5.4:1`）；主操作按钮 `#4f46e5` 搭配白字 `#ffffff`（对比度 `6.29:1 >= 4.5:1`）；成功/警示/错误徽章文字分别采用深明度 `#047857` / `#b45309` / `#b91c1c`（对比度均 `>= 5.0:1 >= 3:1`）。
- **Rationale**: 从数学上保证深浅双主题在所有卡片、表格与弹窗表面上均高于 `FR-006` 与 `SC-001` 规定的 WCAG AA 对比度阈值。
- **Alternatives considered**:
  - *在浅色与深色下共用同一组中间明度状态色（如 `#10b981` / `#f59e0b`）*：中间明度色在纯白背景上对比度往往跌破 `2.5:1`，无法满足可读性要求。
