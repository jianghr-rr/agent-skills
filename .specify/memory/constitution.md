# agent-skills Constitution

`agent-skills` 是一个独立的个人 **Agent Skills 工程化仓库**，用于长期维护、验证、评估和分发可跨项目复用的全局通用 Skills，同时兼容 **OpenAI Codex**、**Anthropic Claude Code** 与 **Google Antigravity**，遵循 [Agent Skills 开放规范](https://agentskills.io)。

## Core Principles

### I. 单一权威源码与清晰边界

每个对外发布的 Skill **必须（MUST）**只有一份权威源码，统一放在扁平目录 `skills/<name>/` 下。

- `skills/` **必须（MUST）**仅存放可交付、持续维护的通用 Skill 产品；类别、类型与状态通过 `SKILL.md` 的 `metadata` 表达，**严禁（MUST NOT）**引入分桶子目录破坏跨端插件与 `skills.sh` 自动发现。
- 本仓库开发维护专用的工具型 Skill（如 `speckit-*`）**必须（MUST）**隔离在 `.agents/skills/`（Codex 与 Antigravity 共用）及 `.claude/skills/`（Claude Code）中，**严禁（MUST NOT）**混入 `skills/` 或软链到用户全局目录。
- 业务项目专属 Skill **必须（MUST）**继续由各业务仓库自行维护；通用 Skill **严禁（MUST NOT）**包含任何具体业务项目的私有知识、品牌文案、内部地址或凭据。
- **理由**：杜绝多处拷贝漂移、来源混杂与跨仓库污染。

### II. 可移植、自包含、依赖解耦

每一个 Skill **必须（MUST）**能够独立安装、独立分发、独立升级，且脱离本仓库仍可正常使用。

- `SKILL.md` 与其引用资源 **严禁（MUST NOT）**依赖本仓库的绝对路径、仓外相对路径或越出 Skill 目录的符号链接。
- 管理仓库的开发工具链（TypeScript、Biome、Vitest、Changesets 等）与单个 Skill 的运行时依赖 **必须（MUST）**彻底解耦；`skills/<name>/package.json` **严禁（MUST NOT）**声明非空 `devDependencies` 或未内联的外部运行时 `dependencies`。
- 交付到 `skills/<name>/scripts/`（及模板自带可执行目录）的脚本 **必须（MUST）**是兼容 Node.js `>= 22.13` 的自包含 ESM `.mjs`（仅使用 Node 内置模块，确有必要的小依赖须在构建期静态内联），**严禁（MUST NOT）**在运行时依赖管理仓 `node_modules` 或 `tsx`。
- 模型行为评估用例 **必须（MUST）**放在仓库根 `evals/<skill-name>/`，保证 `skills/<name>/` 是纯净的运行时分发包。
- **理由**：确保软链接、直接复制、`skills.json` 清单及 `npx skills add`（`skills.sh`）等分发方式行为完全一致。

### III. 规范兼容与三端一致

所有对外 Skill **必须（MUST）**以 `agentskills.io` 为最小公共契约，同时兼容 **OpenAI Codex**、**Anthropic Claude Code** 与 **Google Antigravity**，严禁将 Google Antigravity 与 Gemini CLI 混为一谈。

- `SKILL.md` Frontmatter **必须（MUST）**通过 Zod 严格校验（`name` 为 1–64 位小写字母、数字和短横线且与目录名一致；`description` 非空且不超过 1024 字符）。
- 可移植 `SKILL.md` 正文 **严禁（MUST NOT）**硬编码单宿主专属路径变量或调用语法（如 `${CLAUDE_SKILL_DIR}`、`$skill-name`），应以相对本 Skill 目录的方式引用脚本与参考资料。
- 仅在 **user-invoked** Skill 中同时声明 Frontmatter `disable-model-invocation: true` 与 `agents/openai.yaml` 的 `policy.allow_implicit_invocation: false`；两者**必须（MUST）**保持同步，并在 `SKILL.md` 正文保留清晰的人工确认护栏以兜底各宿主实现差异。
- `SKILL.md` **必须（MUST）**遵循渐进式上下文加载原则，仅负责决策与流程编排；确定性检查、转换与文件操作**必须（MUST）**下沉到 `scripts/`，详细参考资料按需拆入 `references/`。
- **理由**：避免提示词膨胀，确保 Skill 在三个 Agent 宿主中具有一致的发现、触发边界与执行语义。

### IV. 无损生命周期与安全底线

本地安装、卸载、升级与诊断操作**必须（MUST）**以不破坏用户现有资产为最高前提。

- 安装机制**必须（MUST）**幂等、支持 `--dry-run`，通过 `lstat`、`readlink` 与 `realpath` 判定软链接归属（或对受管清单片段执行精准范围隔离）；遇到真实文件、真实目录或指向仓外路径的同名软链接时**必须（MUST）**拒绝覆盖并报错退出。
- 卸载操作**必须（MUST）**仅移除确认归属本仓库 `skills/<name>` 的受管链接或受管清单条目，**严禁（MUST NOT）**递归删除用户目录或仓外目标。
- 自动化测试**必须（MUST）**在临时隔离 `HOME` 与临时项目目录中执行，**严禁（MUST NOT）**修改开发者真实的 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/`、`~/.gemini/config/skills/` 或 `~/.gemini/config/skills.json`。
- 代码、模板、配置、脚本与提交历史**严禁（MUST NOT）**包含明文密钥；调用外部命令**严禁（MUST NOT）**使用字符串拼接配合 `shell: true`，必须采用参数数组。
- **理由**：个人全局 Skill 目录与配置清单常混有历史手动资产与其他仓库链接，任何一次破坏性操作都可能造成不可逆丢失。

### V. 三层质量保障严禁混淆

Skill 的验证与验收**必须（MUST）**严格区分三类性质不同的检查，不得互相替代：

1. **Tier 1 · 确定性静态校验与测试**：Frontmatter/Schema 校验、引用与可移植性检查、全文本敏感信息与绝对路径扫描、版本同步、Biome、`tsc --noEmit`、Vitest 单元与集成测试。每次 PR CI 必须阻断。
2. **Tier 2 · 生成物验证**：对脚手架或代码生成类 Skill，必须在无本仓依赖的隔离目录执行生成 → 移除 Skill 引用 → 运行目标项目自身质量门禁。
3. **Tier 3 · 模型行为评估**：基于 `evals/<skill-name>/` 的正例、负例与边界输入验证触发精度、渐进式加载与拒写行为。

- 任何阶段验收**严禁（MUST NOT）**将未执行的检查或零用例退出标为通过，**严禁（MUST NOT）**用 Tier 1 绿灯代替 Tier 2/3 结论，**严禁（MUST NOT）**将模拟环境测试结果冒充为真实 IDE 宿主实测通过。
- **理由**：确保工程反馈确定可靠，同时如实反映生成物质量、跨宿主实测状态与模型真实行为。

### VI. KISS、DRY、YAGNI 与规格一致性

仓库设计**必须（MUST）**保持克制，只引入解决当前真实问题的最小工具与抽象。

- 不引入无必要的 Monorepo 编排工具（如 Turborepo）；仅使用轻量 `pnpm-workspace.yaml`（`packages: ["skills/*"]`）配合 Changesets 管理每 Skill 独立版本。
- 变更公共契约、目录规范、CLI 行为或质量标准时，**必须（MUST）**先同步对应 `docs/`、`spec.md`、`plan.md` 与 `tasks.md`，保持单一事实来源。
- 所有设计文档、规范、ADR 与开发说明默认使用中文。

## Architecture & Technology Stack Constraints

- **运行时与模块规范**：Node.js `>= 22.13`，全仓 ESM（`"type": "module"`）。
- **包管理与工作区**：`pnpm`（根 `package.json` 锁定 `packageManager`，`pnpm-workspace.yaml` 仅包含 `skills/*`），不引入 Turborepo。
- **语言与严格性**：TypeScript 开启 `strict: true`、`noUncheckedIndexedAccess: true`、`isolatedModules: true`、`verbatimModuleSyntax: true`；外部输入与配置清单**必须（MUST）**通过 **Zod** 运行时校验。
- **规范与测试工具**：格式化与 Lint 统一使用 **Biome**（不混用 ESLint/Prettier）；单元与隔离集成测试统一使用 **Vitest**（`passWithNoTests: false`）。
- **版本与变更管理**：使用 **Changesets** 管理每个 Skill 的独立语义化版本；静态校验器须确保 `skills/<name>/package.json` 与 `SKILL.md` 的 `metadata.version` 一致。
- **文档单一来源**：`AGENTS.md` 为三端 Agent 协作说明权威文件（Codex、Antigravity 原生读取；`CLAUDE.md` 为指向 `AGENTS.md` 的软链接）。

## Development Workflow & Quality Gates

- **Spec-First 流程**：按 `需求调研 → 设计文档 → speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement → 验收` 推进。
- **Spec Kit 隔离环境与三端共存**：固定 `specify-cli` 版本于 `tools/spec-kit/requirements.txt`，通过 `./specifyw` 调用 `.venv-speckit/`，保持 `codex` 与 `claude` 双集成（`--events false`），由 Google Antigravity 原生共享 `.agents/skills/speckit-*`，禁止强行 `--force` 并装破坏清单完整性；多 Feature 并行开发须显式传入 `SPECIFY_FEATURE_DIRECTORY` 与 `SPECIFY_FEATURE_NO_PERSIST=1`。
- **提交与分支约定**：提交信息与 PR 标题遵循 Conventional Commits；本地 Git Hooks（`.githooks/` 或 `lefthook.yml`）执行密钥泄漏防护、文件卫生、格式检查、提交信息校验与禁止直推 `main`。
- **必过验证**：仓库管理代码与校验器须通过 `pnpm verify`（`biome check` → `tsc --noEmit` → `vitest run` → `build` → `skills:validate`）。

## Governance

- **最高效力**：本宪章高于仓库内其他口头约定；任何 `spec.md`、`plan.md`、`tasks.md` 与 PR 须核验其与本宪章的一致性。
- **修订流程**：宪章变更须通过独立分支与 PR 提交，更新版本号、修订日期与影响范围说明；涉及核心原则放宽或删除时须升主版本（MAJOR）。
- **语义化版本规则**：
  - **MAJOR**：移除、放宽或向后不兼容地重定义核心原则或架构硬约束。
  - **MINOR**：新增核心原则、新增治理章节或实质性扩展约束。
  - **PATCH**：措辞澄清、排版修正或不影响语义的细节完善。
- **配套文档**：详见 [总体架构](../../docs/architecture.md)、[多宿主兼容性矩阵](../../docs/host-compatibility.md)、[协作规范](../../docs/Contributing.md) 与 [Spec Kit 使用说明](../../tools/spec-kit/README.md)。

**Version**: 1.1.0 | **Ratified**: 2026-12-19 | **Last Amended**: 2026-12-21
