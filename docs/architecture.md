# agent-skills 总体架构与技术设计

> **状态**：Phase 0 已确认（2026-12-19）  
> **适用范围**：`agent-skills` 仓库初始化、生命周期工具、质量门禁与 `frontend-init` 等通用 Skills 的长期演进。  
> **关联文档**：[实施路线](roadmap.md) · [ADR 索引](#8-已确认的架构决策)

---

## 1. 背景与目标

本仓库用于集中研发、测试、评估和分发可跨项目复用的个人通用 Agent Skills，通过软链接方式同时供给 **Codex** 和 **Claude Code** 全局使用，并保持开源友好、可兼容 `skills.sh` 分发体系。

首期计划研发的通用 Skill 为 `frontend-init`（通用前端工程初始化，首期支持 React 和 Vue，覆盖从本地开发到发布恢复的全链路工程化标准）。

### 核心设计原则

1. 一个 Skill 只有一份权威源码。
2. 支持跨项目、跨仓库使用。
3. 兼容 Agent Skills 开放规范（`agentskills.io`）。
4. 同时兼容 Codex 与 Claude Code。
5. Skill 可独立安装、独立分发、独立升级。
6. Skill 自身运行不依赖当前仓库的绝对路径。
7. 通用 Skill 不包含任何具体业务项目的私有知识。
8. 项目专属 Skill 仍由各业务仓库自行维护。
9. `SKILL.md` 负责决策与流程编排，确定性操作交给脚本。
10. 采用渐进式上下文加载，避免 `SKILL.md` 过度膨胀。
11. 遵循 KISS、DRY、YAGNI，避免过度设计。
12. 所有设计文档与开发说明默认使用中文。

---

## 2. 业界调研与选型依据

### 2.1 官方规范、社区实践与自主设计对比

| 维度 | 官方规范 / 官方仓库 | 社区实践 | 本仓设计（选型依据） |
| --- | --- | --- | --- |
| **Skill 清单与目录** | `agentskills.io`：必填 `SKILL.md`（`name`、`description`），可选 `license`、`compatibility`、`metadata`、`allowed-tools`；可选 `scripts/`、`references/`、`assets/` 及自定义子目录 | `anthropics/skills` 强调第三人称描述、禁 XML 标签、`.skill` ZIP 打包；Claude Code 扩展 `disable-model-invocation`；`openai/skills` 使用 `agents/openai.yaml` 表达 UI 与隐式调用策略 | 以 `agentskills.io` 为最小公共契约；仅在 **user-invoked** Skill 中成对配置 `disable-model-invocation: true` 与 `agents/openai.yaml` 的 `policy.allow_implicit_invocation: false`，并由校验器强校验一致性 |
| **仓库目录组织** | `openai/skills` 分 `.system/` 与 `.curated/`；`vercel-labs/skills` 默认扫描根、`skills/`、`skills/.curated/`、`skills/.experimental/`（深度 ≤ 3）并支持 `skills.sh.json` | `mattpocock/skills` 按 `engineering/`、`productivity/`、`misc/`、`in-progress/`、`deprecated/` 分桶 | 采用**扁平 `skills/<name>/`**（仅放可交付 Skill），见 [ADR-0001](adr/0001-flat-skills-layout.md)。原因：Codex 插件清单 `skills` 仅接受单一路径且缓存时会丢弃软链接，扁平目录可同时无冗余兼容 Claude 插件、Codex 插件与 `skills.sh` |
| **安装与软链接** | 规范不强制全局路径；Claude Code 读 `~/.claude/skills/`，Codex 读 `~/.codex/skills/` | `vercel-labs/skills` 以 `~/.agents/skills/` 为 canonical 软链到各 Agent；`mattpocock/skills` 的 `scripts/link-skills.sh` 对已有真实目录执行 `rm -rf` | **拒绝照搬破坏性覆盖逻辑**。本仓 CLI 直接由 `skills/<name>` 软链至所选目标，仅凭 `lstat` + `readlink` + `realpath` 校验所有权，冲突一律拒写，见 [ADR-0003](adr/0003-safe-symlink-lifecycle-and-targets.md) |
| **版本管理** | 无统一规范 | `mattpocock/skills` 用 Changesets 单包统一版本 + 脚本同步 `plugin.json` | 采用轻量 `pnpm-workspace.yaml`（`packages: ["skills/*"]`）+ Changesets 管理**每 Skill 独立版本**，不引入 Turborepo，见 [ADR-0002](adr/0002-per-skill-versioning-and-runtime-decoupling.md) |
| **脚手架与组合** | `TanStack/cli` 采用 `create` + 可组合 add-on 契约、`.cta.json` 元数据、`--json` 输出与 `--intent` 项目级 Skill | `mattpocock/skills` 明确区分硬依赖与软依赖 | `frontend-init` 借鉴可组合适配器与无侵入检测理念，但保持零外部私有元数据强依赖（无 `.cta.json` 也可只读审计） |
| **质量与评估** | `anthropics/skills` 的 `skill-creator` 通过 `evals.json` + `run_eval.py` 测试触发精度（注意其在 CI 嵌套 `claude -p` 下受限） | 常见做法容易把静态校验与模型行为评估混为一谈 | 明确拆分**三层保障**：确定性校验/单测、生成物验证、模型行为评估；评估用例集中放在仓库根 `evals/`，见 [ADR-0004](adr/0004-evals-separation-and-three-tier-qa.md) |

### 2.2 本机环境与现状调研结论

- **工具链实测**：`node v24.4.1`（满足 `>= 22.13`）、`pnpm 11.5.2`、`git 2.39.5`、`uv` 可用；系统默认 `python3` 为 `3.9`，Spec Kit 虚拟环境须通过 `uv` 指定 `>= 3.11`。
- **全局目录现状（仅只读勘察）**：
  - `~/.agents/skills/`：3 个物理目录（`open-code-review`、`open-code-review-delegate`、`skill-recommender`）。
  - `~/.claude/skills/`：混有公司仓库软链接、指向业务仓 `.agents/skills/speckit-*` 的软链接、指向 `~/.codex/skills/` 与 `../../.agents/skills/` 的软链接，以及物理目录。
  - `~/.codex/skills/`：含 `.system/`、`ROUTING.md`、9 个物理目录以及指向外部仓库的软链接。
  - 已确认两处结构性重复/来源不一致事实：`skill-recommender` 同时存在于 `~/.agents/skills/` 与 `~/.claude/skills/`（不同时间拷贝）；`chinese-writing-coach` 在 `~/.codex/skills/` 为物理目录、在 `~/.claude/skills/` 为软链接。
- **对本仓设计的直接输入**：必须强制执行单一权威源码、冲突拒写、`doctor` 失效/重复/归属巡检，且禁止将业务仓库的 `.agents/skills/` 暴露到全局。

---

## 3. 全局 Skill 与项目 Skill 的边界

| 类别 | 权威存放位置 | 分发与作用域 | 允许包含的内容 | 明确禁止 |
| --- | --- | --- | --- | --- |
| **通用 Skill 产品** | `agent-skills/skills/<name>/` | `pnpm skills:install` 软链到全局；未来兼容 `skills.sh` / 插件清单 | 跨项目通用的工作流、规范、模板、自包含脚本与适配器 | 业务私有知识、特定团队仓库地址、凭据、本仓绝对路径 |
| **本仓开发工具 Skill** | `agent-skills/.agents/skills/`（及 Spec Kit 生成的 `.claude/skills/`） | 仅在本仓开发时使用 | `speckit-*` 与仓库维护辅助工作流 | 软链至全局目录、混入 `skills/` |
| **业务项目专属 Skill** | 各业务仓库 `.agents/skills/` 或 `.claude/skills/` | 随业务仓库 Git 分发 | 业务领域知识、私有 API、部署拓扑、仓库宪章 | 写入本仓 `skills/` |

---

## 4. 技术选型与目录结构

### 4.1 工程技术栈

| 类别 | 选型 | 理由与约束 |
| --- | --- | --- |
| 运行时与模块 | Node.js `>= 22.13`、ESM（`"type": "module"`） | 对齐现代工具链与本地环境，原生支持 `node:fs` / `node:path` / `node:child_process` |
| 语言与类型 | TypeScript（`strict: true`、`noUncheckedIndexedAccess: true`） | 管理工具与 Skill 脚本开发期严格类型保护 |
| 包管理与工作区 | `pnpm`（`pnpm-workspace.yaml` 仅管理 `skills/*`），**不引入 Turborepo** | 支撑 Changesets 按 Skill 独立发版，同时避免无意义的构建编排复杂度 |
| 格式与 Lint | Biome | 统一格式化、Lint 与 import 排序，不混用 ESLint/Prettier |
| 测试与校验 | Vitest + Zod | Vitest 跑确定性单测与隔离集成测试；Zod 校验 Frontmatter、`openai.yaml`、`evals` 与 CLI 参数 |
| 版本与发布 | Changesets | 支持单 Skill 独立版本与 CHANGELOG，校验器保证与 `SKILL.md` `metadata.version` 同步 |
| 治理与门禁 | Spec Kit（`tools/spec-kit/` + `./specifyw` + `.venv-speckit/`）、`.githooks/`（可选 Lefthook）、GitHub Actions | 与 `oryxjs` 隔离方案一致，独立定义适合 Skills 仓库的 Constitution |

### 4.2 规划目录结构

```text
agent-skills/
├── .agents/
│   └── skills/                 # 本仓开发专用工具型 Skill（speckit-* 等）
├── .claude/
│   └── skills/                 # Spec Kit 双集成产物（按需维护）
├── .changeset/                 # Changesets 配置与变更记录
├── .githooks/                  # pre-commit / commit-msg / pre-push
├── .github/
│   ├── workflows/              # ci.yml / artifact-check.yml / release.yml
│   └── rulesets/               # main 分支保护模板
├── .specify/                   # agent-skills 独立宪章、模板与脚本
├── tools/
│   └── spec-kit/               # 固定 specify-cli 版本与重建说明
├── specifyw                    # Spec Kit 项目内包装脚本
├── skills/                     # 对外发布的通用 Skill 产品（扁平目录，纯运行时包）
│   └── frontend-init/
│       ├── package.json        # 极简清单：name / version / private（不放仓级 devDependencies）
│       ├── CHANGELOG.md        # 独立变更记录
│       ├── SKILL.md            # 核心入口：决策与流程编排（渐进式加载）
│       ├── agents/
│       │   └── openai.yaml     # 可选：Codex 元数据与隐式调用策略
│       ├── references/         # 按需加载的规范、兼容表与验收文档
│       ├── scripts/            # 自包含 ESM .mjs（兼容 Node >= 22，无仓根依赖）
│       ├── adapters/           # 自定义扩展目录（react-vite / vue-vite / react-start）
│       └── assets/             # 中性共享模板与静态资源
├── src/                        # 仓库管理工具源码（TypeScript）
│   ├── cli/                    # create / list / install / uninstall / validate / doctor
│   ├── schemas/                # Zod Schema
│   └── validators/             # 结构、引用、可移植性、安全校验
├── evals/                      # 模型行为评估用例（与运行时分发包分离）
│   └── <skill-name>/
├── tests/                      # Vitest 确定性单测与隔离环境集成测试
├── fixtures/                   # 合法/非法 Skill 校验夹具
├── docs/
│   ├── adr/                    # 架构决策记录
│   ├── architecture.md         # 本文档
│   ├── roadmap.md              # 分阶段路线与验收标准
│   ├── skill-authoring.md      # Skill 编写与质量标准（Phase 3）
│   ├── Contributing.md         # 协作、Hooks 与 PR 规范（Phase 1）
│   └── frontend-init/          # frontend-init 设计文档（Phase 4 迁入）
├── specs/                      # Spec Kit 规格（从 001 独立起编）
├── AGENTS.md                   # Agent 协作说明单一事实来源
├── CLAUDE.md                   # 软链接 -> AGENTS.md
├── README.md
├── CHANGELOG.md
├── LICENSE                     # MIT
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.json
├── biome.json
├── vitest.config.ts
└── lefthook.yml
```

---

## 5. Skill 生命周期管理设计

### 5.1 命令契约

| 命令 | 职责 | 关键选项 |
| --- | --- | --- |
| `pnpm skills:create <name>` | 按规范脚手架生成新 Skill 目录、`SKILL.md`、极简 `package.json` 及可选 `agents/openai.yaml` 与 `evals/<name>/` 骨架 | `--user-invoked`、`--dry-run` |
| `pnpm skills:list` | 列出 `skills/` 中所有 Skill、版本、调用模式及在各目标目录的安装状态 | `--json` |
| `pnpm skills:install [name \| --all]` | 创建或校验软链接 | `--target codex,claude,agents`（默认 `codex,claude`）、`--dry-run` |
| `pnpm skills:uninstall [name \| --all]` | 仅移除指向本仓对应 Skill 的受管软链接 | `--target ...`、`--dry-run` |
| `pnpm skills:validate [name]` | 执行 Tier 1 静态校验（结构、双端一致性、引用、可移植性、安全、版本同步） | `--strict` |
| `pnpm skills:doctor` | 巡检目标目录中的受管链接、失效链接、名称冲突与重复项（默认只读） | `--target ...`、`--json` |

### 5.2 所有权判定与安全保证

所有权**不依赖易漂移的外部状态文件**，直接依据目标路径的 `lstat`、`readlink` 与 `realpath` 判定：

- **不存在**：创建软链接（`--dry-run` 仅打印计划）。
- **软链接且解析后指向本仓 `skills/<name>`**：幂等成功（`already-linked`）。
- **软链接指向仓外路径，或为真实文件/目录**：判定为冲突，**禁止覆盖**，输出冲突原因并以非零码退出。
- **失效软链接**：`doctor` 区分 `stale-managed`（目标位于本仓 `skills/` 下但已不存在）与 `broken-external`（指向仓外失效路径）；卸载仅清理受管链接，永不删除用户文件或仓外目录。

### 5.3 独立分发与升级路径

- 本地开发期：直接软链接 `skills/<name>` 至 `~/.codex/skills/`、`~/.claude/skills/`（按需 `agents`），`git pull` 即同步。
- 未来开源分发：保持 `skills/<name>/` 扁平且自包含，天然兼容 `npx skills add`（`skills.sh`）；后续可按需增加 `skills:package <name>` 输出 `.skill` ZIP 或 `.claude-plugin/plugin.json` 清单。
- 版本升级与回滚：依托 Git tag / Changesets 按 Skill 语义化版本管理；本地回滚只需切回指定提交并重跑校验，无数据库或隐式缓存副作用。

---

## 6. Skill 质量保障三层体系

严禁将确定性检查、生成物验证与非确定性模型评估混为一谈：

| 层级 | 覆盖内容 | 执行时机 | 阻断策略 |
| --- | --- | --- | --- |
| **Tier 1 · 确定性校验与测试** | Frontmatter / `openai.yaml` Zod 校验、`name` 与目录一致性、双端调用策略一致、`metadata.version` 与 `package.json` 同步、相对路径完整性、绝对路径/敏感信息/危险 Shell 扫描、Biome、`tsc --noEmit`、Vitest 单元与集成测试 | 本地 Hooks 与每次 PR CI | 零容忍阻断 |
| **Tier 2 · 生成物验证** | 针对脚手架/代码生成 Skill：在无本仓依赖的隔离临时目录运行脚本 → 移除 Skill 引用 → 按目标工程锁文件执行生成项目自身门禁（如 `frontend-init` 的 G01–G10） | 变更对应 Skill 的 PR / 定时任务 / 发版前 | 变更对应 Skill 时必过 |
| **Tier 3 · 模型行为评估** | 基于 `evals/<skill-name>/` 的正例（应触发）、负例（不应触发）与边界样本（缺失参数、冲突组合），评估触发精度、渐进式加载遵守度与拒写行为 | 按需 / 发版前人工或专用工作流触发 | 独立记录，不与 Tier 1 绿灯混用 |

---

## 7. Spec Kit 治理与 `frontend-init` 迁入方案

### 7.1 独立 Spec Kit 环境

借鉴 `oryxjs` 的隔离模式（固定 `specify-cli` 版本于 `tools/spec-kit/requirements.txt`，本地装入 gitignored `.venv-speckit/`，通过 `./specifyw` 调用，开启 `codex` + `claude` 双集成并关闭 `--events false`），重写专属于 `agent-skills` 的 `.specify/memory/constitution.md`，**严禁沿用 `oryxjs` 的业务架构与数据库约束**。

标准开发流：

`需求调研 → 设计文档 → speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement → 验收`

### 7.2 规格编号规划（从 `001` 独立起编）

- `specs/001-repo-foundation/`：仓库骨架、工具链与 Spec Kit 治理
- `specs/002-skill-lifecycle/`：Skill 生命周期管理工具
- `specs/003-skill-quality-gates/`：Skill 编写规范、校验器与 CI
- `specs/004-frontend-init-foundation/`：迁自 `oryxjs/specs/011-web-foundation/`
- `specs/005-frontend-init-create/`：迁自 `oryxjs/specs/012-web-init/`
- `specs/006-frontend-init-enhance/`：迁自 `oryxjs/specs/013-web-init-presets/`

### 7.3 `frontend-init` 设计资产迁入要点（Phase 4 执行）

以**复制并适配**方式迁入，保留 `oryxjs` 原文件不动：

1. 文档落位至 `docs/frontend-init/`，Spec 落位至 `specs/004..006-*`，注明原出自 `oryxjs` `011/012/013` 便于追溯。
2. 修正 `web-init-design.md` 中 Skill 源码目录描述：`.agents/skills/frontend-init/` → `skills/frontend-init/`。
3. 修复或改写所有指向 `oryxjs` 内部源码、宪章、ADR、规则模板的相对链接，改为外部参考案例说明，确保新仓内零失效相对链接。
4. 移除 `web-foundation-design.md` §11「课程六项能力对照」，保持开源仓库专业中性。
5. **完整保留** React/Vue 双框架同等目标、四层规则、W01–W08 验收索引、**G01–G10 十大工程化门禁**、三种交付结论与五种评估结论，不降低任何工程化要求。

---

## 8. 已确认的架构决策

| 编号 | 决策 | 记录位置 |
| --- | --- | --- |
| D1 | 不引入 Turborepo，保持轻量仓库结构 | [ADR-0002](adr/0002-per-skill-versioning-and-runtime-decoupling.md) |
| D2 | 轻量 `pnpm-workspace.yaml`（`packages: ["skills/*"]`）+ Changesets 按 Skill 独立版本，强校验与 `SKILL.md` 同步 | [ADR-0002](adr/0002-per-skill-versioning-and-runtime-decoupling.md) |
| D3 | Skill 脚本 TS 研发、打包为自包含零外部依赖 ESM `.mjs` 放入 `skills/<name>/scripts/` | [ADR-0002](adr/0002-per-skill-versioning-and-runtime-decoupling.md) |
| D4 | `skills:install` 默认目标 `codex,claude`，可选 `agents`；纯软链接解析判定所有权，禁止覆盖 | [ADR-0003](adr/0003-safe-symlink-lifecycle-and-targets.md) |
| D5 | `evals/<skill-name>/` 独立置于仓库根，`skills/<name>/` 保持纯运行时包 | [ADR-0004](adr/0004-evals-separation-and-three-tier-qa.md) |
| D6 | `specs/` 从 `001` 独立起编，`frontend-init` 编为 `004/005/006`，迁入时移除课程对照节 | 本文 §7.2–7.3 |
| D7 | `AGENTS.md` 为权威文件、`CLAUDE.md` 软链接指向它；复刻隔离 Spec Kit 与 `.githooks/`；中文文档 + Conventional Commits + MIT | 本文 §4.1、§7.1 |
