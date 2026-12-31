# Quickstart Validation Guide: 受保护工具技能另存为二改副本（024-protected-skill-fork-copy）

**Date**: 2026-12-31  
**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Contracts**: [protected-fork-copy.md](contracts/protected-fork-copy.md)

## 1. 前置条件
- Node.js `>= 22.13`、pnpm `11.5.2`
- 已执行 `pnpm install --frozen-lockfile` 与 `pnpm studio:build`

## 2. 自动化隔离验证（Tier 1）

运行引擎单测与 CLI 集成测试（全程在隔离临时 `HOME` 与临时项目目录执行，零触碰真实用户目录）：

```bash
pnpm studio:build
pnpm vitest run tests/studio-engine/us5-external-import-adopt.test.ts tests/studio-cli/cli-parity-and-errors.test.ts
pnpm check && pnpm typecheck
```

### 预期结果
1. 对 `speckit-plan` 不带新名或带 `speckit-custom` 导入时，引擎与 CLI 均以 `PROTECTED_TARGET` 阻断，资产库 0 写入。
2. 对 `speckit-plan` 传入 `--name my-spec-plan` 导入时：
   - 资产库新增 `kind = "adapted"`、`skillName = "my-spec-plan"` 的独立资产；
   - 副本内 `SKILL.md` Frontmatter 的 `name` 已重写为 `my-spec-plan`；
   - 原 `.agents/skills/speckit-plan` 目录树哈希（`treeSha256`）与 inode 100% 不变。
3. 对同一 `speckit-plan` 执行 `planAdopt` / `executeAdopt` / `removeExternalInstallation` 仍被严格拦截。

## 3. 桌面端交互验证（手工 / 隔离环境）
1. 启动桌面端 `pnpm studio:desktop:dev`，在「应用工具」中登记一个包含 `.agents/skills/speckit-plan` 的本地项目。
2. 打开左侧「健康检查」，拉到底部「电脑里原有的外部技能」找到 `speckit-plan`：
   - 确认只显示 **「另存为二改副本...」**，不显示「预览并纳管...」和「删除」按钮。
3. 点击 **「另存为二改副本...」**：
   - 输入 `speckit-test` → 弹窗提示禁止以 `speckit-` 开头；
   - 改为 `my-spec-plan` 并确认 → 成功后切到「技能库」，可见 `my-spec-plan`（我的修改版），且 `SKILL.md` 顶部 `name: my-spec-plan`。
4. 在终端执行 `./specifyw integration status`，确认 `Integration status: OK`、`Modified managed files: 0`。
