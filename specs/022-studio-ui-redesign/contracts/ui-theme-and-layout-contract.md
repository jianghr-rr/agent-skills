# UI Theme, Viewport & Accessibility Contract

**Feature**: `022-studio-ui-redesign` | **Date**: 2026-12-30

本契约锁定 `@skill-studio/desktop` 渲染层对用户与自动化验收测试（Playwright Electron）暴露的**外部可观察视觉令牌、DOM 主题属性、视口滚动边界与无障碍语义不变式**。

## 1. 根节点主题属性与本地存储契约

1. **HTML 根元素属性**：
   - `document.documentElement.dataset.theme`：必为 `"dark"` 或 `"light"`（代表当前实际生效的解析后主题）；
   - `document.documentElement.dataset.themePreference`：必为 `"dark"`、`"light"` 或 `"system"`（代表用户当前选定的主题策略）；
   - 首次启动（`localStorage` 无 `skill-studio.ui.theme-preference` 项）时，`dataset.theme === "dark"` 且 `dataset.themePreference === "dark"`。
2. **顶栏主题切换控件无障碍契约**：
   - 顶部工具栏必须提供具备明确无障碍名称（`aria-label="切换外观主题"` 或分段/选择器可访问角色）且带 `data-testid="theme-switcher"` 的交互控件，支持用户在 `"dark"`（深色）、`"light"`（浅色）、`"system"`（跟随系统）之间切换。
3. **语义 CSS 变量表（`:root` 必含令牌）**：
   - 表面与光晕：`--ag-bg`、`--ag-sidebar`、`--ag-card`、`--ag-card-elevated`、`--ag-card-subtle`、`--ag-home-glow`、`--ag-backdrop`
   - 边框：`--ag-border`、`--ag-card-border`、`--ag-border-strong`、`--ag-focus-ring`
   - 文字与代码：`--ag-fg`、`--ag-fg-secondary`、`--ag-fg-muted`、`--ag-code-fg`、`--ag-code-bg`、`--ag-link`
   - 语义操作与状态：`--ag-primary`、`--ag-primary-hover`、`--ag-primary-fg`、`--ag-primary-soft`、`--ag-success`、`--ag-success-soft`、`--ag-warning`、`--ag-warning-soft`、`--ag-error`、`--ag-error-soft`

## 2. 必须 100% 保持兼容的无障碍地标与测试选择器契约

所有既有 Playwright Electron E2E 测试依赖的以下外部语义选择器在重构后**严禁破坏或重命名**：

### 2.1 壳层与全局导航

- 应用根容器：`[data-testid="skill-studio-shell"]`
- 主导航地标：`nav[aria-label="主导航"]`
- 八大模块导航按钮：`[data-testid="nav-overview"]`、`[data-testid="nav-library"]`、`[data-testid="nav-sources"]`、`[data-testid="nav-workflows"]`、`[data-testid="nav-updates"]`、`[data-testid="nav-agents"]`、`[data-testid="nav-doctor"]`、`[data-testid="nav-settings"]`（激活态带 `aria-current="page"`）
- 当前激活视图容器：`[data-testid="view-${activeNav}"]`
- 顶栏活动库切换：`select[aria-label="切换当前活动资产库"]`
- 顶栏 Git 状态胶囊：`button[data-testid="status-bar-git-badge"][aria-label="状态栏 Git 同步状态"]`
- 顶栏刷新按钮：`button` name `"刷新状态"`

### 2.2 八大模块核心区域（Regions / Tables / Dialogs / Inputs）

- **概览 (`overview`)**：
  - `section[aria-label="首次启动资产库引导"]`（含 `资产库目录路径`、`资产库名称`、`创建全新资产库`、`关联已有资产库`、`创建并激活资产库`、`关联并打开资产库`）
  - `section[aria-label="当前资产库统计概览"]`
  - `section[aria-label="本机多宿主只读扫描面板"]`、`button` `"扫描全机宿主"`、`table[aria-label="宿主扫描归属结果表"]`
  - `section[aria-label="定期回顾清单"]`、`button` `"查看详情"` / `"标记已复核"`
- **技能库 (`library`)**：
  - `form[aria-label="新建自研资产"]`（含 `新资产 Skill 名称`、`新资产描述`、`新建自研资产`）
  - `[role="tablist"][aria-label="技能资产分类筛选"]` 及 7 个 `[role="tab"]`（`全部`、`自研`、`第三方`、`本地改编`、`组合工作流`、`外部安装`、`已归档`）
  - `input[aria-label="搜索技能资产"]`、`input[aria-label="按分类筛选"]`
  - `section[aria-label="受管技能资产列表"]`
  - `aside[aria-label="资产详情与个人知识抽屉"]`、`form[aria-label="个人知识维护表单"]`（`中文名称`、`用途说明`、`个人分类`、`标签`、`个人维护备注`、`保存个人知识`、`归档资产` / `取消归档`、`移除资产...`）
  - `section[aria-label="资产文档编辑器"]`（含 `[role="note"][aria-label="只读原版提示"]`、`创建本地改编副本`、`nav[aria-label="资产文件树"]`、`textarea[aria-label="Markdown 源码编辑器"]`、`section[aria-label="Markdown 实时预览"]`、`保存开发源码`、`对比开发态与稳定快照`、`section[aria-label="开发态与稳定快照差异"]`、`在外部编辑器中打开`、`发布稳定快照`、`[role="dialog"][aria-label="发布稳定快照"]`）
  - `[role="dialog"][aria-label="移除受管资产确认"]`
- **来源 (`sources`)**：
  - `section[aria-label="添加与识别来源"]`（`来源地址`、`分支或 Tag`、`仅识别可用 Skill`、`登记来源`）
  - `section[aria-label="按需勾选收藏面板"]`（`选择收藏 ...`、`收藏所选 Skill`、`收藏并前往启用`）
  - `section[aria-label="已登记来源列表"]`（`刷新关注发现`、`选择收藏项`、`取消关注` / `开启关注`）
  - `section[aria-label="关注来源新发现列表"]`（`收藏此项`）
- **工作流 (`workflows`)**：
  - `section[aria-label="组合工作流创建与切换"]`（`新工作流名称`、`工作流创作模式`、`新工作流描述`、`新建组合工作流`、`选择当前组合工作流`、`前往宿主管理整套去重启用`）
  - `section[aria-label="工作流编排与依赖绑定面板"]`（`新增槽位标识`、`期望依赖 Skill 名称`、`可移植来源提示`、`+ 添加依赖槽位`、`section[aria-label="依赖槽位行 ..."]`、`绑定候选资产 ...`、`section[aria-label="可视化阶段拖拽编排器"]`、`[data-testid="workflow-stage-card-..."]`、`section[aria-label="标准 SKILL.md 编译预览"]`、`[role="dialog"][aria-label="外部 SKILL.md 修改冲突裁决"]`）
  - `section[aria-label="被引用反向影响分析"]`
- **更新中心 (`updates`)**：
  - `section[aria-label="更新策略与检查工具栏"]`（`全局默认更新策略`、`立即检查更新`、`预览批量更新...`）
  - `section[aria-label="文件级差异对比视图"]`
  - `section[aria-label="批量更新执行结果汇总"]`
  - `section[aria-label="更新中心资产列表"]`、`article[aria-label="更新资产卡片 ..."]`（`更新策略 ...`、`单独检查`、`查看文件差异`、`单独升级`、`跳过此版本` / `取消跳过版本`、`稍后处理`、`历史版本回退...`）
  - `[role="dialog"][aria-label="批量更新执行前确认"]`、`[role="dialog"][aria-label="单资产历史版本回退"]`
- **宿主管理 (`agents`)**：
  - `section[aria-label="多宿主精细启停控制"]`（`选择目标受管资产`、`选择安装作用域`、`选择目标项目`、`选择启用模式`、`勾选目标宿主 ...`、`预览并启用...`、`预览并停用...`）
  - `section[aria-label="项目级目标管理"]`（`登记项目目录路径`、`项目显示名称`、`登记项目`、`移除登记`）
  - `section[aria-label="宿主与项目现场安装状态面板"]`、`table[aria-label="宿主与项目启用状态矩阵"]`
  - `[role="dialog"][aria-label="宿主启停变更确认"]`
- **健康检查 (`doctor`)**：
  - `[role="note"][aria-label="健康检查只读安全声明"]`、`重新运行健康检查`
  - 6 个分类 `section[aria-label="1. 失效受管链接" ... "6. 缺失依赖与同名依赖冲突"]`
  - `section[aria-label="未接管外部安装列表"]`、`[role="dialog"][aria-label="外部安装接管迁移计划"]`
- **设置 (`settings`)**：
  - `section[aria-label="离线完整备份与换机恢复"]`、`section[aria-label="离线恢复确认面板"]`
  - `section[aria-label="GitHub 认证与系统钥匙串"]`
  - `section[aria-label="运行期偏好配置"]`
  - `section[aria-label="可选受控 Git 同步助手"]`（含 `[role="note"][aria-label="非 Git 普通目录兼容说明"]`、`[role="alert"][aria-label="Git 合并冲突安全停机提示"]`、`section[aria-label="Git 变更文件列表"]`、`section[aria-label="Git 文件差异预览"]`）
  - `section[aria-label="已登记本地资产库列表"]`

## 3. 视口与独立滚动几何契约

1. 在 `>= 960×640` 窗口尺寸下，`document.documentElement.scrollWidth <= window.innerWidth`（无整窗横向溢出滚动条）。
2. 当右侧工作区或技能库右侧检视器发生纵向滚动时，`nav[aria-label="主导航"]` 与顶栏 `header` 的 `getBoundingClientRect().top` 保持恒定不变。
3. 在“技能库”选中资产且右侧检视工作台内容超出一屏时，将右侧检视滚动容器的 `scrollTop` 滚至最大值的过程中，左侧 `section[aria-label="受管技能资产列表"]` 的 `scrollTop` 保持 `0` 位移。
