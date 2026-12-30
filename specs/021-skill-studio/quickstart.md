# Quickstart & End-to-End Validation Guide: Skill Studio (`021-skill-studio`)

**Date**: 2026-12-30  
**Spec**: [spec.md](spec.md) · **CLI Contract**: [contracts/cli-contract.md](contracts/cli-contract.md) · **Desktop Contract**: [contracts/desktop-ipc-and-ui-contract.md](contracts/desktop-ipc-and-ui-contract.md)

本指南定义 `021-skill-studio` 在研发、自动化测试与里程碑验收阶段的可运行验证步骤。所有验证**必须在临时隔离环境变量下执行**，确保开发者真实 `~/.codex/skills`、`~/.claude/skills`、`~/.agents/skills`、`~/.gemini/config/` 与系统钥匙串 **0 改动**。

---

## 1. 前置环境与隔离沙箱初始化

- **运行环境要求**：macOS（桌面端 + CLI 完整验收）或 Linux（核心引擎 + CLI 验收），Node.js `>= 22.13`（内置 `node:sqlite`），`pnpm`（与根 `package.json` `packageManager` 一致），Git `>= 2.39`。
- **创建隔离验证沙箱**（每次手动或脚本化验收前执行）：

```bash
export SANDBOX_ROOT="$(mktemp -d -t skill-studio-verify-XXXXXX)"
export SKILL_STUDIO_HOME_DIR="$SANDBOX_ROOT/home"
export SKILL_STUDIO_APPDATA_DIR="$SANDBOX_ROOT/appdata"
export SKILL_STUDIO_KEYCHAIN_PROVIDER="memory"
mkdir -p "$SKILL_STUDIO_HOME_DIR/.codex/skills" \
         "$SKILL_STUDIO_HOME_DIR/.claude/skills" \
         "$SKILL_STUDIO_HOME_DIR/.gemini/config/skills" \
         "$SKILL_STUDIO_HOME_DIR/.agents/skills" \
         "$SANDBOX_ROOT/demo-project"
```

---

## 2. 全仓质量门禁与过渡期存量保护核验

在任一里程碑提交前，确认既有存量 `skills/*` 与新工作区包同时通过确定性门禁：

```bash
pnpm verify                    # Biome -> Typecheck -> Vitest -> Build -> 存量 skills:validate --strict -> check:repo
./specifyw integration status  # 确认 Spec Kit 双集成清单 0 漂移
```

**预期结果**：全部退出码为 `0`，存量 5 个通用 Skill（`frontend-init`、`logging`、`brainstorming`、`grill-with-docs`、`to-prd`）零回归。

---

## 3. 分阶段里程碑端到端验收场景（`E2E-01`～`E2E-11`）

### 3.1 第一阶段（P1 · 核心资产管理闭环 MVP）验收

1. **非 Git 资产库初始化与只读扫描（`E2E-01` / `AC-01`～`AC-02`）**
   - 在 `$SKILL_STUDIO_HOME_DIR/.codex/skills/` 预置一个外部实体目录和一个外部软链接。
   - 启动桌面应用（或运行 `pnpm --filter @skill-studio/cli exec skill-studio library init "$SANDBOX_ROOT/my-library" --activate` 后执行 `scan --all-targets`）。
   - **预期结果**：非 Git 目录正常创建并激活；扫描报告准确列出两项外部资产归属，预置外部目录 mtime 与 inode 零变化。
2. **来源关注、部分收藏、同名并存与多宿主联动启停（`E2E-02` / `AC-06`～`AC-10`）**
   - 添加包含多个 Skill 的本地模拟 Git 仓库来源并开启关注 → 仅勾选 1 个 Skill 收藏 → 验证四个宿主目录仍为空。
   - 收藏另一来源的同名 Skill → 验证资产库中两个独立 `assetId` 并存。
   - 针对 `$SANDBOX_ROOT/demo-project` 同时启用至 `codex` 与 `antigravity`（共享 `.agents/skills`）→ 验证预览明确提示共享目录联动且底层仅建立 1 条软链接；启用另一同名受管资产至同一位置 → 验证默认阻断（退出码 `2`），显式确认切换后一步原子替换。
3. **单资产粒度更新、四级策略、本地篡改保护与单项回退（`E2E-03`、`E2E-10` / `AC-13`～`AC-16`）**
   - 在上游多 Skill 模拟仓库中仅提交未收藏 Skill 的改动 → 运行 `update check` → 验证已收藏资产显示 `up-to-date`（零误报）。
   - 提交已收藏 Skill 改动，分别测试 `standard`、`cautious`、`locked`、`paused` 四级策略在批量更新中的过滤行为；人为修改某受管文件后运行批量更新，验证该项自动暂停且其余正常项成功升级；随后执行 `rollback` 回退至初始版本并核验文件内容一致。
4. **中文知识检索、定期回顾与归档（`E2E-07` / `AC-03`～`AC-05`）**
   - 写入中文名称、标签与备注 → 执行上游版本升级 → 按中文关键词搜索仍 100% 命中且备注完好；检查回顾清单中调用统计在无宿主日志证据时显示 `unknown`；归档资产后确认其移出默认列表但原宿主软链接保持可用。

### 3.2 第二阶段（P2 · 自研快照、存量接管与离线恢复底座）验收

1. **自研开发态与稳定快照隔离（`E2E-05` / `AC-17`、`AC-22`）**
   - 创建自研 Skill 并发布稳定快照 `v0.1.0`，启用稳定模式至全局 `codex` → 修改资产库内开发源码 `SKILL.md` → 验证 `~/.codex/skills/<name>/SKILL.md` 读取内容仍为 `v0.1.0`（零漂移）且无自动 Git 提交；主动发布稳定快照 `v0.2.0` 后验证宿主立即读到新版，且第三方原版在编辑器中严格只读。
2. **外部安装溯源、独立导入与可回滚接管（`E2E-04` / `AC-11`、`AC-12`）**
   - 验证仅同名无元数据目录被标为 `unverified`；执行 `import` 后原外部目录保持不变；对含本地改动的外部目录执行 `adopt`（确认计划后）默认转为 `adapted` 资产并将原位置原子切换为受管软链接；尝试对 `speckit-*` 执行 `adopt` 被确定性阻断。
3. **健康诊断、无凭据离线备份恢复与跨入口一致性（`E2E-08`、`E2E-09` / `AC-24`、`AC-25`、`AC-27`）**
   - 构造失效链接与 `~/.gemini/config/skills` 遮蔽 `~/.agents/skills` 同名样本，运行 `doctor` 验证六类诊断准确且零自动删除。
   - 导出备份包 `backup.tar.gz`，扫描归档确认零凭据；删除原沙箱并在全新断网沙箱导入 `backup.tar.gz`，验证资产内容、历史快照与中文备注 100% 恢复且宿主目录在用户重确认前保持零写入；注入篡改字节的损坏备份包验证零覆盖报错。
   - 交叉执行 CLI 启停/更新 → 桌面端刷新，以及桌面端修改元数据/回退 → CLI `--json` 查询，验证状态 100% 一致。

### 3.3 第三阶段（P3 · 两层可视化工作流与可选 Git 同步）验收

1. **两层工作流可视化编排、显式绑定与外部手改冲突保护（`E2E-06` / `AC-18`～`AC-21`、`AC-23`）**
   - 创建两层组合工作流，测试同名双候选资产未显式绑定前阻断启用、尝试第三层嵌套或环路被拒绝；编译导出生成的标准 Skill 目录复制到独立空目录后运行 `skills:validate` 验证零私有依赖；在外部手改 `SKILL.md` 后返回可视化保存，验证触发差异冲突暂停。
2. **可选受控 Git 同步助手（`E2E-11` / `AC-26`）**
   - 在初始化了本地远端的临时 Git 资产库中验证第三方更新不自动提交、按所选文件主动提交与推送生效，以及构造合并冲突时立即停止自动操作并提示交由外部工具处理。

---

## 4. 清理隔离沙箱

```bash
rm -rf "$SANDBOX_ROOT"
```
