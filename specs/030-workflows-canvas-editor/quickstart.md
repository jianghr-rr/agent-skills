# Quickstart & Validation Guide: 桌面端「工作流」画布式工作台

**Feature**: `030-workflows-canvas-editor` | **Date**: 2026-12-31

## 1. 前置准备

1. 确认 `@xyflow/react` 仅安装于 `apps/desktop/package.json`，且未出现在 `packages/shared`、`packages/engine`、`packages/cli` 或 `skills/` 的依赖清单中。
2. 构建共享包、引擎与桌面端产物：
   ```bash
   pnpm studio:build
   ```

## 2. Tier 1 静态检查与单元测试

```bash
pnpm check
pnpm typecheck
pnpm test
```

**预期结果**：
- Biome 零报错、零格式告警；
- 全仓 TypeScript（含 `apps/desktop` node/web 两个 tsconfig）严格模式零错误；
- 既有 Vitest 引擎测试全部通过（不触碰开发者真实用户目录）。

## 3. 桌面端隔离沙箱端到端验收（E2E）

```bash
pnpm exec playwright test -c playwright.electron.config.ts tests/studio-e2e/e2e-06-workflows.spec.ts tests/studio-e2e/e2e-12-ui-theme-and-workspace.spec.ts
```

### 验证清单

1. **三区布局与弹窗新建（US1）**：
   - 点击顶部「+ 新建工作流」在弹窗中创建分步编排工作流；
   - 首屏展示顶部工具栏、左侧点阵节点画布（起点触发器节点 + 中文初始步骤节点）及右侧属性配置面板；
   - 画布步骤卡片极简展示，不含任何表单输入框；
   - 点击连线中点 `+` 或「+ 添加步骤」插入新步骤，检查自然中文默认占位文案；
   - 上移/下移或画布拖拽重排步骤，确认 `#1..#N` 序号与「SKILL.md 预览」内容同步。
2. **子技能一键选用与安全边界（US2）**：
   - 从技能库下拉直接选用唯一技能并点击「保存并编译工作流」，一步自动完成绑定并显示「依赖就绪」；
   - 通过「高级：手动添加未入库技能」添加指向本地两个同名技能的依赖并保存，确认系统绝不静默猜测，显示「有待处理依赖」与版本选择下拉，显式选择确认后变为「依赖就绪」；
   - 尝试构建 3 层嵌套工作流，确认被明确拦截并展示中文错误提示；
   - 点击「前往应用工具开启」完成 2 层组合工作流整套去重开启，验证目标目录去重落地 4 项技能。
3. **手写模式只读拓扑与技能库直达（US3）**：
   - 创建「手写文档」模式工作流，添加依赖并点击「保存依赖配置」；
   - 确认画布以只读拓扑图呈现「主文档 → 各子技能节点（绿/黄/红状态）」，磁盘 `SKILL.md` 逐字节未被覆盖；
   - 点击「前往技能库编辑正文」跳转至「技能库」并选中该工作流。
4. **预览复制与外部修改冲突保护（US4）**：
   - 切换至「SKILL.md 预览」Tab 验证实时预览、刷新与一键复制；
   - 外部修改磁盘 `SKILL.md` 后点击保存，验证磁盘未被覆盖且弹出差异裁决弹窗，显式选择「按分步编排重新生成覆盖」后正确同步。
5. **引用影响、去黑话与深浅主题（US5）**：
   - 切换至「引用影响」Tab 查询底层技能的直接/间接引用工作流并可重置回空选项；
   - 检查页面主文案不含禁用的技术黑话与英文默认占位；
   - 在深色/浅色主题与 960×640 最小窗口下，确认原生 `<select>` 数量为 0、无整页横向溢出，画布背景、点阵、节点与控制条随主题同步切换。

## 4. 全仓综合回归门禁

```bash
pnpm verify
```

确保在提交前全仓检查链路（`check -> typecheck -> test -> build -> skills validate -> check:repo`）100% 绿灯，且真实用户目录（`~/.codex`、`~/.claude`、`~/.agents`、`~/.gemini`）未被触碰。
