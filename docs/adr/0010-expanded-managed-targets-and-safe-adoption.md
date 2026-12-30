# ADR-0010：扩展受管来源、受管同名原子切换与显式外部接管安全协议

- **状态**：已采纳（2026-12-30）
- **关联**：[总体架构](../architecture.md) · [多宿主兼容性矩阵](../host-compatibility.md) · 继承并局部替代 [ADR-0003](0003-safe-symlink-lifecycle-and-targets.md)、继承 [ADR-0005](0005-multi-host-adapter-and-antigravity-support.md)

## 背景

[ADR-0003](0003-safe-symlink-lifecycle-and-targets.md) 规定合法受管软链接仅能指向本仓库 `skills/<name>`，遇到任何既有链接或目录一律拒写。在 Skill Studio 管理多个本地个人资产库、第三方受管原版、自研稳定快照以及纳管用户历史外部安装的场景下，需要明确扩展后的合法受管来源边界、同名受管资产切换规则与外部资产接管（`Adopt`）安全红线。

## 决策

1. **扩展合法受管来源与多库归属识别**：
   - 合法受管启用目标扩展为：(a) 当前或已登记用户资产库源码目录（`dev` 联调模式）、(b) 应用受管第三方原版生效指针（`managed-store/external/<assetId>/current/<skillName>`）、(c) 应用受管自研/改编稳定快照生效指针（`managed-store/snapshots/<assetId>/current/<skillName>`）。
   - 宿主现场扫描继续以 `lstat + readlink + realpath` 为唯一事实依据，精确区分 `managed-active-library`、`managed-other-library`（本机其他已登记非活动资产库受管，禁止在当前库常规批量操作中越库修改）、`external-symlink`、`external-directory`、`stale-managed-symlink` 与 `broken-external-symlink`。
2. **同名安装位置冲突分流**：
   - 当目标宿主目录已被**本平台当前活动库另一受管同名资产**占用且无活跃组合工作流精确绑定阻断时，允许用户在审阅切换影响预览并显式确认（CLI `--switch-conflict` / 桌面弹窗确认）后一步原子切换软链接；
   - 当目标被未接管外部资产、其他已登记库资产或被活跃工作流绑定的资产占用时，普通启用操作一律拒绝覆盖（退出码 `2`）。
3. **导入（`Import`）与显式原地接管（`Adopt`）准入协议**：
   - `Import` 仅创建独立 `ast_<ulid>` 受管副本，原外部安装 100% 保持原状；
   - `Adopt` 必须同时满足：(1) 非受保护路径（严禁接管 `speckit-*`、系统内置或只读路径）且原外部管理关系可安全解除；(2) 用户显式确认完整迁移计划（含 `planDigest` 防现场漂移）；(3) 先完整备份原目标至 `staging/adopt-rollback/<opId>`，存在本地差异时默认落盘为 `adapted` 资产，任一步骤失败 100% 自动还原原现场。

## 继承与局部替代说明

- **继承保留**：完整继承 [ADR-0005](0005-multi-host-adapter-and-antigravity-support.md) 的三端宿主（OpenAI Codex、Anthropic Claude Code、Google Antigravity）与 `agents` 路径注册表、共享物理目录去重、遮蔽判定及真实 `HOME` 隔离测试红线（绝不将 Google Antigravity 与 Gemini CLI 混为一谈）。
- **局部替代**：扩展 ADR-0003 中“受管目标仅限本仓 `skills/<name>`”的范围，并在保留“未接管外部资产严禁普通启用覆盖”底线的前提下，新增显式确认后的受管同名原子切换与带回滚保护的独立 `Adopt` 流程。
