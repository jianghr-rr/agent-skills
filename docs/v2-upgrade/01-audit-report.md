# agent-skills 仓库现状审计报告与技术债务清单

> **文档状态**：Phase 0 正式审计报告（待用户评审确认）  
> **审计日期**：2026-12-21  
> **审计基线**：Git HEAD `950015b`（分支 `codex/007-docker-log-stack`，含未提交 WIP 变更）  
> **关联文档**：[多宿主兼容性与 Antigravity 集成方案](02-multi-host-compatibility.md) · [目标架构与工程规范](03-target-architecture-and-standards.md) · [Spec Kit 三端研发与重构路线](04-speckit-and-roadmap.md)

---

## 1. 仓库现状与完成度核实

以下结论**全部基于当前代码、配置文件与实测命令输出**，不采信过时文档中的阶段声明。

### 1.1 实测运行证据（2026-12-21）

| 检查项 | 执行方式 | 实测结果 | 备注 |
| --- | --- | --- | --- |
| 运行时环境 | `node -v` / `pnpm -v` / `git --version` | `Node v24.4.1`、`pnpm 11.5.2`、`git 2.39.5` | 满足 `engines.node >= 22.13` |
| Git Hooks 配置 | `git config --get core.hooksPath` | `.githooks` | 已启用本地内置钩子 |
| Spec Kit 版本与状态 | `./specifyw version` & `./specifyw integration status` | `specify-cli 1.2.5`（Python 3.14.3）；`codex`（默认）+ `claude` 已安装，`Modified/Missing managed files: 0` | 隔离环境 `.venv-speckit/` 正常 |
| 代码格式与 Lint | `./node_modules/.bin/biome check .` | 通过（61 files, 37ms） | 零报错 |
| TypeScript 类型检查 | `./node_modules/.bin/tsc --noEmit` | 通过（TS `^7.0.2`） | `strict` + `noUncheckedIndexedAccess` |
| 单元与集成测试 | `./node_modules/.bin/vitest run` | **5 文件 / 21 用例全通过**（731ms） | 均使用临时隔离目录，未触碰真实 `HOME` |
| CLI 构建与静态校验 | `tsc -p tsconfig.build.json && node dist/cli/main.js validate` | 通过（共 2 个 Skill：`frontend-init` + 未提交的 `docker-log-stack`，0 错误 0 警告） | 校验器运行正常但存在扫描盲区（见第 4 节） |
| Tier 2 生成物验证 | `.github/workflows/skill-artifact-verify.yml` | **本次 Phase 0 未重新执行** | 仅支持 `workflow_dispatch`，未接入 PR 自动触发 |
| Tier 3 模型行为评估 | `evals/*/evals.json` | **Schema 通过，真实模型评估未执行** | 尚无评估运行器与三端实测记录 |

### 1.2 工作区 Git 现状说明

当前仓库处于分支 `codex/007-docker-log-stack`（领先 `main` 0 提交，但存在未提交变更）：

- **已合入 `main` 的正式能力**：Phase 0–5C 主流程已完成，包含工程骨架、Spec Kit 隔离环境、生命周期 CLI、Tier 1 校验器、CI 工作流、`frontend-init` v0.4.0 及 21 条自动化测试。
- **未提交的 WIP 资产**：`skills/docker-log-stack/`、`evals/docker-log-stack/`、`specs/007-docker-log-stack/`、`docs/docker-log-stack-design.md`、`.changeset/docker-log-stack.md`、修改后的 `README.md` 与 `pnpm-lock.yaml`，以及指向 `specs/007-docker-log-stack` 的 `.specify/feature.json`。
- **对本次升级的直接约束**：后续架构升级 Feature 编号必须从 **`008`** 起编，严禁覆盖或干扰 `007-docker-log-stack`。

---

## 2. 当前仓库架构图

```mermaid
flowchart TB
  subgraph Product["Skill 产品层 (skills/)"]
    FI["skills/frontend-init/ (v0.4.0)\nSKILL.md + package.json + agents/openai.yaml\nreferences/ + scripts/*.mjs + adapters/ + assets/"]
    DLS["skills/docker-log-stack/ (WIP v0.1.0)\nSKILL.md + package.json + agents/openai.yaml\nreferences/ + assets/"]
  end

  subgraph Management["Skill 管理层 (src/)"]
    MAIN["src/cli/main.ts\nCLI 入口与参数解析"]
    CMD["src/cli/commands.ts (621行)\ncreate/list/install/uninstall/validate/doctor"]
    VAL["src/validators/skill-validator.ts (622行)\n静态结构/链接/安全/脚本/evals 校验"]
    SCH["src/schemas/\nskill.ts + evals.ts (Zod v4)"]
    LIB["src/lib/\npaths.ts + symlink.ts + frontmatter.ts"]
    IDX["src/index.ts\n硬编码目标: codex, claude, agents"]
  end

  subgraph DevTools["研发工具层"]
    SK[".specify/ + specifyw + .venv-speckit/\nspecify-cli 1.2.5"]
    ASK[".agents/skills/speckit-*\n(Codex 集成 / Antigravity 自动发现)"]
    CSK[".claude/skills/speckit-*\n(Claude Code 集成)"]
    HOOKS[".githooks/ + lefthook.yml"]
  end

  subgraph QA["质量保障层"]
    TESTS["tests/ (5 files, 21 tests)\nVitest 隔离测试"]
    FIX["fixtures/valid-skill*"]
    EVALS["evals/<skill>/evals.json\n(仅有静态 Schema 校验)"]
    CI[".github/workflows/\nci.yml (Tier 1) + skill-artifact-verify.yml (手动 Tier 2)"]
  end

  subgraph Hosts["真实宿主目录 (当前支持范围)"]
    H_CODEX["~/.codex/skills/ (默认)"]
    H_CLAUDE["~/.claude/skills/ (默认)"]
    H_AGENTS["~/.agents/skills/ (可选)"]
    H_AGY["~/.gemini/config/skills/\nAntigravity (当前缺失!)"]
  end

  MAIN --> CMD
  CMD --> LIB
  CMD --> SCH
  CMD --> VAL
  CMD --> IDX
  VAL --> LIB
  VAL --> SCH
  CMD -.软链接.-> H_CODEX
  CMD -.软链接.-> H_CLAUDE
  CMD -.软链接.-> H_AGENTS
  CMD -.缺失支持.-> H_AGY
  FI --> VAL
  DLS --> VAL
  EVALS --> VAL
```

---

## 3. 整体模块评估与能力分类

### 3.1 能力分类总览

| 分类 | 已有能力与资产 | 依据 |
| --- | --- | --- |
| **保留（Keep）** | 扁平 `skills/<name>/` 目录（ADR-0001）；每 Skill 独立极简 `package.json` 与自包含 ESM `.mjs` 脚本（ADR-0002）；无状态 `lstat/readlink/realpath` 软链接归属判定与拒写保护（ADR-0003）；`evals/` 仓库根分离与三层 QA 边界（ADR-0004）；Node `>=22.13` + TS + Biome + Vitest + Zod + 轻量 `pnpm-workspace.yaml`（不引 Turborepo）；`./specifyw` + `.venv-speckit/` 隔离模式；`.githooks/` 安全防线；`frontend-init` 核心业务能力 | 经过实测验证，设计克制、无过度抽象，符合 KISS/DRY/YAGNI |
| **优化（Optimize）** | `src/validators/skill-validator.ts` 扫描规则与文件类型覆盖；`skills:create` YAML 生成与 `.gitkeep` 处理；`skills:doctor` 退出码；`ci.yml` 门禁补全；`skill-artifact-verify.yml` PR 路径触发；`frontend-init` 相对路径说明与去来源仓残留；Changesets 版本同步自动化 | 骨架合理，只需针对性修补缺口，无需推倒重来 |
| **重构（Refactor）** | 硬编码安装目标（`src/index.ts`、`src/lib/paths.ts`）→ 轻量级多宿主适配器（`src/hosts/`）；单体 `src/cli/commands.ts`（621 行）→ 拆分为 `src/hosts/` + `src/lifecycle/` + 薄 `src/cli/`；文档体系去漂移重组 | 当前结构在接入 Antigravity、项目级安装、多宿主预检与回滚时会产生显著耦合 |
| **补充（Add）** | Google Antigravity 宿主支持（`--target antigravity`、`--all-targets`、`--scope global|project`）；`--strict` 校验模式；Skill 类型分层规范与校验；多宿主部分失败预检/回滚；`package.json` → `SKILL.md` 版本同步工具；Tier 2 通用契约；Tier 3 评估执行规范与记录模板；三端 Spec Kit 并行协作规范；`ADR-0005`、`ADR-0006` | 支撑三端兼容与未来 10+ 通用 Skill 持续扩展的必需基础设施 |
| **废弃（Deprecate）** | `AGENTS.md` / `README.md` / `docs/Contributing.md` 中过时的历史阶段表述；未消费的历史重复 `.changeset/frontend-init-*.md` 文件；`skills/frontend-init/{references,scripts,assets}/.gitkeep` | 造成真实状态与文档冲突或版本工具误动作 |
| **待确认（Pending Confirmation）** | Antigravity 真实运行时对 `~/.gemini/config/skills/<name>` 目录软链接的加载实测结果（对比 `skills.json` 方案）；是否将 `antigravity` 纳入 `skills:install` 默认安装目标；是否升级 `specify-cli` 从 `1.2.5` 到 `1.5.1`；是否立即清理/处理未提交的 `007-docker-log-stack` WIP 分支 | 需用户拍板或需真实宿主实测后定案 |

### 3.2 整体模块评估表

| 模块 | 当前状态 | 主要问题 | 推荐处理方式 | 优先级 |
| --- | --- | --- | --- | --- |
| **核心架构与工程约束** (`ADR-0001..0004`, 宪章 v1.0.0) | 成熟稳定 | 仅覆盖 Codex + Claude 双端，未覆盖 Antigravity 与三端治理边界 | 保留核心原则，小幅修订宪章至 `v1.1.0` + 补充 ADR-0005/0006 | P1 |
| **宿主抽象与路径解析** (`src/index.ts`, `src/lib/paths.ts`) | 双端硬编码 | 缺失 Antigravity、项目级作用域、宿主能力声明与 Windows junction 适配 | 重构为轻量 `src/hosts/` 适配器层 | P1 |
| **生命周期 CLI** (`src/cli/main.ts`, `src/cli/commands.ts`) | 基本可用 | 621 行单文件职责过重；无预检/部分失败回滚；`--strict` 缺失；`doctor` 恒返 0；`create` 拼接 YAML 脆弱 | 重构拆分 `src/lifecycle/` + 局部增强安全与选项 | P1 |
| **静态校验器与 Schema** (`src/validators/`, `src/schemas/`) | 覆盖核心规则 | `TEXT_EXTENSIONS` 漏扫 `.ts/.tsx/.vue/.conf/.alloy/.env`；漏检无 `SKILL.md` 孤儿目录、内部软链与 `assets/` 脚本；允许 `package.json` 声明运行时 `dependencies` | 定向优化校验规则与文件扫描器 | P1 |
| **Spec Kit 研发环境** (`.specify/`, `specifyw`, `tools/spec-kit/`) | 运行健康 (`1.2.5`) | `agy` 与 `codex` 共享 `.agents/skills/` 存在 `multi_install_safe=false` 冲突；`.specify/feature.json` 多 Agent 并行易覆写 | 保留隔离方案，建立三端共存与 `SPECIFY_FEATURE_NO_PERSIST` 规范（暂不强制升版本） | P1 |
| **版本管理与 Changesets** (`.changeset/`, `package.json`) | 存在漂移 | 3 份 `frontend-init` 历史 changeset 未消费，直接运行 `changeset:version` 会误升 0.5.0 且与 `SKILL.md` 失步；无同步脚本 | 清理遗留 changeset + 补充版本同步脚本与发版检查 | P1 |
| **CI/CD 与 Git Hooks** (`.github/workflows/`, `.githooks/`) | Tier 1 正常 | Tier 2 仅手动触发且写死 `frontend-init`；CI 未跑 `pnpm audit` 与全仓密钥扫描；无文档断链与 Spec Kit 完整性检查 | 优化现有工作流并抽象 Tier 2 发现机制 | P1 |
| **模型行为评估** (`evals/`) | 仅有静态用例 | 尚无执行记录与三端对比基线，易与 Tier 1 混淆 | 补充评估协议与报告模板（不塞入 PR Tier 1） | P2 |
| **文档体系** (`AGENTS.md`, `README.md`, `docs/`) | 明显漂移 | `AGENTS.md` 仍停留在 Phase 0；`README`/`Contributing`/`architecture` 多处与代码冲突 | 系统治理单一事实来源并更新权威文档 | P1 |
| **现有产品 Skill** (`skills/frontend-init/`) | 高质量 v0.4.0 | `SKILL.md` 脚本相对路径未注明相对 Skill 根目录；含少量 `@oryxjs/*` 文本残留与空 `.gitkeep`；未实测 Antigravity | 保留全部核心能力，仅做最小化兼容性迁移 | P2 |

---

## 4. 正式审计发现与技术债务清单

> 优先级说明：**P0** 数据丢失/资产破坏/核心不可用；**P1** 扩展受阻/宿主兼容缺失/核心规范不一致/关键门禁盲区；**P2** 可维护性/重复代码/文档漂移/DX；**P3** 潜在未来增强。

### 4.1 详细问题清单

| 编号 | 所属模块 | 问题描述 | 当前实现与证据位置 | 影响范围 | 风险 | 推荐方案 | 成本 | 是否重构 | 对应 Feature |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUD-01** | 宿主兼容 | 完全缺失 Google Antigravity 宿主支持，且无法区分全局/项目级作用域 | `src/index.ts:3-8`、`src/lib/paths.ts:7-11`、`src/schemas/skill.ts:4-9` 仅硬编码 `codex`/`claude`/`agents` 三个全局目录 | 无法安装、列出或诊断 Antigravity 全局 Skill（`~/.gemini/config/skills/`） | **P1** | 引入轻量 `HostAdapter` 模型（`codex`/`claude`/`antigravity`/`agents`），支持 `--target antigravity`、`--all-targets`、`--scope global\|project` | 中 | 是 | `009` |
| **AUD-02** | 静态校验 | 敏感信息与绝对路径扫描存在严重扩展名盲区 | `src/validators/skill-validator.ts:65-75,603-610`：`TEXT_EXTENSIONS` 仅含 `.md/.txt/.json/.yaml/.yml/.mjs/.cjs/.js/.sh`，漏扫 `.ts/.tsx/.vue/.conf/.toml/.env/.alloy/.py/.html/.css` | `frontend-init` 模板代码与 `docker-log-stack` `.conf`/`.alloy` 若含硬编码路径或密钥将被放行 | **P1** | 改为“按二进制特征跳过 + 扫描全部文本文件”，覆盖所有配置与源码模板 | 低 | 否（优化） | `011` |
| **AUD-03** | 静态校验 | 漏检 `skills/` 下缺失 `SKILL.md` 的孤儿目录、Skill 内部符号链接，以及 `assets/` 下的可执行脚本 | `src/validators/skill-validator.ts:77-109,599-601`：`listSkillDirNames` 过滤无 `SKILL.md` 目录；`walkFiles` 跳过 symlink；`validateScriptFile` 仅查 `scripts/` | 破损目录静默通过；内部越界软链破坏可移植性与 Codex 插件缓存；`assets/shared/scripts/*.mjs` 逃逸 `shell: true` 扫描 | **P1** | 校验 `skills/` 下全部非隐藏子目录；禁止 Skill 内出现越界或指向外部的软链；对全 Skill 目录内 `.mjs/.js/.cjs/.ts` 统一执行脚本安全与可移植校验 | 低 | 否（优化） | `011` |
| **AUD-04** | 静态校验 | 校验器放行 `skills/<name>/package.json` 的 `dependencies`，与“零外部运行时依赖”宪章冲突 | `src/validators/skill-validator.ts:260-268,487-489` 允许脚本导入 `package.json` `dependencies` 中声明的外部包 | 独立复制/安装 Skill 到无 `node_modules` 环境时脚本运行报错 | **P1** | 明确 `skills/<name>/package.json` 默认禁止非空 `dependencies`/`peerDependencies`（或需显式白名单/打包内联），与 ADR-0002 与宪章 II 对齐 | 低 | 否（优化） | `011` |
| **AUD-05** | 生命周期安全 | 多宿主安装缺少预检与部分失败回滚，且 Windows 软链类型不友好 | `src/cli/commands.ts:323-371` 逐目标循环直接写盘，`fs.symlinkSync(..., "dir")`；若 `codex` 成功、`claude` 冲突则留下半安装状态 | 多宿主安装失败时环境不一致；Windows 无管理员权限下 `"dir"` 软链失败 | **P1** | 改为“两阶段提交”：先对全部 `(skill, target)` 预检（默认发现冲突整体中止零写入，或显式 `--partial`），失败时自动回滚本批次已建链接；Windows 使用 `"junction"` | 中 | 是 | `010` |
| **AUD-06** | 版本管理 | `.changeset/` 遗留 3 份未消费的历史 `frontend-init` changeset，且缺少版本同步工具 | `.changeset/frontend-init-create-005.md`、`006.md`、`007.md` 仍存在，而 `skills/frontend-init/package.json` 已手工升至 `0.4.0`；无自动同步 `SKILL.md` 与 `evals.json` 脚本 | 运行 `pnpm changeset:version` 会误升 `0.5.0`、重复写 CHANGELOG 并破坏 `version-sync` 门禁 | **P1** | 清理已手工发版的 3 份历史 changeset；新增 `skills:version-sync` 并在 `changeset:version` 后串联执行；CI 检查 `metadata.version` 与 `evals.json` 版本一致 | 低 | 否（补充） | `012` |
| **AUD-07** | 文档治理 | `AGENTS.md` 等核心文档严重滞后，与仓库现状矛盾 | `AGENTS.md:7,9,22,26` 仍称“当前处于 Phase 0”；`README.md:42` 仍标“规划中的生命周期命令（Phase 2 交付）”；`docs/Contributing.md:36,39,45` 与 `docs/architecture.md:3,92,128,150` 多处过时 | **直接误导 Codex / Claude Code / Antigravity 等 AI Agent 的协作判断** | **P1** | 按文档治理矩阵统一更新 `AGENTS.md`、`README.md`、`docs/architecture.md`、`docs/Contributing.md`、`docs/roadmap.md`，建立单一事实来源 | 低 | 否（优化） | `008` |
| **AUD-08** | Spec Kit 治理 | 三端 Spec Kit 共存存在 `.agents/skills/` 冲突与 `.specify/feature.json` 并行写竞争 | `specify_cli/integrations/agy/__init__.py` 与 `codex/__init__.py` 均写入 `.agents/skills/speckit-*`（`agy` `multi_install_safe=False`）；`.specify/feature.json` 为单值全局文件 | 强行 `install agy --force` 会破坏 `codex.manifest.json`；多 Agent 并行会互相覆盖当前 Feature 指向 | **P1** | 保持 `codex` + `claude` 双集成（Antigravity 原生复用 `.agents/skills/`），制定多端提示与 `SPECIFY_FEATURE_DIRECTORY` + `SPECIFY_FEATURE_NO_PERSIST=1` 协作规范 | 低 | 否（补充） | `008` |
| **AUD-09** | CI / Tier 2 | Tier 2 生成物验证仅支持手动触发，且写死 `frontend-init` 矩阵 | `.github/workflows/skill-artifact-verify.yml:6-19,76-89` 仅配 `workflow_dispatch`，未对 `skills/frontend-init/**` 的 PR 自动触发，且无扩展契约 | 修改 `frontend-init` 模板或脚本的 PR 可能跳过 Tier 2 验证合入 `main`；新增脚手架 Skill 需复制 workflow | **P1** | 为 `skill-artifact-verify.yml` 增加 `pull_request` `paths` 过滤，并设计通用 `verify.mjs` / 声明式 Tier 2 验证契约 | 中 | 否（优化） | `011` |
| **AUD-10** | 校验器与 CLI 契约 | `docs/architecture.md` 承诺的 `--strict` 未实现；`doctor` 发现异常仍返回退出码 `0` | `src/cli/main.ts:54-66,167-185,211` 未注册 `--strict` 选项；`doctor` 分支硬编码 `return 0` | 无法在发布前/CI 以严格模式拦截警告；脚本调用 `doctor` 无法通过退出码感知失效链接 | **P2** | 实现 `validate --strict`（警告转失败）与 `doctor --fail-on-issues`（或非健康状态返回非零码，兼顾兼容） | 低 | 否（补充） | `010` / `011` |
| **AUD-11** | 代码架构 | `src/cli/commands.ts` 职责过重且与校验器存在重复逻辑 | `src/cli/commands.ts` 达 621 行，混杂目标解析、脚手架模板、安装卸载、巡检；`listSkillDirNames()` 在 `commands.ts:44-57` 与 `skill-validator.ts:77-90` 重复定义 | 新增 Antigravity、项目级安装和 Skill 类型模板时文件迅速膨胀、测试粒度粗 | **P2** | 拆分为 `src/hosts/`、`src/lifecycle/`、`src/core/discovery.ts` 与薄 `src/cli/`，消除重复发现函数 | 中 | 是 | `009` / `010` |
| **AUD-12** | 脚手架生成 | `skills:create` 字符串拼接生成 `openai.yaml` 易损坏 YAML，且残留无用 `.gitkeep` | `src/cli/commands.ts:138-140,169-171,185-187` 手工转义双引号，且在运行时子目录写入 `.gitkeep`（已在 `skills/frontend-init/` 中残留 3 个 `.gitkeep`） | 描述含反斜杠或换行会生成非法 YAML；空 `.gitkeep` 随 Skill 分发到用户机器 | **P2** | 改用 `yaml.stringify()` 生成 `openai.yaml`；按 Skill 类型按需创建目录，禁止在已有文件的目录保留 `.gitkeep` | 低 | 否（优化） | `010` |
| **AUD-13** | 跨宿主语义 | `SKILL.md` 缺少三端调用策略差异与宿主专属语法漂移校验 | `src/validators/skill-validator.ts:532-592` 仅校验 Codex/Claude；未检测可移植 `SKILL.md` 正文误用 `${CLAUDE_SKILL_DIR}`、`$skill-name` 等单宿主绑定语法 | 未来 Skill 若在正文写死单宿主语法，在其他两端会失效 | **P2** | 在静态校验器增加可移植性警告规则（检测正文硬编码单宿主变量/调用符）与 Antigravity Frontmatter（`disable-slash-command`）字段支持 | 低 | 否（补充） | `009` / `011` |
| **AUD-14** | CI 安全门禁 | CI 缺少依赖审计（`pnpm audit`）与管理仓源码密钥扫描、Spec Kit 状态检查 | `.github/workflows/ci.yml` 未调用 `package.json:22` 已定义的 `pnpm audit`；`hygiene` 仅查文件名与冲突标记，未扫描暂存外密钥 | 依赖高危漏洞或 `src/`/`docs/` 误提交密钥在 CI 层面无兜底 | **P2** | 在 CI 补充独立非阻塞/分级 `pnpm audit`、`docs/` 相对链接校验与 Spec Kit manifest 完整性检查 | 低 | 否（补充） | `011` |
| **AUD-15** | Skill 规范与类型 | 缺少 Skill 类型分级，导致纯知识型、只读审计型与脚手架型被同等约束 | `docs/skill-authoring.md` 未定义 Skill 分类与差异化目录/验证要求；`skills:create` 固定建 4 个空目录 | 后续开发 `code-review`（只读型）或 `logging`（指导+配置型）会产生冗余空目录或误报 | **P2** | 定义 4 类轻量 Skill 类型（`guidance` / `audit` / `scaffold` / `automation`）及对应 `metadata.kind` 与差异化校验规则 | 低 | 否（补充） | `010` / `011` |
| **AUD-16** | `frontend-init` 兼容 | `SKILL.md` 脚本调用路径未声明相对 Skill 根目录，且含少量来源仓命名残留 | `skills/frontend-init/SKILL.md:29-40,45`、`references/baseline-v1.md:15,45`、`package.json:5` 描述轻微漂移、3 个冗余 `.gitkeep` | 跨项目调用时 Agent 可能误在目标项目 CWD 执行 `node scripts/plan.mjs`；开源文档含 `@oryxjs/*` 私有引用 | **P2** | 明确脚本路径相对 `SKILL.md` 所在目录解析；泛化 `@oryxjs/*` 文本说明；清理 `.gitkeep` 并对齐 `package.json`/`openai.yaml` 描述 | 低 | 否（优化） | `013` |
| **AUD-17** | 模型评估 Tier 3 | `evals/` 仅有静态用例文件，缺少三端实测评估记录与结果归档约定 | `evals/frontend-init/evals.json`、`evals/docker-log-stack/evals.json` 无运行记录文件与跨宿主触发实测结果 | 无法量化验证 `description` 在 Codex / Claude Code / Antigravity 三端的实际触发精度 | **P2** | 建立轻量化 Tier 3 评估协议与记录目录（`evals/<skill>/reports/` 或文档模板），明确区分“用例存在 / Schema 通过 / 实测通过” | 低 | 否（补充） | `011` / `013` |
| **AUD-18** | 开发体验 DX | 每个 `pnpm skills:*` 命令无条件重新执行 `pnpm build` | `package.json:26-31` 均写为 `pnpm build && node dist/cli/main.js ...` | 日常高频调用略有额外编译耗时（当前源码极小约 0.5s，影响较轻） | **P3** | 暂保留安全优先策略（保证运行最新编译产物），后续 CLI 体积增大时再引入时间戳增量构建或 `bin` 入口 | 极低 | 否（暂保留） | 暂不立项 |

---

## 5. 现有 `frontend-init` v0.4.0 兼容性深度分析

作为重构后首个真实三端兼容性验证标杆，`skills/frontend-init/` 整体工程质量**非常高**，应严格保护既有能力，**不借重构扩展其业务功能**。

### 5.1 逐项核查结果

| 核查维度 | 现状判定 | 证据与说明 | 是否需迁移 |
| --- | --- | --- | --- |
| **Agent Skills 开放规范** | 符合 | `SKILL.md` 含合法 `name`/`description`/`license`/`metadata`，正文仅 **46 行**（远低于 500 行上限） | 保留 |
| **渐进式上下文加载** | 优秀 | 5 份 `references/*.md` 全部通过相对链接按场景按需引导加载 | 保留 |
| **自包含与零仓依赖** | 优秀 | `scripts/{plan,create,audit,enhance}.mjs` 及 `assets/shared/scripts/*.mjs` 仅依赖 `node:*` 内置模块，无任何仓根 `node_modules` 或 `tsx` 引用 | 保留 |
| **独立分发与脱离 Skill 运行** | 已验证通过 | `tests/frontend-init.test.ts`（L203-212）已实测生成项目脱离 Skill 后可独立运行 `check-boundaries.mjs`、`check-dist.mjs`、`release-rehearse.mjs` | 保留 |
| **无绝对路径 / 无敏感信息** | 通过（静态校验） | 经 `skill-validator` 与 `grep` 核查，零本机绝对路径与凭据 | 保留（待扩大扩展名复扫） |
| **Codex 兼容性** | 静态兼容 + 已局部试用 | 具备 `agents/openai.yaml`（`model-invoked` 默认模式）；需在重构后补充三端完整实测记录 | 补充实测 |
| **Claude Code 兼容性** | 静态兼容 | 标准 `SKILL.md`，未依赖仅限 Codex 的语法 | 补充实测 |
| **Antigravity 兼容性** | **静态兼容，真实宿主未验证** | `SKILL.md` + `references/` + `scripts/` + `assets/` 完全符合 Antigravity 开放规范；但尚未通过 `skills:install --target antigravity` 安装并在真实 Antigravity 会话中实测触发与脚本执行 | 需在 M6 实测 |
| **脚本相对路径表达** | **存在跨项目歧义** | `SKILL.md:29-40` 直接写 `node scripts/plan.mjs`，未注明“相对本 Skill 目录（`SKILL.md` 所在目录）解析”；当用户在业务项目根目录唤醒 Skill 时，部分 Agent 可能误在目标项目 CWD 执行 | **需微调（M6）** |
| **来源仓库信息隔离** | **轻度残留** | `SKILL.md:45` 与 `references/baseline-v1.md:15,45` 举例提及 `@oryxjs/*`；`adapters/*/adapter.json` `forbiddenPatterns` 含 `@oryxjs/`、`.oryxjs` | **需脱敏泛化（M6）** |
| **元数据与目录整洁度** | **轻微漂移** | `package.json` `description` 与 `SKILL.md` 略有差异；`references/.gitkeep`、`scripts/.gitkeep`、`assets/.gitkeep` 在非空目录中冗余残留 | **需清理（M6）** |
| **版本与 Changesets** | **存在遗留未消费** | `SKILL.md`、`package.json`、`evals.json` 三处均为 `0.4.0`（当前同步），但 `.changeset/` 遗留 3 份未消费的历史 changeset | **需清理（M5）** |
| **Tier 3 评估资产** | 用例完备，未执行 | `evals/frontend-init/evals.json` 含 2 正例 + 2 边界 + 2 反例，Schema 通过，但未记录三端真实模型运行结果 | **需补实测记录（M6）** |

---

## 6. 代码与文档漂移对照表

| 文档文件 | 当前文档内容 | 仓库实际真相 | 修复归属 |
| --- | --- | --- | --- |
| `AGENTS.md` | L9：“当前处于 **Phase 0（设计收敛）** 阶段”；L7：仅提 Codex 与 Claude Code；L22：“Phase 1 建好 Spec Kit 后...” | Phase 0–5C 均已完成，Spec Kit 1.2.5 已就绪，需升级为三端协作规范 | Feature `008` |
| `README.md` | L42：“## 规划中的生命周期命令（Phase 2 交付）”；L14：使用 Codex 专属 `$docker-log-stack` | 生命周期命令已全部交付；应升级为面向三端使用者的正式入口文档 | Feature `008` |
| `docs/Contributing.md` | L36：`pnpm verify` 仅列 3 步；L39/45：“Phase 2/3 完成后...”、“Phase 3 将补充...” | `pnpm verify` 已含 `build` 与 `validate`；Phase 2/3 早已交付 | Feature `008` |
| `docs/architecture.md` | L3：Phase 0 状态；L92：列 `artifact-check.yml` / `release.yml`；L128：列根 `CHANGELOG.md`；L150：列 `validate --strict` | 实际为 `skill-artifact-verify.yml`，无 `release.yml` 与根 `CHANGELOG.md`，无 `--strict` | Feature `008` / `009` |
| `docs/roadmap.md` | 仅记录旧版 Phase 0–5C | 保留为历史里程碑归档，新增 v2 演进里程碑 M1–M6 | Feature `008` |
