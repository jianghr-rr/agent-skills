# CLI Interface Contract: `skill-studio` (`@skill-studio/cli`)

**Date**: 2026-12-30  
**Spec**: [../spec.md](../spec.md) (`FR-001`, `FR-022`, `AC-27`)

`skill-studio` CLI 与桌面应用主进程在进程内调用同一套 `@skill-studio/engine` 领域服务，保证相同初始状态下的归属、冲突、依赖与恢复判定 100% 一致，且跨入口状态即时可见。

---

## 1. 全局公共参数与环境变量

### 1.1 全局参数

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `--library <dir>` | 路径（可选） | 显式指定本次操作的目标资产库目录；缺省使用本机当前活动资产库（`isActive = true`） |
| `--json` | 布尔开关 | 以稳定结构化 JSON 输出到 `stdout`（错误信息亦包含在 JSON 载荷及 `stderr` 中） |
| `--dry-run` | 布尔开关 | 预览变更计划（所有写命令必支持），保证文件系统、受管存储与数据库**零状态写入** |
| `--help`, `-h` | 布尔开关 | 输出命令用法帮助 |
| `--version`, `-v` | 布尔开关 | 输出 `skill-studio` 版本号 |

### 1.2 环境隔离变量（用于自动化测试与沙箱验收）

| 环境变量 | 用途 |
| --- | --- |
| `SKILL_STUDIO_HOME_DIR`（或 `HOME`） | 覆盖宿主全局目录根路径（隔离测试中严禁触碰开发者真实 `~`） |
| `SKILL_STUDIO_APPDATA_DIR` | 覆盖应用受管存储与 `personal.sqlite` 根目录 |
| `SKILL_STUDIO_KEYCHAIN_PROVIDER` | 默认 `"os"`；隔离测试可注入 `"memory"` 模拟凭据读取，零污染系统钥匙串 |

---

## 2. 子命令矩阵（按 `P1 → P2 → P3` 里程碑对齐）

### 2.1 资产库与宿主扫描（P1）

- `skill-studio library init <dir> [--name <display-name>] [--activate]`
  - 创建新资产库（生成 `skill-studio.library.json`、`sources.json`、`library-assets.json`、`collections.lock.json`），无需目录已初始化 Git。
- `skill-studio library open <dir>` / `skill-studio library switch <library-id|dir>` / `skill-studio library list`
  - 关联已有资产库、切换本机唯一当前活动资产库、列出所有已登记资产库。
- `skill-studio scan [--target <codex,claude,antigravity,agents> | --all-targets] [--project <dir>...]`
  - 纯只读扫描宿主与已登记项目目录，输出当前库受管、其他已登记库受管、外部链接与外部实体目录清单。
- `skill-studio asset list [--kind <native|adapted|external|composite>] [--search <query>] [--include-archived]`
  - 查询当前资产库资产（支持按中文名称、标签、用途、备注与英文 `skillName` 过滤）。
- `skill-studio asset meta <asset-id> [--zh-name <str>] [--purpose <str>] [--category <str>] [--tag <t>...] [--notes <str>]`
  - 更新本地个人知识元数据（不影响上游内容或版本锁）。
- `skill-studio asset review [--mark-reviewed <asset-id>]`
  - 输出定期回顾清单（展示收藏、查看、更新、人工复核及经核实调用状态，无证据标为 `unknown`）或标记已复核。
- `skill-studio asset archive <asset-id> [--disable]` / `skill-studio asset unarchive <asset-id>`
  - 归档（默认保留原启用状态；附加 `--disable` 时先做反向依赖阻断检查）或恢复日常维护视图。
- `skill-studio asset remove <asset-id> [--dry-run]`
  - 从当前资产库及受管存储移除指定资产；当该资产在已知宿主/项目目标仍处于受管启用状态或仍被组合工作流依赖引用时拒绝移除并列出启用位置/引用方（退出码 `2`）。

### 2.2 来源关注、按需收藏与多宿主启停（P1）

- `skill-studio source add <github-url-or-local-dir> [--follow | --no-follow] [--ref <branch-or-tag>]`
  - 登记来源并返回可发现的 Skill 清单（不自动收藏或启用）。
- `skill-studio source list` / `skill-studio source refresh [<source-id>]` / `skill-studio source unfollow <source-id>`
  - 查看已关注来源、发现新增 Skill、取消关注（不影响已收藏项更新检查）。
- `skill-studio collect <source-id-or-locator> --skill <skill-name> [--skill <skill-name>...] [--dry-run]`
  - 按需收藏指定子集进入当前资产库与受管存储，宿主目录零变更；允许与既有资产同名并存（生成独立 `assetId`）。
- `skill-studio enable <asset-id> [--target <hosts> | --all-targets] [--scope <global|project>] [--project <dir>] [--mode <stable|dev>] [--switch-conflict] [--dry-run]`
  - 预览或执行启用：共享物理目录自动去重并报告联动宿主；当目标被另一受管同名资产占用时，未传 `--switch-conflict` 返回冲突预览与非零退出码，显式传入 `--switch-conflict`（或桌面确认）且无活跃工作流绑定阻断时一步原子切换；目标被未接管外部资产占用时一律拒绝覆盖。
- `skill-studio disable <asset-id> [--target <hosts> | --all-targets] [--scope <global|project>] [--project <dir>] [--dry-run]`
  - 仅移除确认归属当前受管资产的链接；若仍被目标上已启用组合工作流引用则拒绝并列出引用者。
- `skill-studio project register <dir> [--name <display-name>]` / `skill-studio project unregister <project-id|dir>` / `skill-studio project list`
  - 登记、移除或列出纳入项目级扫描与启停矩阵的本地业务项目目录。

### 2.3 更新检查、策略控制与版本回退（P1）

- `skill-studio update check [<asset-id>...]`
  - 单资产子路径粒度只读更新检查，返回当前版本、候选版本、文件差异摘要及失败分类（区分 `up-to-date` 与 `check-failed`）。
- `skill-studio update policy <asset-id|global> <standard|cautious|locked|paused|inherit>`
  - 设置全局默认或单资产覆盖更新策略（另支持 `--skip-candidate <tree-sha>` 与 `--snooze <hours>`）。
- `skill-studio update apply [<asset-id>... | --batch] [--dry-run]`
  - 按策略执行单项或批量安全更新：跳过本地篡改项、单项失败自动保持原可用版本、保持原启用范围，并输出受影响组合工作流报告。
- `skill-studio rollback <asset-id> --to <revision-sha-or-snapshot-id> [--dry-run]`
  - 单资产精确历史版本或稳定快照回退；恢复材料缺失或摘要不符时阻断报错。

### 2.4 开发/稳定快照、外部导入接管、健康诊断与离线备份（P2）

- `skill-studio asset create <skill-name> [--kind <native|composite>] [--mode <handwritten|visual>] [--description <text>] [--dry-run]`
  - 在当前资产库新建自研或组合工作流资产（分配独立 `ast_<ulid>`，首个同名落盘 `skills/<skill-name>`，重名落盘 `variants/<asset-id>/<skill-name>`）。
- `skill-studio asset fork <asset-id> [--name <skill-name>] [--dry-run]`
  - 基于只读第三方原版或既有资产派生拥有独立 `ast_<ulid>` 与版本历史的本地改编副本（`adapted`）。
- `skill-studio snapshot publish <asset-id> [--label <ver>] [--note <text>]` / `skill-studio snapshot list <asset-id>`
  - 从自研/改编开发源码冻结发布新稳定快照（不触发 Git commit/push）。
- `skill-studio external inspect <install-path>`
  - 查看外部安装来源证据与可信度（`verified` | `probable` | `unverified`），已核实项可加 `--check-upstream` 做只读检查。
- `skill-studio external import <install-path> [--dry-run]`
  - 建立独立资产副本（原宿主外部安装保持不变）。
- `skill-studio external adopt <install-path> [--confirm-plan] [--dry-run]`
  - 生成接管迁移计划并在显式确认后执行可回滚原地接管（本地存在差异默认存为 `adapted`；受保护/不可安全解除项直接阻断）。
- `skill-studio doctor [--target <hosts> | --all-targets] [--project <dir>...] [--fail-on-issues]`
  - 只读输出六类健康异常诊断报告。
- `skill-studio backup export --out <archive-path>`
  - 导出零认证凭据、带全文件 SHA-256 校验清单的完整离线备份包。
- `skill-studio backup restore (--from <archive-path> | --from-lock) [--asset <asset-id>...] [--rebind-hosts] [--dry-run]`
  - 校验完整性后执行离线备份包全量/单项恢复（`--from`），或严格按当前资产库 `collections.lock.json` 执行锁定版本精确恢复（`--from-lock`，严禁静默升级至最新版）；换机恢复未显式确认 `--rebind-hosts` 前绝不自动写入宿主目录。

### 2.5 组合工作流编排与可选 Git 同步（P3）

- `skill-studio workflow validate <asset-id>` / `skill-studio workflow compile <asset-id> [--dry-run]`
  - 校验两层组合 DAG 与绑定完整性；从 `workflow.spec.json` 生成标准 `SKILL.md`（检测到外部手改冲突时阻断并输出 diff）。
- `skill-studio workflow bind <workflow-asset-id> --slot <slot-key> --target-asset <asset-id>`
  - 显式建立本机具体 `assetId` 绑定。
- `skill-studio workflow impact <asset-id>`
  - 查询任意底层资产的直接与间接工作流引用树。
- `skill-studio git status` / `skill-studio git diff` / `skill-studio git commit --files <f...> -m <msg>` / `skill-studio git pull` / `skill-studio git push`
  - 可选受控 Git 资产库同步，复杂合并冲突时返回冲突退出码并停止自动操作。

### 2.6 存量仓库无损迁出预演（Polish / `FR-026`）

- `skill-studio cutover-plan --from-repo <dir> --to-library <dir> [--dry-run]`
  - 生成存量仓库 `skills/*` 及已生效受管软链接向独立个人资产库无损迁出的只读核验清单与回滚映射单（未获人工拆仓确认前零文件改动）。

---

## 3. 统一 JSON 输出信封与确定性退出码

### 3.1 JSON 输出信封（`--json`）

```json
{
  "ok": true,
  "command": "enable",
  "dryRun": true,
  "activeLibraryId": "lib_01J...",
  "data": {},
  "warnings": [],
  "errors": []
}
```

### 3.2 退出码契约

| 退出码 | 含义 |
| --- | --- |
| `0` | 操作（或预览 / 只读检查）全部成功完成 |
| `1` | 参数非法、Schema 校验失败或目标对象不存在 |
| `2` | 预检冲突阻断（同名位置冲突、未接管外部资产保护、活跃依赖引用阻断、外部编辑冲突或受保护路径拒接管） |
| `3` | 部分或全部上游网络/恢复材料获取失败（原有可用版本已完整保留） |
| `4` | `doctor --fail-on-issues` 检出健康异常，或 Git 存在未解决合并冲突 |
