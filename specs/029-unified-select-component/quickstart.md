# Quickstart Validation Guide: 统一自定义下拉选择器

**Feature**: `029-unified-select-component` | **Date**: 2026-12-31

## Prerequisites

- Node.js `>= 22.13`、`pnpm` 依赖已安装（含 `@skill-studio/desktop` 新增的 `@radix-ui/react-select`）。
- 工作区位于仓库根目录 `/Users/jianghaoran/github/agent-skills`。

## 1. 静态零残留与工程质量门禁

```bash
# 确认渲染层已彻底清除所有原生 <select> 元素（期望输出 0）
grep -rn "<select" apps/desktop/src/renderer/ | wc -l

# 运行全仓静态检查、类型检查、单测、构建与资产校验
pnpm verify
```

**Expected**:
- 渲染层 `<select` 出现次数为 `0`。
- `biome check .`、`tsc`（含 `apps/desktop` node/web 双向类型检查）、`vitest run`、`pnpm build`、`validate --strict` 与 `check:repo` 全部通过（零错误、零告警）。

## 2. Playwright Electron 隔离端到端验收

```bash
# 构建桌面端并执行全量 E2E 套件（在隔离临时 HOME 中运行，不触碰真实宿主目录）
pnpm test:e2e
```

或按需针对改造涉及的 E2E 用例快速验证：

```bash
pnpm studio:build && pnpm exec playwright test -c playwright.electron.config.ts \
  tests/studio-e2e/e2e-01-07-library-knowledge.spec.ts \
  tests/studio-e2e/e2e-02-sources-lifecycle.spec.ts \
  tests/studio-e2e/e2e-05-native-snapshots.spec.ts \
  tests/studio-e2e/e2e-06-workflows.spec.ts \
  tests/studio-e2e/e2e-08-09-backup-cli-parity.spec.ts \
  tests/studio-e2e/e2e-11-git-helper.spec.ts \
  tests/studio-e2e/e2e-12-ui-theme-and-workspace.spec.ts \
  tests/studio-e2e/e2e-13-foundations-v2.spec.ts
```

**Expected**:
- 全部受影响的历史 E2E 用例 100% 通过，无业务流程回归。
- `e2e-12` 新增专项测试通过：
  - 确认页面无原生 `<select>` 残留；
  - 确认顶栏上下文胶囊（含技能库切换触发器）与相邻主题切换/刷新按钮外高精确对齐 `30px` 且内部零裁切；
  - 确认技能库新建模板浮层展示 3 个模板的副标题定位说明，选中收起后触发器仅显示主标题；
  - 确认 Portal 浮层完整位于可视窗口边界内、不被父滚动容器裁切，且含空值语义的下拉框支持在选中具体项后重新切回空值；
  - 确认深浅主题实时切换下浮层菜单均可见且配色同步；
  - 确认键盘 `Enter` / `ArrowDown` / `Enter` 切换选项与 `Escape` 取消并还原焦点正常工作。

## 3. 本地桌面端可视化人工验收（可选）

```bash
pnpm studio:desktop:dev
```

对照 [contracts/studio-select-ui.md](contracts/studio-select-ui.md) 与 [data-model.md](data-model.md) 中的 15 处清单逐项目视核验：
1. 切换「深色 / 浅色 / 系统」外观，确认触发框、矢量箭头、浮层阴影、选中对勾对比度清晰；
2. 调整窗口至 960px 窄宽并测试超长技能库名，确认顶栏单行省略截断且零溢出；
3. 滚动到「更新中心」最底部资产卡片点击「单项策略」，确认浮层不被卡片裁切且贴底自动向上翻转。
