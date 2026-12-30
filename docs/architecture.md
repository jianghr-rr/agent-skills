# agent-skills 总体架构与技术设计

> **状态**：正式生效（v2.0 更新于 2026-12-21；覆盖当前已落地实现与 M1–M6 目标演进）  
> **适用范围**：`agent-skills` 仓库基础设施、多宿主兼容层、生命周期 CLI、三层质量保障与通用 Skills 的长期演进。  
> **关联文档**：[多宿主兼容性矩阵](host-compatibility.md) · [实施路线](roadmap.md) · [Skill 编写规范](skill-authoring.md) · [v2 升级详细设计包](v2-upgrade/03-target-architecture-and-standards.md)

---

## 1. 背景与总体定位

本仓库用于集中研发、验证、评估、管理和分发可跨项目复用的个人通用 Agent Skills，遵循 [Agent Skills 开放规范](https://agentskills.io)，采用**单一权威源码、最小多宿主适配**架构，同时面向 **OpenAI Codex**、**Anthropic Claude Code** 与 **Google Antigravity** 三端兼容，并保持开源友好、可平滑适配 `skills.sh` 等独立分发体系。

### 核心设计原则

1. **单一权威源码**：每个通用 Skill 唯一维护在扁平目录 `skills/<name>/`，严禁按宿主复制多套副本。
2. **产品与研发工具严格隔离**：`skills/` 仅放对外产品 Skill；本仓开发专用 `speckit-*` 隔离在 `.agents/skills/` 与 `.claude/skills/`，绝不进入全局目录。
3. **跨宿主最小契约**：以 `agentskills.io` 为公共契约，差异通过路径映射、可选元数据与轻量适配解决，正文禁止硬编码单宿主语法。
4. **独立可移植、依赖解耦**：零本机绝对路径、零业务私有知识、脚本为自包含 ESM `.mjs`（兼容 Node `>= 22.13`），脱离管理仓库即可独立运行。
5. **渐进式上下文加载**：`SKILL.md` 聚焦意图决策与流程编排（建议 ≤ 500 行），细则拆入 `references/`，确定性操作下沉到 `scripts/`。
6. **无损安全生命周期**：默认幂等、冲突拒写、仅操作受管资产；全部自动化测试在临时隔离 `HOME` / 临时项目目录执行。
7. **克制与一致性**：坚持 KISS、DRY、YAGNI 与 Spec-Driven Development，全仓设计文档默认使用中文。

---

## 2. 五大领域架构分层

仓库划分为五个单向解耦的领域（详细目标图与内部重构拆分方案见 [v2 目标架构设计](v2-upgrade/03-target-architecture-and-standards.md)）：

| 领域 | 对应目录 | 核心职责 | 边界约束 |
| --- | --- | --- | --- |
| **1. Skill 产品层** | `skills/<name>/` | 对外分发的通用 Skill 运行时包（`SKILL.md`、`package.json`、`CHANGELOG.md`、`agents/`、`references/`、`scripts/`、`assets/`、`adapters/`） | 零管理仓反向依赖、零 `devDependencies`、零未内联外部运行时 `dependencies` |
| **2. Skill 管理层** | `src/` | CLI、多宿主路径/能力适配、生命周期管理、Zod Schema 与 Tier 1 静态校验器 | 不侵入 Skill 运行时；仅面向 `skills/` 操作 |
| **3. Skill 研发工具层** | `.specify/`、`specifyw`、`tools/spec-kit/`、`.agents/skills/`、`.claude/skills/`、`.githooks/` | Spec Kit 隔离环境、三端研发工作流与本地 Git 防护 | 严格属于研发期依赖，最终用户使用通用 Skill 无需安装 Spec Kit |
| **4. 质量保障层** | `tests/`、`fixtures/`、`evals/`、`.github/workflows/` | Tier 1 确定性检查、Tier 2 隔离生成物验证、Tier 3 模型行为评估与 CI 门禁 | 三层检查严禁互相替代；真实宿主实测与模拟测试严格区分 |
| **5. 文档与规格层** | `AGENTS.md`、`README.md`、`docs/`、`specs/` | 项目宪章、总体架构、兼容性矩阵、ADR、编写标准与各 Feature 规格 | 单一事实来源，避免多处重复维护 |

---

## 3. 全局 Skill、本仓工具 Skill 与业务项目 Skill 边界

| 类别 | 权威存放位置 | 分发与作用域 | 允许包含的内容 | 明确禁止 |
| --- | --- | --- | --- | --- |
| **通用 Skill 产品** | `agent-skills/skills/<name>/` | `pnpm skills:install` 安装到目标宿主；兼容 `skills.sh` 独立分发 | 跨项目通用的工作流、规范、模板、自包含脚本与适配器 | 业务私有知识、团队内网地址、凭据、本机绝对路径、单宿主硬编码语法 |
| **本仓开发工具 Skill** | `agent-skills/.agents/skills/`（Codex + Antigravity 共用）与 `.claude/skills/`（Claude Code） | 仅在本仓开发时使用 | `speckit-*` 与本仓研发辅助技能 | 软链至全局目录、混入 `skills/` |
| **业务项目专属 Skill** | 各业务仓库 `.agents/skills/` 或 `.claude/skills/` | 随业务仓库 Git 分发 | 业务领域知识、私有 API、部署拓扑、业务宪章 | 写入本仓 `skills/` |

---

## 4. 技术栈与目录结构

### 4.1 工程技术栈（已落地且稳定）

| 类别 | 选型 | 理由与约束 |
| --- | --- | --- |
| 运行时与模块 | Node.js `>= 22.13`、全仓 ESM（`"type": "module"`） | 原生 `node:fs` / `node:path` / `node:child_process`，兼容 Skill 自包含脚本 |
| 语言与类型 | TypeScript（`strict: true`、`noUncheckedIndexedAccess: true`、`isolatedModules: true`、`verbatimModuleSyntax: true`） | 管理 CLI 与校验器严格类型保障 |
| 包管理与工作区 | `pnpm`（`pnpm-workspace.yaml` 仅管理 `skills/*`），**不引入 Turborepo** | 支撑 Changesets 每 Skill 独立版本，保持轻量低开销（ADR-0002） |
| 格式与 Lint | Biome | 统一格式化、Lint 与 import 排序，不混用 ESLint/Prettier |
| 测试与校验 | Vitest (`passWithNoTests: false`) + Zod v4 | Vitest 运行单测与隔离集成测试；Zod 强校验外部清单与 Frontmatter |
| 版本管理 | Changesets（`privatePackages.version: true`） | 按 Skill 独立语义化版本与 `CHANGELOG.md` |
| 治理与门禁 | 隔离 Spec Kit（`specify-cli==1.2.5` + `./specifyw` + `.venv-speckit/`）、`.githooks/`（可选 `lefthook.yml`）、GitHub Actions | 本地与 CI 门禁一致，最小只读权限 |

### 4.2 当前目录与 v2 演进对照

```text
agent-skills/
├── AGENTS.md                       # 三端 Agent 协作单一事实来源
├── CLAUDE.md -> AGENTS.md          # Claude Code 软链接
├── README.md                       # 使用者入口
├── LICENSE                         # MIT
├── package.json / pnpm-workspace.yaml / tsconfig*.json / biome.json / vitest.config.ts
├── specifyw                        # 项目内隔离 Spec Kit 包装脚本
├── .agents/skills/                 # 本仓研发工具 Skill（Codex + Antigravity）
├── .claude/skills/                 # 本仓研发工具 Skill（Claude Code）
├── .changeset/                     # Changesets 配置与待消费变更单
├── .githooks/ & lefthook.yml       # 本地安全与提交规范钩子
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                  # Tier 1 必过 CI 门禁
│   │   └── skill-artifact-verify.yml # Tier 2 隔离生成物验证
│   └── rulesets/main-protection.json
├── .specify/                       # 项目宪章（v1.1.0）、模板、脚本与集成清单
├── tools/spec-kit/                 # 固定 specify-cli 版本与三端使用说明
├── skills/                         # 对外通用 Skill 产品（当前含 frontend-init v0.4.0）
├── src/                            # 管理层源码（当前：cli/ lib/ schemas/ validators/；M2-M3 拆出 core/ hosts/ lifecycle/）
├── evals/                          # 模型行为评估用例（与运行时分发彻底分离）
├── tests/                          # Vitest 确定性单测与隔离环境测试
├── fixtures/                       # 正/反例校验夹具
├── docs/                           # 长期架构、兼容性矩阵、规范、路线、ADR 与专题设计
└── specs/                          # Spec Kit 规格档案（002-006 历史，008+ v2 升级）
```

---

## 5. Skill 生命周期管理与多宿主演进

### 5.1 命令契约（严格区分当前已实现与 v2 规划项）

| 命令 | 当前已实现能力 | v2 规划增强（里程碑） |
| --- | --- | --- |
| `pnpm skills:create <name>` | 生成 `SKILL.md`、极简 `package.json`、`agents/openai.yaml` 与 `evals/<name>/evals.json`；支持 `--user-invoked`、`--description`、`--dry-run`、`--json` | M3（`010`）：`--kind` 类型模板、`yaml.stringify()` 生成、去除冗余 `.gitkeep` |
| `pnpm skills:list` | 列出 `skills/` 中所有 Skill、版本、调用模式及在目标目录的链接状态；支持 `--target`、`--json` | M2（`009`）：纳入 `antigravity`、`--all-targets`、`--scope global\|project` |
| `pnpm skills:install [names... \| --all]` | 幂等软链接安装（当前默认 `codex,claude`，可选 `agents`），冲突拒写；支持 `--dry-run`、`--json` | M2（`009`）：新增 `--target antigravity`、`--all-targets`、`--scope project` 同路径去重；M3（`010`）：安装前校验、全量预检与部分失败回滚、Windows `junction` |
| `pnpm skills:uninstall [names... \| --all]` | 仅移除确认指向本仓 `skills/<name>` 的受管链接及失效受管链接；支持 `--target`、`--dry-run`、`--json` | M2（`009`）：支持 `antigravity` 与 `--scope project` |
| `pnpm skills:validate [name...]` | 执行 Tier 1 静态结构、策略同步、链接、绝对路径、密钥、脚本与 evals 校验；支持 `--json` | M4（`011`）：补齐 `--strict`、全文本扫描、孤儿目录与内部软链拦截、跨宿主语法警告 |
| `pnpm skills:doctor` | 默认只读巡检 `codex,claude,agents` 中的受管/失效/外部链接与跨目标重复；支持 `--target`、`--json` | M2–M3（`009`/`010`）：纳入 `antigravity`、优先级遮蔽诊断与 `--fail-on-issues` 非零退出码 |
| `pnpm skills:version-sync [name...]` | 以 `package.json` 为唯一版本源同步 `SKILL.md` `metadata.version` 与 `evals.json`（支持 `--dry-run`、`--check`、`--no-sync-evals`、`--json`），已串联进 `pnpm changeset:version` | 已落地（M5 / `012`） |

### 5.2 所有权判定与安全底线

- 默认不引入易漂移的外部注册表，直接通过 `lstat`、`readlink` 与 `realpath` 判定目标路径归属：不存在则新建、指向本仓对应 Skill 则幂等跳过、真实文件/目录或指向仓外软链一律拒写并退出非零。
- 若 M2 前置实测表明 Antigravity 对目录软链受限，则启用官方 `skills.json` 受管 `inherits` 片段文件（`~/.gemini/config/agent-skills.managed.json`），将修改严格限定在受管条目内，绝不破坏用户原有 `skills.json` 配置（详见 [ADR-0005](adr/0005-multi-host-adapter-and-antigravity-support.md)）。

---

## 6. 三层质量保障与跨宿主四级验证

| 层级 | 覆盖内容 | 执行时机 | 阻断策略 |
| --- | --- | --- | --- |
| **Tier 1 · 确定性校验与测试** | Biome、`tsc --noEmit`、Vitest 隔离单测与集成测试、构建、`skills:validate`（M4 起补强全文本扫描、`--strict` 与 CI 安全审计） | 本地 Hooks + 每次 PR/Push CI（`ci.yml`） | 零容忍阻断 |
| **Tier 2 · 生成物验证** | 面向 `scaffold`/`automation` Skill：隔离临时目录执行生成 → 移除 Skill 引用 → 运行目标项目自身质量门禁（如 `frontend-init` G02/G06/G10） | `skill-artifact-verify.yml`（当前手动触发；M4 起接入对应 Skill 变更的 PR 自动触发） | 对应 Skill 变更必过 |
| **Tier 3 · 模型行为评估** | 基于仓库根 `evals/<skill-name>/evals.json` 验证正例、负例与边界输入触发精度、按需加载与拒写红线 | 发版前或重大重构后独立评估并归档报告 | 独立记录，严禁与 Tier 1 混淆 |

跨宿主兼容性严格按 **L1 静态兼容 → L2 隔离单测 → L3 生成物独立验证 → L4 真实宿主实测** 四级如实标注，详见 [多宿主兼容性矩阵](host-compatibility.md)。

---

## 7. 文档单一事实来源矩阵

| 文档 | 唯一职责 | 严禁重复维护的内容 |
| --- | --- | --- |
| [README.md](../README.md) | 终端使用者入口：定位、可用 Skill、常用命令与文档索引 | 内部 Spec 细节、历史 Phase 流水账 |
| [AGENTS.md](../AGENTS.md)（← `CLAUDE.md`） | 三端 Agent 协作红线、边界、Spec-First 流程与常用命令（`< 6 KB`） | 长篇架构图、单 Skill 业务细则 |
| [.specify/memory/constitution.md](../.specify/memory/constitution.md) | 最高不可违背的工程治理原则（带语义化版本） | 阶段进度或具体 CLI 参数表 |
| `docs/architecture.md`（本文） | 当前生效总体架构与长期演进设计 | 已废弃方案（历史决策放 ADR） |
| [docs/host-compatibility.md](host-compatibility.md) | 三端官方调研基准、19 项兼容性矩阵与实测状态 | 与总体架构重复的分层说明 |
| [docs/roadmap.md](roadmap.md) | 历史阶段归档、v2 里程碑状态与验收标准 | 复制各专题文档正文 |
| [docs/skill-authoring.md](skill-authoring.md) | Skill 编写标准、渐进式加载与十二项质量清单 | CLI 内部实现细节 |
| [docs/Contributing.md](Contributing.md) | 分支、Hooks、日常验证、Changesets 与 Spec Kit 协作流程 | Skill 编写细则 |
| `docs/adr/NNNN-*.md` | 不可变架构决策历史（只追加，不改写旧 ADR） | 日常使用手册 |
| `specs/<NNN>-<feature>/` | 单个 Feature 的实施规格、计划、任务与验收快照 | 替代长期维护的 `docs/` |

---

## 8. 架构决策索引（ADR）

| 编号 | 决策主题 | 状态 | 记录位置 |
| --- | --- | --- | --- |
| ADR-0001 | 扁平 `skills/` 目录组织与研发工具隔离 | 已采纳（2026-12-19） | [0001-flat-skills-layout.md](adr/0001-flat-skills-layout.md) |
| ADR-0002 | 每 Skill 独立版本与运行时依赖解耦（不引 Turborepo） | 已采纳（2026-12-19） | [0002-per-skill-versioning-and-runtime-decoupling.md](adr/0002-per-skill-versioning-and-runtime-decoupling.md) |
| ADR-0003 | 无状态安全软链接生命周期与默认安装目标 | 已采纳（2026-12-19） | [0003-safe-symlink-lifecycle-and-targets.md](adr/0003-safe-symlink-lifecycle-and-targets.md) |
| ADR-0004 | `evals/` 评估资产分离与三层质量保障 | 已采纳（2026-12-19） | [0004-evals-separation-and-three-tier-qa.md](adr/0004-evals-separation-and-three-tier-qa.md) |
| ADR-0005 | 轻量级多宿主适配器与 Google Antigravity 集成策略 | 已采纳（2026-12-21） | [0005-multi-host-adapter-and-antigravity-support.md](adr/0005-multi-host-adapter-and-antigravity-support.md) |
| ADR-0006 | Spec Kit 三端共存与多 Feature 并行隔离规范 | 已采纳（2026-12-21） | [0006-speckit-three-host-coexistence-and-parallel-features.md](adr/0006-speckit-three-host-coexistence-and-parallel-features.md) |
| ADR-0007 | 单一综合 `logging` Skill、`guidance` 分级与五层渐进式架构 | 已采纳（2026-12-21） | [0007-logging-single-skill-and-progressive-architecture.md](adr/0007-logging-single-skill-and-progressive-architecture.md) |
| ADR-0008 | 日志核心规范与适配器解耦及 Grafana + Loki + Alloy 非强制参考架构 | 已采纳（2026-12-21） | [0008-logging-layered-contracts-and-gla-reference-stack.md](adr/0008-logging-layered-contracts-and-gla-reference-stack.md) |
| ADR-0009 | 软件与资产库分离、独立资产 ID 及四层数据存储架构 | 已采纳（2026-12-30） | [0009-library-separation-and-four-layer-storage.md](adr/0009-library-separation-and-four-layer-storage.md) |
| ADR-0010 | 扩展受管来源、受管同名原子切换与显式外部接管安全协议 | 已采纳（2026-12-30） | [0010-expanded-managed-targets-and-safe-adoption.md](adr/0010-expanded-managed-targets-and-safe-adoption.md) |
| ADR-0011 | Electron 桌面应用与 CLI 共享 Node.js 核心管理引擎架构 | 已采纳（2026-12-30） | [0011-shared-node-engine-for-electron-and-cli.md](adr/0011-shared-node-engine-for-electron-and-cli.md) |
| ADR-0012 | 双轨三档技能安全质量体检引擎与便携式常用组合（Presets）分治架构 | 已采纳（2026-12-30） | [0012-dual-track-skill-audit-and-portable-presets.md](adr/0012-dual-track-skill-audit-and-portable-presets.md) |
