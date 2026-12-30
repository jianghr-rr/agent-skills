# Data Model: Skill Studio 桌面端表现层主题与工作台状态模型

**Feature**: `022-studio-ui-redesign` | **Date**: 2026-12-30

> 本特性严格限定于 `@skill-studio/desktop` 桌面表现层，**不新增或修改任何 `@skill-studio/shared` 跨包 Schema 或 `@skill-studio/engine` SQLite 表结构**。以下定义桌面渲染层新增的外观主题、导航分组与语义徽章表现层状态模型。

## 1. 外观主题偏好模型（`StudioThemePreferenceState`）

| 字段名 | 类型 / 枚举约束 | 必填 | 默认值 | 校验与回退规则 |
| --- | --- | --- | --- | --- |
| `storageKey` | `"skill-studio.ui.theme-preference"` | 是 | 常量 | 仅读写 `window.localStorage`，不写入资产库或 SQLite |
| `preference` | `"dark" \| "light" \| "system"` | 是 | `"dark"` | 若 `localStorage` 为 `null`、读取抛错或值不在三元枚举内，强制回退为 `"dark"` |
| `resolvedTheme` | `"dark" \| "light"` | 是 | `"dark"` | 当 `preference` 为 `"dark"` 或 `"light"` 时直接等于 `preference`；当为 `"system"` 时由 `matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"` 实时派生 |

### 状态转换规则

```text
[首次启动 / localStorage 无记录或非法值]
      │
      ▼
preference = "dark", resolvedTheme = "dark" (写入 html[data-theme="dark"])
      │
      ├── 用户选择 "light"  ──► localStorage 持久化 "light"  ──► html[data-theme="light"]
      ├── 用户选择 "system" ──► localStorage 持久化 "system" ──► 按系统 prefers-color-scheme 派生 "dark" | "light"
      └── 用户选择 "dark"   ──► localStorage 持久化 "dark"   ──► html[data-theme="dark"]
```

---

## 2. 侧栏心智分组导航模型（`StudioNavGroup` & `StudioNavItem`）

| 字段名 | 类型 / 约束 | 说明 |
| --- | --- | --- |
| `groupId` | `"workspace" \| "assets" \| "operations"` | 三大心智分组唯一标识 |
| `groupLabel` | `"工作台" \| "资产与编排" \| "宿主与系统"` | 侧栏分组小标题（纯中文） |
| `items` | `readonly StudioNavItem[]` | 分组下有序导航项列表，总计固定覆盖 8 个既有业务模块 |
| `item.id` | `"overview" \| "library" \| "sources" \| "workflows" \| "updates" \| "agents" \| "doctor" \| "settings"` | 与既有 `data-testid="nav-${id}"` 及 `data-testid="view-${id}"` 1:1 对应，不可重命名 |
| `item.zhLabel` | 非空中文字符串 | 侧栏按钮主显示文案（概览、技能库、来源、工作流、更新中心、宿主管理、健康检查、设置） |
| `item.enSubtitle` | 非空英文字符串 | 仅用于顶栏上下文副标或辅助语义，不再以括号拼接污染侧栏导航按钮主视觉 |
| `item.icon` | `StudioIconName` | 对应内置零依赖线性 SVG 图标名称 |

---

## 3. 语义状态胶囊徽章模型（`SemanticBadgeTone`）

| 语义色调 (`tone`) | 适用业务状态映射 | 视觉表现契约 |
| --- | --- | --- |
| `"neutral"` | 未启用（`disabled`）、未知加载/调用状态（`unknown`）、非活动资产库、已归档标记、本地非 Git 目录、跳过版本 | 低对比中性表面底色 + 次级前景色 + 中性圆点 |
| `"primary"` | 自研资产（`native`）、组合工作流（`composite`）、当前活动库受管（`managed-active-library`）、有可用更新（`update-available`）、已显式绑定（`RESOLVED_BOUND`） | 靛青半透明底色 + 靛青高亮边框与前景色 |
| `"accent"` | 本地改编资产（`adapted`）、其他已登记库受管（`managed-other-library`）、唯一匹配候选（`RESOLVED_SINGLE_CANDIDATE`）、开发实时联调模式（`dev`） | 青绿/蓝青辅助强调色胶囊 |
| `"success"` | 已核实加载（`verified-loaded`）、来源已核实（`verified`）、已是最新（`up-to-date`）、DAG 校验通过、`0` 项健康异常、稳定模式（`stable`） | 翡翠绿半透明底色 + 高对比成功前景色 |
| `"warning"` | 第三方只读原版（`external`）、外部未接管安装（`external-symlink` / `external-directory`）、同名优先级遮蔽（`shadowed`）、线索推测（`probable`）、本地修改保护暂停（`local-modified`）、多同名待显式绑定（`UNBOUND_AMBIGUOUS`）、外部 `SKILL.md` 漂移 | 琥珀金半透明底色 + 高对比警示前景色 |
| `"danger"` | 失效受管/外部软链接（`stale-managed-symlink` / `broken-external-symlink`）、异常冲突（`conflict`）、来源未核实（`unverified`）、更新检查失败（`check-failed`）、缺失/失效依赖（`MISSING_DEPENDENCY` / `BROKEN_BINDING`）、`> 0` 项健康异常、Git 合并冲突停机 | 珊瑚红半透明底色 + 高对比错误前景色 |

---

## 4. 工作台视口与分栏布局状态约束（`WorkspaceViewportModel`）

- **外壳不滚动不变式**：`html`、`body`、`#root` 与 `[data-testid="skill-studio-shell"]` 固定 `height: 100vh; overflow: hidden`，页面窗口级 `window.scrollY` 恒为 `0`。
- **单工作区模块滚动区**：`[data-testid="view-<section>"]`（除技能库受管分栏态外）承载于右侧主滚动容器（`overflow-y: auto`），确保顶栏与侧栏不随内容滚走。
- **技能库主从双栏滚动区**：当 `activeNav === "library"` 且 `activeLibrary !== null` 且 `filterTab !== "unmanaged-external"` 时：
  - 顶部工具组（新建自研表单 + 分类筛选标签栏 + 搜索框）固定在技能库视图顶部不随下方列表滚走；
  - 下方主从网格拆为两个独立 `overflow-y: auto` 纵向滚动容器：
    1. **主列表容器**：`section[aria-label="受管技能资产列表"]`；
    2. **右侧检视工作台容器**：未选中资产时渲染空状态引导面板；选中资产时在同一滚动容器内包含 `aside[aria-label="资产详情与个人知识抽屉"]` 与 `section[aria-label="资产文档编辑器"]`。
