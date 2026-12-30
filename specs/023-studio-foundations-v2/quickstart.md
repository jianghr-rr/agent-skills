# Quickstart & Validation Guide: Skill Studio 核心基础管理模块完善与通俗化体验升级

**Feature**: `023-studio-foundations-v2` · **Date**: 2026-12-30

本指南说明如何在**零触碰开发者真实全局宿主目录**的前提下构建并端到端验证五大基础模块升级。

---

## 1. 构建全栈工作区

```bash
pnpm studio:build
```

---

## 2. 隔离沙箱 CLI 快速验证

在临时目录中体验中文模板创建、三档体检、常用组合套用、去隐私 `.zip` 分享导出与“技能管家”同步：

```bash
export TMP_SANDBOX="$(mktemp -d)"
export SKILL_STUDIO_HOME_DIR="$TMP_SANDBOX/home"
export SKILL_STUDIO_APPDATA_DIR="$TMP_SANDBOX/appdata"
export SKILL_STUDIO_KEYCHAIN_PROVIDER="memory"

# 1. 初始化个人技能库并一键放入内置“技能管家”助手
pnpm studio:cli -- library init "$TMP_SANDBOX/my-skills" --name "我的主力技能库"
pnpm studio:cli -- assistant install

# 2. 用中文模板新建一个带自动化脚本的个人技能并执行安全与质量体检
pnpm studio:cli -- asset create log-helper --template automation --description "检查结构化日志字段与敏感信息"
pnpm studio:cli -- audit

# 3. 创建“常用组合”并向隔离业务项目预览增量开启
mkdir -p "$TMP_SANDBOX/demo-app"
pnpm studio:cli -- project register "$TMP_SANDBOX/demo-app" --name "示例业务项目"

# 4. 运行自动化单元、跨入口一致性与导出独立性测试
pnpm test

# 清理临时沙箱
rm -rf "$TMP_SANDBOX"
```

---

## 3. 分层质量门禁与 Electron 端到端验收

```bash
# Tier 1 + Tier 2 + 全仓静态检查、类型检查、单测、构建与仓库完整性校验
pnpm verify

# 桌面端隔离沙箱 Playwright Electron E2E 全量验收（含新增基础模块与通俗化体验套件）
pnpm test:e2e
```

预期结果：
1. `pnpm verify` 零错误、零警告通过（存量 `skills/*` 与 Spec Kit 清单 100% 完好）；
2. `pnpm test:e2e` 既有 `e2e-01`～`e2e-12` 与新增 `e2e-13` 套件在隔离沙箱内全部通过，开发者真实 `~/.codex`、`~/.claude`、`~/.agents`、`~/.gemini` 零改动。
