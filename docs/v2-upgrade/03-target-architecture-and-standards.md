# 目标架构、生命周期升级、统一 Skill 规范、质量保障与文档治理设计

> **文档状态**：Phase 0 正式总体设计（待用户评审确认）  
> **设计日期**：2026-12-21  
> **关联文档**：[现状审计报告](01-audit-report.md) · [多宿主兼容性方案](02-multi-host-compatibility.md) · [Spec Kit 与实施路线](04-speckit-and-roadmap.md)

---

## 1. 五大领域目标架构

在完整保留 ADR-0001～0004 合理决策的前提下，将仓库演进为清晰解耦的五大领域，并严格限定依赖方向（产品层零反向依赖管理层与研发工具层）。

```mermaid
flowchart TB
  subgraph L1["1. Skill 产品层 (skills/<name>/) — 独立分发、零仓依赖"]
    P_MD["SKILL.md (Metadata + 决策编排)"]
    P_PKG["package.json (极简版本清单，零 devDeps/运行时外依赖)"]
    P_META["agents/openai.yaml (可选宿主元数据)"]
    P_RES["references/ + scripts/*.mjs + assets/ + adapters/"]
  end

  subgraph L2["2. Skill 管理层 (src/) — CLI 与生命周期核心"]
    CLI["src/cli/ (薄参数解析与输出格式化)"]
    LC["src/lifecycle/ (create / list / install / uninstall / doctor / version-sync)"]
    HOSTS["src/hosts/ (HostAdapter: codex / claude / antigravity / agents)"]
    CORE["src/core/ (discovery / frontmatter / paths / symlink)"]
    VAL["src/validators/ (结构 / 跨宿主 / 路径安全 / 密钥 / 脚本 / evals)"]
    SCH["src/schemas/ (Zod v4 统一契约)"]
  end

  subgraph L3["3. Skill 研发工具层 — 严格不进入对外分发"]
    SPEC[".specify/ + specifyw + tools/spec-kit/ + .venv-speckit/"]
    DEVSK[".agents/skills/speckit-* (Codex + Antigravity 共用)\n.claude/skills/speckit-* (Claude Code)"]
    GIT[".githooks/ + lefthook.yml"]
  end

  subgraph L4["4. 质量保障层 — 三层 QA + 跨宿主四级验证"]
    T1["Tier 1: Biome + tsc + Vitest 隔离单测 + skills:validate (--strict)"]
    T2["Tier 2: 隔离生成物验证 (可发现契约 + PR 路径触发)"]
    T3["Tier 3: evals/<skill>/evals.json + 三端模型评估记录"]
    CI[".github/workflows/ (ci.yml + skill-artifact-verify.yml)"]
  end

  subgraph L5["5. 文档与规格层 — 单一事实来源"]
    GOV["AGENTS.md (← CLAUDE.md) · .specify/memory/constitution.md"]
    DOCS["README.md · docs/ (架构/规范/兼容/路线/ADR)"]
    SPECS["specs/<NNN>-<feature>/ (各 Feature 实施规格与验收记录)"]
  end

  CLI --> LC
  CLI --> VAL
  LC --> HOSTS
  LC --> CORE
  LC --> VAL
  VAL --> CORE
  VAL --> SCH
  HOSTS --> CORE
  LC -.校验/软链.-> L1
  T1 --> L2
  T1 --> L1
  T2 --> L1
  T3 --> L1
  L3 -.仅用于开发维护本仓.-> L5
```

---

## 2. 目录结构审计与目标结构建议

经审计，当前顶层目录结构整体健康，**无需为了整齐而大动干戈**，也不提前创建无实际内容的空目录（如 `skills/<name>/adapters/` 仅在有扩展需求的 Skill 中出现）。仅对 `src/` 内部做轻量职责拆分，使 `src/cli/commands.ts`（当前 621 行）解除耦合：

```text
agent-skills/
├── AGENTS.md                       # 三端 Agent 协作单一事实来源（Codex / Claude / Antigravity）
├── CLAUDE.md -> AGENTS.md          # Claude Code 软链接
├── README.md                       # 面向使用者的统一入口（安装、可用 Skill、三端用法）
├── LICENSE                         # MIT
├── package.json                    # 根工具链与统一命令入口
├── pnpm-workspace.yaml             # packages: ["skills/*"]（继续不引入 Turborepo）
├── tsconfig.json / tsconfig.build.json
├── biome.json / vitest.config.ts / lefthook.yml
├── specifyw                        # 项目内隔离 Spec Kit 包装脚本
│
├── skills/                         # 【产品层】扁平目录，仅存放可交付通用 Skill
│   └── <skill-name>/
│       ├── SKILL.md                # 必填：开放规范入口
│       ├── package.json            # 必填：极简版本清单（严禁 devDependencies 与外部运行时依赖）
│       ├── CHANGELOG.md            # Changesets 维护的独立变更日志
│       ├── agents/openai.yaml      # 可选（user-invoked 必填）：Codex 展示与隐式调用策略
│       ├── references/             # 按需：详细规范与故障排查
│       ├── scripts/                # 按需：自包含 ESM .mjs（Node >= 22.13）
│       ├── assets/                 # 按需：模板与静态资源
│       └── adapters/               # 按需：仅多目标/多框架类 Skill 创建
│
├── src/                            # 【管理层】清晰轻量分层（拒绝过度插件化）
│   ├── index.ts                    # 公开常量与核心类型（向后兼容导出）
│   ├── cli/
│   │   ├── main.ts                 # CLI 入口、参数解析、退出码与帮助文案
│   │   └── format.ts               # 人类可读 / JSON 输出格式化
│   ├── core/
│   │   ├── discovery.ts            # 唯一 Skill 发现逻辑（消除 commands/validator 重复）
│   │   ├── frontmatter.ts          # YAML Frontmatter 解析与安全序列化
│   │   ├── paths.ts                # RepoContext、realpath 归一化、越界判定
│   │   └── symlink.ts              # lstat + readlink + realpath 无状态归属检测
│   ├── hosts/
│   │   ├── types.ts                # HostId / InstallScope / HostAdapter 接口
│   │   └── registry.ts             # codex / claude / antigravity / agents 声明式适配器
│   ├── lifecycle/
│   │   ├── create.ts               # 按 Skill 类型生成骨架（yaml.stringify，无冗余 .gitkeep）
│   │   ├── list.ts                 # 列出 Skill 元数据与多宿主状态
│   │   ├── install.ts              # 两阶段预检 + 安全安装 + 失败回滚
│   │   ├── uninstall.ts            # 受管归属确认 + 无损卸载 + 失效受管清理
│   │   ├── doctor.ts               # 跨宿主巡检（失效链接 / 冲突 / 遮蔽 / 形态漂移）
│   │   └── version-sync.ts         # Changesets 后的 package.json -> SKILL.md / evals 版本同步
│   ├── schemas/
│   │   ├── skill.ts                # Frontmatter / openai.yaml / package.json / SkillKind Zod Schema
│   │   └── evals.ts                # evals.json Zod Schema
│   └── validators/
│       ├── skill-validator.ts      # 编排器（支持 --strict 与按 Skill 过滤）
│       └── rules/                  # 按职责拆分校验规则（结构 / 跨宿主 / 链接 / 安全 / 脚本 / evals）
│
├── tests/                          # Vitest 确定性单测与隔离 HOME 集成测试
├── fixtures/                       # 正/反例 Skill 测试夹具
├── evals/                          # 【Tier 3】评估用例与实测报告（与运行时分发彻底分离）
│   └── <skill-name>/
│       ├── evals.json
│       └── reports/                # 按需记录真实宿主评估报告（可选）
├── docs/                           # 【长期文档层】架构、规范、ADR、路线、专题设计
│   ├── adr/                        # 0001-0004（已采纳）+ 0005-0006（拟议）
│   ├── frontend-init/              # frontend-init 历史与专题设计
│   └── v2-upgrade/                 # 本次架构审计与升级设计包
├── specs/                          # 【Spec Kit 规格层】002..007（历史/WIP）+ 008+（本次升级）
├── tools/spec-kit/                 # 固定 specify-cli 版本与重建说明
├── .specify/                       # 宪章、模板、脚本与集成清单
├── .agents/skills/                 # 【研发工具层】speckit-*（Codex + Antigravity）
├── .claude/skills/                 # 【研发工具层】speckit-*（Claude Code）
├── .githooks/                      # 本地安全与提交门禁
├── .github/                        # CI/CD 工作流与分支保护模板
└── .changeset/                     # Changesets 配置与待消费变更单
```

> **为什么不新建顶层 `packages/` 或引入 Turborepo**：`skills/*` 均是纯静态资源与自包含 `.mjs`，无包间构建依赖图；现有单 `src/` + `pnpm-workspace.yaml`（`packages: ["skills/*"]`）已能稳定支持几十个 Skill，构建测试总耗时不足 1 秒。

---

## 3. Skill 生命周期管理升级设计

### 3.1 命令保留、增强与取舍（遵守 YAGNI）

| 命令 | 决策 | 契约说明与演进理由 |
| --- | --- | --- |
| `pnpm skills:create <name>` | **增强** | 新增 `--kind <guidance\|audit\|scaffold\|automation>`、保留 `--user-invoked` / `--description` / `--dry-run`；改用 `yaml.stringify()`，仅按需创建有内容的目录 |
| `pnpm skills:list` | **增强** | 展示名称、版本、类型（`kind`）、调用模式与多宿主安装状态；支持 `--target`、`--all-targets`、`--scope global\|project`、`--project <dir>`、`--json` |
| `pnpm skills:install [names... \| --all]` | **增强（向后兼容）** | 保持默认目标 `codex,claude`（待用户确认是否升为 `codex,claude,antigravity`）；新增 `--target antigravity`、`--all-targets`、`--scope global\|project`、`--project <dir>`、`--skip-validate`；默认执行**安装前静态校验 + 两阶段预检 + 失败原子回滚** |
| `pnpm skills:uninstall [names... \| --all]` | **增强** | 新增 `--target antigravity`、`--all-targets`、`--scope global\|project`；继续严格仅删受管链接/受管清单条目 |
| `pnpm skills:validate [names...]` | **增强** | 补齐 `--strict`（任何 warning 视为失败退出非零）；支持 `--json`；新增孤儿目录、全文本扫描、内部软链、跨宿主可移植性规则 |
| `pnpm skills:doctor` | **增强** | 默认巡检全部已注册宿主（`codex,claude,antigravity,agents`）；新增 Antigravity 优先级遮蔽检测；新增 `--strict` / `--fail-on-issues` 使异常返回非零码（保持默认只读零破坏） |
| `pnpm skills:version-sync` | **新增（高价值）** | 在 `pnpm changeset:version` 后自动将 `skills/<name>/package.json` 版本同步至 `SKILL.md metadata.version`（并可选提示/同步 `evals/<name>/evals.json`），彻底消除 AUD-06 漂移 |
| `skills:info` / `skills:status` | **不单独新建** | 由 `skills:list [name] --json` 与 `skills:doctor` 覆盖，避免命令碎片化 |
| `skills:update` / `skills:upgrade` / `skills:sync` | **不单独新建** | 软链接模式下 `git pull` 即实时同步；`skills:install --all` 本身即幂等同步；仅当未来引入“远程外部包拉取”时再评估 |
| `skills:package` / `skills:eval` | **暂缓（P3）** | 当前尚无外部发布与自动化 LLM 评估执行器需求，待 M5/M6 验证稳定后按需立项 |

### 3.2 安全安装状态机与两阶段事务（解决 AUD-05）

```mermaid
sequenceDiagram
  autonumber
  participant U as 开发者 / CLI
  participant V as SkillValidator
  participant H as HostRegistry
  participant I as Installer (两阶段)
  participant FS as 文件系统 (目标宿主目录)

  U->>I: skills:install <names|--all> --target ... --scope ...
  I->>V: 阶段 0: 对目标 Skill 运行静态校验 (除非 --skip-validate)
  alt 存在 error 级别校验失败
    V-->>U: 阻断安装并输出错误明细 (退出码 1，零写入)
  end
  I->>H: 解析目标宿主目录并按物理路径去重
  loop 阶段 1: Preflight 全量只读预检
    I->>FS: lstat + readlink + realpath 判定目标归属
  end
  alt 存在任意 conflict-file / conflict-symlink / broken-external / stale-managed
    I-->>U: 默认整体中止 (零写入，退出码 1)，打印冲突与排查建议
  else 预检全部通过 (missing 或 already-linked)
    alt --dry-run
      I-->>U: 输出计划动作列表 (零写入，退出码 0)
    else 正式执行 (阶段 2: 事务写入)
      loop 仅对 missing 条目执行创建
        I->>FS: mkdirSync + symlinkSync (macOS/Linux: dir, Windows: junction)
        Note over I,FS: 记录本次新建路径栈 createdLinks[]
      end
      alt 中途发生 I/O 异常
        I->>FS: 逆序 unlink 本批次 createdLinks[] 自动回滚
        I-->>U: 报告失败与回滚结果 (退出码 1)
      else 全部成功
        I-->>U: 输出结果摘要 (退出码 0)
      end
    end
  end
```

### 3.3 跨平台安装方式支持矩阵

| 方式 | macOS | Linux | Windows | 归属判定 | 当前定位 |
| --- | --- | --- | --- | --- | --- |
| **Symbolic Link (`dir`)** | 已验证支持 | 官方支持（CI 验证） | 需开发者模式或管理员权限 | 无状态 `lstat+readlink+realpath` | macOS / Linux 首选 |
| **Directory Junction (`junction`)** | 不适用 | 不适用 | 支持（无需管理员权限，**待实测**） | 同 `lstat+readlink+realpath` | Windows 本地安装首选（标为“未在真实 Windows 实测”） |
| **Antigravity `skills.json` 受管片段** | 官方支持（**待实测**） | 官方支持（**待实测**） | 官方支持（**待实测**） | 独立受管文件 + 精准 `inherits` 条目 | Antigravity 目录软链若受限时的首选方案 |
| **Managed Copy** | 支持 | 支持 | 支持 | 需 SHA-256 清单防误删 | 仅作为未来独立离线导出/打包方案，不作默认开发安装 |

---

## 4. 统一 Skill 工程规范设计（升级 `docs/skill-authoring.md`）

### 4.1 Skill 类型分层与差异化要求（解决 AUD-15）

避免用脚手架类 Skill 的重型要求去捆绑纯知识指导型 Skill：在 `SKILL.md` 的 `metadata.kind` 中声明 4 类标准类型（可选，缺省按 `guidance` 处理）：

| Skill 类型 (`metadata.kind`) | 典型代表 | 必选文件 | 可选目录 | Tier 1 校验 | Tier 2 生成物验证 | Tier 3 评估要求 |
| --- | --- | --- | --- | --- | --- | --- |
| **`guidance`**（知识指导 / 规范型） | `logging` 规范、`observability` 指南、`docker-log-stack` | `SKILL.md`、`package.json` | `references/`、`assets/`、`agents/` | 全量静态校验（允许无 `scripts/`） | **不适用**（免强行配置） | 正例 + 反例 + 边界（≥2，推荐 ≥4） |
| **`audit`**（只读审计 / 评审型） | `code-review`、`project-audit` | `SKILL.md`、`package.json` | `references/`、`scripts/`、`agents/` | 全量校验 + 须声明只读边界 | 若含确定性检查脚本，须有 Vitest 单测 | 须包含“不得修改目标文件”断言 |
| **`scaffold`**（脚手架 / 代码生成型） | `frontend-init`、`backend-init` | `SKILL.md`、`package.json`、`scripts/` | `references/`、`assets/`、`adapters/`、`agents/` | 全量校验 + 脚本自包含 + 禁 `shell: true` | **必选**：隔离目录生成 → 脱离 Skill → 跑目标门禁 | 须含缺参拒写、冲突保护与边界用例 |
| **`automation`**（确定性脚本 / 运维编排型） | `database` 迁移辅助、`deployment` 预检 | `SKILL.md`、`package.json`、`scripts/` | `references/`、`assets/`、`agents/` | 全量校验 + 若有副作用须设 `user-invoked` 双端同步 | 须提供隔离沙箱 dry-run 与回滚演练测试 | 须含危险操作拒写与确认边界用例 |

### 4.2 五层渐进式上下文加载规范

1. **L1 · Metadata（常驻启动上下文）**：`name`（1–64 `a-z0-9-`，与目录一致）、`description`（20–1024 字符，第三人称，明确“做什么 + 何时触发 + 何时不触发”，禁 XML 标签）、`metadata`（`version`、`kind`、`category`、`status`）。
2. **L2 · `SKILL.md` 正文（激活时加载）**：严格控制在 **≤ 500 行**（推荐 50–250 行）。仅包含工作模式判断、分支决策、执行顺序、安全红线、以及指向 L3/L4/L5 的相对导航；**禁止写死单宿主语法**（`${CLAUDE_SKILL_DIR}`、`$skill-name`）。
3. **L3 · `references/`（按需加载）**：详细标准、对照样例、排错手册；`SKILL.md` 必须明确告知“什么条件下才读哪一份”。
4. **L4 · `scripts/`（确定性执行下沉）**：自包含 ESM `.mjs`（兼容 Node `>= 22.13`），仅依赖 `node:*` 与 Skill 目录内相对文件，严禁外部未内联 npm 包、严禁 `.ts` 源码直出、严禁 `shell: true`。脚本定位统一使用 `import.meta.url` 反推 `SKILL_ROOT`，并在 `SKILL.md` 明确提示“相对本 Skill 目录执行脚本”。
5. **L5 · `assets/` & `adapters/`（静态模板与可扩展契约）**：模板、静态配置与可插拔适配器；严禁携带空 `.gitkeep`、严禁出现任何来源仓私有包名、内网地址、本机绝对路径或明文密钥。

---

## 5. 质量保障、跨宿主验证与版本发布体系

### 5.1 三层 QA 升级清单

| 层级 | 现有基础 | 本次升级补齐项 | 触发时机与阻断策略 |
| --- | --- | --- | --- |
| **Tier 1 · 确定性校验与测试** | Biome、TS、Vitest 21 用例、基础 `skill-validator` | ① 全文本文件扫描（消除 `.ts/.vue/.conf/.alloy/.env` 盲区）；② 检出无 `SKILL.md` 孤儿目录与内部越界软链；③ 全目录 `.mjs/.js/.ts` 扫描；④ 禁止 `package.json` 外部 `dependencies`；⑤ 实现 `--strict` 与跨宿主语法泄漏检查；⑥ CI 补齐 `pnpm audit`、`docs/` 断链与 Spec Kit 清单完整性检查 | 每次 PR + Push 强制阻断（零 Token 成本） |
| **Tier 2 · 生成物与独立运行验证** | `skill-artifact-verify.yml`（仅手动触发且写死 `frontend-init`） | ① 对 `skills/frontend-init/**` 变更自动触发 PR 检查；② 定义通用可选脚本/契约（例如每个 `scaffold` Skill 可声明自测命令或由 `tests/` / CI 发现矩阵），让未来 `backend-init`、`database` 自动接入而无需复制粘贴 workflow | 变更对应 `scaffold`/`automation` Skill 的 PR 必过 + `workflow_dispatch` 手动全量回归 |
| **Tier 3 · 模型行为评估** | `evals/<name>/evals.json` Schema 校验 | ① 明确区分三态：`cases-defined`（用例存在） / `schema-valid`（结构通过） / `host-evaluated`（三端实测通过）；② 提供标准评估报告模板 `evals/<name>/reports/<version>-<host>.md`，记录正/负/边界触发率、按需加载遵守度与拒写行为 | 发版前 / 重大重构后人工或专用评估会话执行，严禁与 Tier 1 绿灯混为一谈 |

### 5.2 跨宿主四级验证模型

严禁把“模拟测试通过”直接汇报为“三端真实 IDE 已兼容”。每次交付必须按以下四级如实填报：

1. **L1 · 静态兼容**：通过 `pnpm skills:validate --strict`（Frontmatter、`openai.yaml`、相对路径、零单宿主硬编码）。
2. **L2 · 隔离环境单测**：在临时隔离 `HOME` 与临时 `projectDir` 中跑通 `install` / `list` / `doctor` / `uninstall` / 冲突保护 / 回滚（Vitest 自动化）。
3. **L3 · 生成物独立验证**：仅适用于 `scaffold`/`automation` Skill，脱离 Skill 目录运行目标产物自身门禁。
4. **L4 · 真实宿主实测**：在真实的 Codex、Claude Code、Antigravity 会话中分别验证发现、显式调用、隐式触发、`references/` 读取与 `scripts/` 执行（未实测必须标注 **待验证**）。

### 5.3 版本管理与 Changesets 闭环（解决 AUD-06）

1. **单一版本触发点**：所有版本升级均通过 `pnpm changeset` → `pnpm changeset:version` 驱动，**禁止手工修改 `package.json` 却留置未消费的 `.changeset/*.md`**。
2. **自动版本同步链**：将 `package.json` 中的 `changeset:version` 升级为 `changeset version && pnpm skills:version-sync`，自动回写 `skills/<name>/SKILL.md` 的 `metadata.version` 并校验 `evals/<name>/evals.json` 版本一致。
3. **外部独立分发适配性结论（本阶段仅分析不发布）**：
   - **仓库源码直链 / `skills.sh`（`npx skills add`）**：扁平自包含 `skills/<name>/` 天然 100% 兼容，零额外改造；
   - **GitHub Release / 独立目录压缩包**：未来按需提供 `skills:export <name>` 即可无痛打包，排除 `evals/` 与管理仓文件；
   - **Antigravity Plugin / Claude Plugin**：因 ADR-0001 扁平结构设计，未来可按需在根或导出产物中生成声明清单，无需改动 `skills/<name>/` 权威源码。

---

## 6. 文档治理方案（单一事实来源矩阵）

| 文档位置 | 唯一职责 | 目标读者 | 严禁重复维护的内容 |
| --- | --- | --- | --- |
| `README.md` | 仓库入口：定位、可用 Skill 列表、三端安装与日常使用速查 | 终端使用者 / 新访客 | 内部 Spec 实施细节、历史 Phase 流水账 |
| `AGENTS.md`（`CLAUDE.md` 软链指向它） | 三端 Agent 协作红线、目录边界、当前工作方式与 Spec-First 约束 | Codex / Claude Code / Antigravity | 长篇架构论述、具体某个 Skill 的业务规范（保持精炼，避免挤占 Antigravity 24KB/20K token 规则预算） |
| `.specify/memory/constitution.md` | 最高不可违背的工程治理原则与硬约束（带语义化版本） | 所有贡献者与 Spec Kit 分析门禁 | 具体 CLI 参数列表或阶段进度 |
| `docs/architecture.md` | **当前生效**的总体技术架构（M1 更新后取代 Phase 0 静态版） | 架构师 / 维护者 | 历史已废弃方案（历史决策放 ADR） |
| `docs/roadmap.md` | 当前实施路线、里程碑状态与验收证据索引 | 项目负责人 | 重复复制各文档正文 |
| `docs/adr/NNNN-*.md` | 关键架构决策、背景、取舍与不可逆影响（只追加不改写历史） | 维护者 / 审计者 | 日常操作手册 |
| `docs/host-compatibility.md` | 三端官方规范调研记录、兼容性矩阵与 Antigravity 实测状态（由 `v2-upgrade/02` 在 M1/M2 转正） | 开发者 / 维护者 | 与 `architecture.md` 重复的整体架构图 |
| `docs/skill-authoring.md` | Skill 编写标准、类型分级、五层渐进加载、十二项质量清单 | Skill 作者 | 仓库生命周期 CLI 内部实现细节 |
| `docs/Contributing.md` | 协作规范、Spec Kit 三端研发工作流、Git Hooks、Changesets 发版流程 | 贡献者 | Skill 编写细则（引用 `skill-authoring.md`） |
| `specs/<NNN>-<feature>/` | 单次 Feature 的需求规格、技术计划、任务列表与验收记录（历史快照） | Spec Kit 实施过程 | 替代长期维护的 `docs/` |
| `docs/v2-upgrade/` | 本次架构审计与升级设计包（升级全部完成后标为归档或精简转正至 `docs/`） | Phase 0 评审与 M1–M6 实施参照 | 与 `specs/` 任务细节重复 |
