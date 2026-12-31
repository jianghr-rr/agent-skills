# Quickstart Validation Guide: 顶栏操作区信息架构与视觉交互优化（026-topbar-ux-polish）

```bash
pnpm --filter @skill-studio/desktop build
pnpm check && pnpm typecheck
```

## 手工检查要点
1. 深浅双主题下，顶栏右侧所有控件高度对齐（30px）、圆角统一、无多余粗体。
2. 技能库下拉框仅展示库名（不再重复 `(本地文件夹)`），紧邻轻量态 `本地非 Git 目录`（悬停有前往设置引导，点击跳转「设置」）。
3. 点击「刷新状态」出现旋转加载态与短暂「已刷新」确认，期间防连点。
4. 960px 窄窗下顶栏保持单行清爽，不挤压标题、不换行错位。
