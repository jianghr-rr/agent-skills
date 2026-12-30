# Desktop IPC & Observable UI Contract (`apps/desktop`)

**Date**: 2026-12-30  
**Spec**: [../spec.md](../spec.md) (`FR-001`, `FR-022`, `FR-023`, `E2E-01`～`E2E-11`)

本文档定义桌面应用渲染进程（Renderer）与主进程（Main Process → `@skill-studio/engine`）之间的类型化 IPC 通道边界，以及端到端验收所依据的用户可观察界面契约（不锁定具体视觉样式类名）。

---

## 1. 安全边界与 IPC 传输规范

1. **进程隔离**：Electron BrowserWindow 强制开启 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；仅通过 `preload` 脚本挂载只读命名空间 `window.skillStudio`。
2. **单一业务真相**：渲染进程不直接操作文件系统、SQLite 或网络；所有查询与变更请求经 `ipcRenderer.invoke(channel, payload)` 发送至主进程，由主进程先通过 `@skill-studio/shared` Zod Schema 校验入参，再调用 `@skill-studio/engine` 对应用例函数。
3. **两步显式确认契约**：凡涉及宿主启用/切换、批量更新、版本回退、外部接管、备份覆盖恢复、可视化编译覆盖外部改动、Git 提交/推送的通道，均提供配对的 `plan*`（零写入预览，返回影响宿主、联动共享目录、受影响工作流与冲突警告）与 `execute*`（携带预览计划指纹 `planDigest` 执行，若现场状态在预览后已漂移则拒绝执行并要求重新预览）。

---

## 2. IPC 通道分组清单

| 领域模块 | 只读查询 / 预览通道（零写入） | 确认执行通道（需显式用户动作） |
| --- | --- | --- |
| **资产库与多库切换** | `library:list`, `library:getActive`, `dialog:pickDirectory` | `library:init`, `library:open`, `library:switchActive` |
| **扫描与技能库** | `scan:hosts`, `asset:list`, `asset:getDetail`, `asset:listReviewQueue`, `asset:planRemove` | `asset:updatePersonalMeta`, `asset:markReviewed`, `asset:archive`, `asset:unarchive`, `asset:executeRemove` |
| **来源与收藏** | `source:list`, `source:inspectLocator`, `source:listDiscoveries`, `auth:getGitHubStatus` | `source:add`, `source:setFollowed`, `source:refresh`, `collect:plan`, `collect:execute`, `auth:saveKeychainToken`, `auth:clearKeychainToken` |
| **宿主启停与项目** | `host:listMatrix`, `project:list`, `enablement:plan` | `project:register`, `project:unregister`, `enablement:execute` |
| **更新与版本回退** | `update:check`, `update:getDiff`, `update:planBatch`, `rollback:listHistory` | `update:setPolicy`, `update:skipCandidate`, `update:snooze`, `update:execute`, `rollback:execute` |
| **自研快照与编辑器** | `editor:readTree`, `editor:readFile`, `editor:diffDevVsStable`, `snapshot:list` | `asset:createNative`, `asset:forkAdapted`, `editor:saveFile`, `editor:openExternal`, `snapshot:publish` |
| **外部导入与接管** | `external:list`, `external:inspectProvenance`, `external:checkUpstreamReadonly`, `external:planAdopt` | `external:importCopy`, `external:executeAdopt` |
| **组合工作流（P3）** | `workflow:getSpec`, `workflow:previewCompiled`, `workflow:getDependencyGraph`, `workflow:getImpact` | `workflow:saveSpec`, `workflow:bindDependency`, `workflow:resolveExternalConflict` |
| **健康检查与备份** | `doctor:run`, `backup:inspectArchive`, `cutover:plan` | `backup:export`, `backup:planRestore`, `backup:executeRestore` |
| **Git 同步助手（P3）** | `git:getStatus`, `git:getFileDiff` | `git:commitSelected`, `git:pull`, `git:push` |

---

## 3. 八大功能视图可观察行为契约（E2E 验收锚点）

| 导航模块 | 用户可观察的核心状态与动作边界 |
| --- | --- |
| **概览 Overview** | 展示当前活动资产库名称与切换入口（显示是否关联 Git，非 Git 目录无错误阻断）、资产分类统计、待处理更新提醒数、健康异常提醒数及待定期回顾资产入口（`E2E-01`、`E2E-07`） |
| **技能库 Library** | 支持按“全部 / 自研 / 第三方 / 本地改编 / 组合工作流 / 外部安装 / 已归档”筛选；全文搜索同时命中中文名称、标签、个人备注与英文名；详情页明确区分只读原版与可编辑资产，自研/改编资产清晰展示“开发源码状态”与“当前生效稳定快照版本”及“发布稳定快照”按钮（`E2E-05`、`E2E-07`） |
| **来源 Sources** | 支持粘贴 GitHub 地址或选择本地目录解析可用 Skill；独立展示“关注来源”“勾选部分收藏”“收藏并可选前往启用”；取消关注后已收藏项仍在更新中心受管（`E2E-02`） |
| **宿主管理 Agents** | 展示 OpenAI Codex、Anthropic Claude Code、Google Antigravity、共享 `agents` 及已登记项目的启用矩阵；区分“已安装 / 已启用 / 宿主实际加载（未知时显式标为未知）”及“其他已登记库受管”标记；启停确认弹窗强制展示共享物理目录联动宿主、受管同名一步切换影响或外部未接管冲突阻断（`E2E-02`、`AC-09`、`AC-10`） |
| **更新中心 Updates** | 展示可更新项、文件级差异对比、单资产/全局四级策略选择器（标准/谨慎/锁定/暂停）、跳过版本与稍后处理动作；批量更新前展示受影响宿主与组合工作流，执行后分栏汇总“成功 / 跳过（含本地修改保护） / 失败（区分网络或限流，非已是最新）”并提供单资产历史版本回退入口（`E2E-03`、`E2E-10`） |
| **健康检查 Doctor** | 默认只读展示六类异常分组（失效受管链接、失效外部链接、外部实体/链接冲突、重复物理副本、宿主优先级遮蔽、缺失/同名依赖冲突）及外部资产的“来源证据可信度 + 导入副本 + 预览并显式接管”入口（`E2E-04`、`AC-24`） |
| **工作流 Workflows（P3）** | 提供阶段拖拽排序与表单配置（目标、输入输出、人工确认、停止条件）、可移植依赖槽位与本机候选资产显式绑定选择器、两层嵌套/环路实时校验提示、生成标准 `SKILL.md` 预览及外部修改差异冲突裁决弹窗（`E2E-06`） |
| **设置 Settings** | 提供多资产库登记与活动库切换、运行期检查周期/快照保留数/回顾阈值配置、系统钥匙串 GitHub 令牌配置状态（不回显明文）、无凭据离线备份导出/恢复向导（换机恢复强制重新确认目标宿主）及可选 Git 文件级勾选提交/拉取/推送面板（遇合并冲突立即停机提示外部处理）（`E2E-08`、`E2E-11`） |
