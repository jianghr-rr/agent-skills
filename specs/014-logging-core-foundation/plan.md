# Implementation Plan: `logging` 通用日志工程 Skill 核心基线（v0.1.0）

**Branch**: `feat/014-logging-core-foundation` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/014-logging-core-foundation/spec.md`

## Summary

本 Feature（`014` / `v0.1.0`）交付通用日志工程 Skill `logging` 的独立可用 MVP 核心闭环：
1. 在扁平目录 `skills/logging/` 构建遵循 `agentskills.io` 与本仓 `guidance` 类型标准的运行时包（`SKILL.md` ≤ 260 行、`package.json`、`CHANGELOG.md`、`agents/openai.yaml`），采用 `model-invoked` 配合 9 大工作模式与三层权限护栏；
2. 交付 6 份技术栈无关核心参考文档（`core-standards.md`、`security-privacy.md`、`maturity-and-gates.md`、`selection-matrix.md`、`workflows-readonly.md`、`workflows-delivery.md`），覆盖七纵两横模型、M0–M5、LG01–LG15、五态证据模型与 9 大模式剧本；
3. 建立四维声明式适配器注册表 `adapters/registry.json` 并交付首个 P0 语言适配器 `adapters/languages/nodejs-typescript.md`（Pino 首选 + Winston 存量兼容），其余未实现适配器标为 `planned`、零空目录；
4. 在仓库根交付 `evals/logging/evals.json`（≥ 16 条正/反/边界用例），编写隔离环境兼容回归测试 `tests/logging-skill-compat.test.ts`，并同步转正 `ADR-0007`/`ADR-0008` 及更新 `README.md`、`docs/architecture.md`、`docs/roadmap.md`。

## Technical Context

**Language/Version**: Markdown + JSON + YAML + TypeScript（`tests/logging-skill-compat.test.ts`），Node.js `>= 22.13`

**Primary Dependencies**: 无新增依赖；`skills/logging/package.json` 零 `dependencies` / `devDependencies` / `peerDependencies`

**Storage**: 纯文件系统（无数据库、无运行时外部状态）

**Testing**: Vitest 隔离环境回归测试（原有全量测试 + `tests/logging-skill-compat.test.ts`）+ `node dist/cli/main.js validate --strict` + `node dist/cli/main.js version-sync --check` + `node scripts/check-repo-integrity.mjs` + Biome + `tsc --noEmit` + `./specifyw integration status`

**Target Platform**: OpenAI Codex · Anthropic Claude Code · Google Antigravity（macOS / Linux / Windows 跨平台路径中立）

**Project Type**: 通用 Agent Skill 产品包（`metadata.kind: guidance`）

**Performance Goals**: `SKILL.md` 正文 ≤ 260 行，单次按需加载仅读取 1–2 份参考文档与 1 份命中适配器，最小化上下文 Token 开销

**Constraints**:
- 严禁创建空目录或 `.gitkeep`；
- 严禁在 `SKILL.md` 或 `references/` 中出现指向 Feature `015` 尚未创建资产（`assets/gla-stack/`、`scripts/*.mjs`、`references/analytics-alerting.md`）的断链；
- 严禁出现任何业务私有信息、内部域名、本机绝对路径、明文凭据或触发密钥扫描器的超长示例串；
- 严禁触碰开发者真实 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/`、`~/.gemini/config/skills/`、`~/.gemini/config/skills.json`；
- 严禁修改 `src/` 管理代码、`skills/frontend-init/` 与 `.specify/memory/constitution.md`。

**Scale/Scope**: 1 个 Skill 核心包（11 个运行时文件）+ 1 份隔离评估集（≥ 16 用例）+ 1 份 Vitest 回归测试 + 5 份仓库治理文档同步

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）逐条核验：
- **I. 单一权威源码与清晰边界**：PASS —— 唯一维护在扁平目录 `skills/logging/`，零业务私有知识，未混入 `.agents/skills/` 或 `.claude/skills/`。
- **II. 可移植、自包含、依赖解耦**：PASS —— 零外部依赖、零本机绝对路径、零越界相对链接或内部软链，`evals/logging/` 严格隔离在仓库根。
- **III. 规范兼容与三端一致**：PASS —— `SKILL.md` 通过 Zod 校验，无 `${CLAUDE_SKILL_DIR}` 或单宿主调用符，采用 `model-invoked`（双端同步省略禁用开关）并在正文顶部声明三层权限与人工确认护栏，正文 ≤ 260 行。
- **IV. 无损生命周期与安全底线**：PASS —— 全部安装/卸载验证仅在 `os.tmpdir()` 隔离 `HOME` 与临时 `projectDir` 执行，零明文密钥。
- **V. 三层质量保障严禁混淆**：PASS —— 明确区分 Tier 1 静态校验与单测通过、`evals.json` 为 `schema-valid`、真实三端宿主 Tier 3 评估标为“待验证”；Feature `014` 为纯 `guidance` 文档+注册表包，不伪报 Tier 2。
- **VI. KISS、DRY、YAGNI 与规格一致性**：PASS —— 不引入多余依赖、不建空目录、不提前在 `014` 塞入 `015` 模板与脚本，同步更新 `docs/` 与 ADR 保持单一事实来源。

**Post-Design Re-check**: PASS（数据模型、契约与快速验证均满足上述六大原则，无任何违规项）。

## Project Structure

### Documentation (this feature)

```text
specs/014-logging-core-foundation/
├── spec.md                              # 功能规格说明
├── plan.md                              # 本实施计划
├── research.md                          # Phase 0 决策沉淀
├── data-model.md                        # 清单、注册表与评估集数据模型
├── quickstart.md                        # 端到端确定性验收指南
├── checklists/
│   └── requirements.md                  # 规格质量检查清单
├── contracts/
│   └── logging-skill-contract.md        # Skill 路由、参考文档与适配器接口契约
└── tasks.md                             # 可执行任务清单（由 speckit-tasks 生成）
```

### Source Code (repository root)

```text
skills/logging/                          # 新增：对外通用日志工程 Skill（v0.1.0）
├── package.json                         # 极简版本清单（0.1.0，零依赖）
├── CHANGELOG.md                         # 0.1.0 变更记录
├── SKILL.md                             # ≤ 260 行：Frontmatter + 9 模式路由 + 三层权限护栏 + 按需导航
├── agents/
│   └── openai.yaml                      # Codex 展示名与隐式调用默认配置
├── references/
│   ├── core-standards.md                # L1–L3 标准、字段/事件契约、10 类日志与审计边界、请求关联
│   ├── security-privacy.md              # L1–L7 安全威胁、源头四道脱敏、PII/注入与平台安全底线
│   ├── maturity-and-gates.md            # M0–M5 成熟度、LG01–LG15 门禁与五态证据报告模板
│   ├── selection-matrix.md              # 采集/存储/平台选型矩阵与决策树、高基数与 Logs vs Metrics
│   ├── workflows-readonly.md            # Tier A 只读 4 模式（inspect/audit/design/diagnose）剧本
│   └── workflows-delivery.md            # Tier B/C 5 模式（init/enhance/deploy/verify/operate）剧本
└── adapters/
    ├── registry.json                    # 四维适配器注册表（nodejs-typescript=verified-contract，其余=planned）
    └── languages/
        └── nodejs-typescript.md         # P0 语言适配器（Pino 首选 + Winston 兼容）

evals/logging/
└── evals.json                           # 新增：Tier 3 评估基线（≥ 16 条正/反/边界用例，0.1.0）

tests/
└── logging-skill-compat.test.ts         # 新增：隔离三端兼容、契约与卫生回归测试

docs/
├── adr/
│   ├── 0007-logging-single-skill-and-progressive-architecture.md  # 更新：状态转正为“已采纳”
│   └── 0008-logging-layered-contracts-and-gla-reference-stack.md # 更新：状态转正为“已采纳”
├── architecture.md                      # 更新：ADR 索引补充 0007、0008
└── roadmap.md                           # 更新：新增 logging Skill 演进路线（Feature 014–017）

README.md                                # 更新：Skills 表格登记 logging v0.1.0
```

**Structure Decision**: 完全沿用本仓库扁平 `skills/<name>/` + 仓库根 `evals/<name>/` + `tests/` 结构，严禁在 `skills/logging/` 内为 Feature `015`–`017` 预先创建空目录（如 `scripts/`、`assets/`、`adapters/collectors/`），确保零空目录、零 `.gitkeep` 且零断链。

## Complexity Tracking

无宪章违规项，本表留空。
