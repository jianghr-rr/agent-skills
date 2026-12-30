# ADR-0009：软件与资产库分离、独立资产 ID 及四层数据存储架构

- **状态**：已采纳（2026-12-30）
- **关联**：[总体架构](../architecture.md) · [Skill Studio PRD](../skill-studio/PRD.md) · 继承并局部替代 [ADR-0001](0001-flat-skills-layout.md)、[ADR-0002](0002-per-skill-versioning-and-runtime-decoupling.md)

## 背景

在早期单仓阶段（[ADR-0001](0001-flat-skills-layout.md)、[ADR-0002](0002-per-skill-versioning-and-runtime-decoupling.md)），仓库自身即为唯一通用 Skill 集合（`pnpm-workspace.yaml` 仅包含 `skills/*`，并以 `skills/<name>` 目录名作为唯一身份）。随着向本地优先的个人 Agent Skill 资产管理平台 **Skill Studio**（桌面应用 + CLI）演进，出现四项新诉求：

1. 用户无需克隆管理软件源码即可在本机任意普通目录（含非 Git 目录）创建或切换个人资产库；
2. 个人资产库内允许多个同名 Skill（不同上游来源、本地改编副本、开发态与稳定快照）同时并存；
3. 个人中文名称、标签、备注与定期回顾记录必须与上游第三方源码彻底解耦，确保上游升级零覆盖；
4. 研发过渡期内必须保证存量 `skills/*` 通用产品、质量门禁与已生效外部软链接零中断。

## 决策

1. **过渡期同仓物理隔离工作区**：`pnpm-workspace.yaml` 扩展为纳管 `packages/*`（`shared`、`engine`、`cli`）、`apps/desktop` 与过渡期原样保留的 `skills/*`；在核心导入、接管与离线备份恢复通过验收并获用户确认迁移清单前，存量 `skills/*` 与 `src/` 保持扁平结构与 `pnpm verify` 门禁零回归。
2. **独立资产身份（`ast_<ulid>`）**：平台内以 `ast_<ulid>` 作为资产唯一主键（资产库 `lib_<ulid>`、来源 `src_<ulid>`、快照 `snap_<ulid>`、版本锁 `lck_<ulid>`）。首个同名源码资产默认存放于 `<library-root>/skills/<skill-name>/SKILL.md` 以保持原生开放规范可发现性；第二个及以上同名源码变体存放于 `<library-root>/variants/<asset-id>/<skill-name>/SKILL.md`（叶子目录名始终等于 `<skill-name>`）。
3. **四层物理存储分治**：
   - **L1 · 用户资产库（`<library-root>/`）**：纯文本 Git 友好的 `skill-studio.library.json`、`sources.json`、`library-assets.json`、`collections.lock.json` 及自研/改编/组合源码；
   - **L2 · 应用受管存储（`$SKILL_STUDIO_APPDATA_DIR/managed-store/`）**：不可变的第三方原版目录（`external/<assetId>/revisions/<treeSha256>/<skillName>`）、自研稳定快照（`snapshots/<assetId>/versions/<snapId>/<skillName>`）、`current` 原子指针及 `staging/` 隔离暂存区；
   - **L3 · 本地个人数据（`$SKILL_STUDIO_APPDATA_DIR/state/personal.sqlite`）**：基于 Node.js `>= 22.13` 内置 `node:sqlite`（WAL 模式）存储多资产库登记（唯一 `is_active = 1`）、项目登记、中文个人知识元数据、回顾状态与本机依赖绑定；
   - **L4 · 现场文件系统与无凭据离线备份包**：宿主状态实时现场核验；离线备份包（`.skillstudio-backup.tar.gz`）打包 L1、L2 与 L3 个人知识 JSON，强制剥离一切认证凭据。

## 继承与局部替代说明

- **继承保留**：保留 [ADR-0001](0001-flat-skills-layout.md) 对研发专用工具（`.agents/skills/speckit-*`、`.claude/skills/speckit-*`）的严格隔离红线；保留 [ADR-0002](0002-per-skill-versioning-and-runtime-decoupling.md) 对导出标准 Skill 运行时零管理端依赖与自包含 `.mjs` 脚本的要求，以及不引入 Turborepo 的轻量工作区约束。
- **局部替代**：替代 ADR-0001 中“仅允许单一 `skills/<name>` 同名唯一主键”的限制（升级为 `ast_<ulid>` 主键 + `variants/` 变体并存），并替代 ADR-0002 中“`pnpm-workspace.yaml` 仅管理 `skills/*`”的范围限制。
