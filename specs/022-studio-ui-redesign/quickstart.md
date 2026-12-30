# Quickstart & Verification Guide: Skill Studio Antigravity 风格工作台

**Feature**: `022-studio-ui-redesign` | **Date**: 2026-12-30

## 1. 前置要求

- Node.js `>= 22.13`
- `pnpm`（已安装工作区依赖）
- macOS（首发桌面运行与验证环境；自动化测试全程在 `StudioSandbox` 临时隔离目录中执行，零触碰开发者真实 `~/.codex`、`~/.claude`、`~/.agents`、`~/.gemini` 目录）

## 2. 本地构建与桌面开发预览

```bash
# 1. 构建共享包与 Electron 桌面端产物
pnpm studio:build

# 2. 启动桌面应用实时开发预览（仅供手工视觉走查；自动化验证请使用下方隔离沙箱 E2E）
pnpm studio:desktop:dev
```

## 3. 核心可观察体验验证清单

详细主题令牌与无障碍选择器契约见 [ui-theme-and-layout-contract.md](./contracts/ui-theme-and-layout-contract.md)，状态模型见 [data-model.md](./data-model.md)。

1. **首次启动默认深色与三态主题记忆**：
   - 首次启动应用窗口无白闪，直接呈现 Antigravity 风格深色表面（`html[data-theme="dark"]`）与顶部微弱环境光晕；
   - 点击顶栏主题切换器依次切换“浅色 / 跟随系统 / 深色”，全界面卡片、发丝边框、输入框、表格、代码差异块与模态框同步换肤；关闭并重启窗口后自动恢复上次选定主题。
2. **固定视口壳层与分组导航**：
   - 左侧导航栏按“工作台 / 资产与编排 / 宿主与系统”三组配线性图标与纯中文名称展示；
   - 缩放窗口至 `960×640` 或滚动长页面时，左侧导航与顶栏始终固定可见；macOS 左上角红黄绿系统按钮无遮挡，顶栏空白处可拖动窗口。
3. **技能库主从独立滚动与同屏检视编辑**：
   - 进入“技能库”选中某项资产，右侧检视工作台同时呈现个人知识维护区与三栏资产文档编辑器；
   - 将右侧检视工作台滚动到底部，左侧受管资产列表保持原位不发生联动滚走。

## 4. 自动化验收与全仓质量门禁命令

```bash
# 1. 运行全仓静态规范、类型检查、单元/集成测试、构建与仓库完整性门禁（Tier 1）
pnpm verify

# 2. 运行隔离沙箱 Playwright Electron 桌面端到端验收套件（含新增主题与分栏工作台专项用例 + 既有 8 套全链路回归）
pnpm test:e2e
```

**期望结果**：
- `pnpm verify` 退出码 `0`（Biome 格式与 Lint 零警告/错误，`tsc --noEmit` 通过，Vitest 全绿，构建与仓库完整性核验通过）；
- `pnpm test:e2e` 退出码 `0`（既有 8 套业务端到端测试与新增 UI/主题/分栏端到端测试全部通过，且 `StudioSandbox` 断言真实用户主目录零变动）。
