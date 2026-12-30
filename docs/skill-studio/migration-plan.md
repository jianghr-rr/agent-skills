# 存量 `skills/*` 向独立个人资产库无损迁出方案与分步回滚手册

**关联规格**: [Skill Studio PRD](PRD.md)（解除 `B-02`） · [项目宪章 v2.0.0](../../.specify/memory/constitution.md) · [ADR-0009](../adr/0009-library-separation-and-four-layer-storage.md) · [ADR-0010](../adr/0010-expanded-managed-targets-and-safe-adoption.md)  
**当前执行状态**: **只读预演就绪（存量 `skills/*` 保持 100% 原封不动，待用户正式确认后再执行拆仓切换）**

---

## 1. 设计目标与硬性安全边界（对齐 `FR-026`）

依据项目宪章第一原则（软件与资产物理分离）与 `FR-026` 两步演进策略：

1. **过渡期同仓物理隔离共存（当前状态）**：Skill Studio 软件工程（`packages/*`、`apps/desktop`）与存量通用资产（`skills/*`、`evals/*`、`src/`）分目录物理隔离共存，`pnpm verify` 保持既有 5 个通用 Skill 的严格门禁与外部已生效受管软链接**零中断、零改动**。
2. **正式拆仓前置准入门禁**：仅当用户审阅只读迁出预演清单（`skill-studio cutover-plan`）并显式批准拆仓时间点后，方可执行向独立个人资产库的迁出与软链原子切换；在此之前，**严禁移动、重命名或删除本仓库 `skills/*` 中的任何文件**。
3. **研发专用工具技能严格隔离**：本仓库 `.agents/skills/speckit-*` 与 `.claude/skills/speckit-*` 属于仓库内部 Spec-First 研发维护工具，**严禁**迁入个人资产库、应用受管存储或软链到全局宿主目录。

---

## 2. 存量资产分类与目标独立资产库映射清单

| 存量资产路径 | 当前版本 | 推荐入库类型 (`kind`) | 判定依据 | 评估基线（独立隔离于运行时包外） | 目标个人资产库 L1 路径 |
| --- | --- | --- | --- | --- | --- |
| `skills/frontend-init` | `0.7.0` | `native`（自研） | 本仓原生自研脚手架/审计技能 | `evals/frontend-init/evals.json` | `<personal-library>/skills/frontend-init` |
| `skills/logging` | `0.2.0` | `native`（自研） | 本仓原生自研日志工程技能 | `evals/logging/evals.json` | `<personal-library>/skills/logging` |
| `skills/brainstorming` | `0.1.0` | `adapted`（本地改编） | 含 `references/upstream-attribution.md` 上游溯源与本地工程化改造 | `evals/brainstorming/evals.json` | `<personal-library>/skills/brainstorming` |
| `skills/grill-with-docs` | `0.1.0` | `adapted`（本地改编） | 含 `references/upstream-attribution.md` 双快照融合与本地只读护栏 | `evals/grill-with-docs/evals.json` | `<personal-library>/skills/grill-with-docs` |
| `skills/to-prd` | `0.1.0` | `adapted`（本地改编） | 含 `references/upstream-attribution.md` 上游溯源与四要素发布门禁 | `evals/to-prd/evals.json` | `<personal-library>/skills/to-prd` |

> **目标独立资产库选址要求**：`--to-library <dir>` **必须**位于本软件工程仓库目录之外（例如独立的个人资产目录或独立个人 Git 仓库），若指向本仓库内部子目录，`cutover-plan` 将直接以 `CONFLICT_BLOCKED`（退出码 `2`）阻断。

---

## 3. 只读迁出预演与核验流程（零副作用）

在终端运行 `cutover-plan` 生成当前设备真实软链接指向与 `treeSha256` 核验映射单（全程只读，不创建目标目录，不修改任何宿主目录）：

```bash
pnpm studio:build:packages

# 输出人类可读只读预演报告
node packages/cli/dist/bin.js cutover-plan \
  --from-repo . \
  --to-library ../my-personal-skills-library \
  --dry-run

# 输出机器可读 JSON 映射单（含每个 Skill 的 treeSha256 与每条已启用软链接的 rollbackLinkTarget）
node packages/cli/dist/bin.js cutover-plan \
  --from-repo . \
  --to-library ../my-personal-skills-library \
  --dry-run \
  --json > /tmp/skill-studio-cutover-manifest.json
```

预演清单自动核验以下四项指标：
1. **完整性摘要**：计算并记录 5 个存量 Skill 目录的确定性 `treeSha256`；
2. **工具隔离清单**：显式列出已排除的 `.agents/skills/speckit-*` 与 `.claude/skills/speckit-*`；
3. **历史软链映射**：扫描 `~/.codex/skills`、`~/.claude/skills`、`~/.gemini/config/skills`、`~/.agents/skills` 及已登记项目中当前指向 `<repo>/skills/<name>` 的软链接，生成逐条 `rollbackLinkTarget`；
4. **计划摘要指纹**：生成确定性 `planDigest`，确保实际执行前若现场发生变化可立即检出漂移。

---

## 4. 经用户确认后的正式无损迁出步骤（五步原子切换法）

仅在用户审阅上述 `cutover-manifest.json` 并确认执行迁移后，按以下顺序操作：

1. **初始化独立个人资产库（暂不删除原仓 `skills/*`）**：
   ```bash
   node packages/cli/dist/bin.js library init ../my-personal-skills-library --name "Personal Skills" --activate
   ```
2. **无损导入或显式接管存量资产并核对 `treeSha256`**：
   - 若某存量 Skill 尚未在宿主建立软链接：将其源码目录原样复制入库或通过本地来源关联导入，并发布初始稳定快照 `v0.1.0` / 对应语义版本标签；
   - 若某存量 Skill 已在宿主目录通过历史软链启用：使用 `skill-studio external adopt <install-path> --confirm-plan`（或在桌面端“健康检查 / 技能库 — 外部安装”审阅迁移计划后确认接管），由引擎在 `staging/adopt-rollback/` 做好现场备份后原子切换为指向新受管稳定快照的软链接。
3. **迁移模型行为评估基线 `evals/<skill-name>/`**：
   - 将 `evals/{frontend-init,logging,brainstorming,grill-with-docs,to-prd}` 同步保存至个人资产库配套的 `evals/` 目录（严格保持在单个 Skill 运行时目录之外）。
4. **导出首份零凭据离线完整备份包并巡检**：
   ```bash
   node packages/cli/dist/bin.js doctor --all-targets --fail-on-issues
   node packages/cli/dist/bin.js backup export --out ../personal-skills-initial.skillstudio-backup.tar.gz
   ```
5. **观察期确认后再收口软件工程仓**：
   - 在 Codex、Claude Code、Google Antigravity 真实会话中确认已启用技能加载正常后，再于独立 PR 中移除软件工程仓内的过渡期 `skills/*` 副本，完成纯软件工程仓库收口。

---

## 5. 分步应急回滚手册（任意阶段 100% 可逆）

若在步骤 2–4 任意环节发现异常，无需访问任何网络即可在 1 分钟内完整回滚至迁移前状态：

1. **阶段 A（仅执行了 `cutover-plan` 或未改宿主软链的副本导入）**：
   - 宿主目录未发生任何变更；直接切回或移除新建的 `../my-personal-skills-library` 目录即可，原环境 0 影响。
2. **阶段 B（已切换部分或全部宿主软链接，需立即切回原仓库 `skills/*`）**：
   - 由于观察期内原仓库 `skills/*` 完整保留，直接依据预演保存的 `/tmp/skill-studio-cutover-manifest.json` 中每条 `symlinkSwitchMappings` 的 `rollbackLinkTarget` 切回原软链，或在原仓库根目录执行：
     ```bash
     # 先在 Skill Studio 停用新库受管软链
     node packages/cli/dist/bin.js disable <asset-id> --target <hosts>

     # 使用原仓库生命周期命令按原目标重新挂回软链并体检
     pnpm skills:install <skill-name> --target <hosts>
     pnpm skills:doctor
     ```
3. **阶段 C（接管中途意外中断）**：
   - `executeAdopt` 内置 `staging/adopt-rollback/<opId>` 事务回滚保护，任何步骤抛出异常时已自动还原原宿主目录现场；执行 `skill-studio doctor --all-targets` 核验 `totalIssues === 0` 即可确认现场无残留悬空链接。
