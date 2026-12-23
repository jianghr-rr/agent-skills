# Implementation Plan: 前置需求探索、方案比选与 PRD 成文通用指导技能集

**Branch**: `feat/019-upstream-req-skills` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/019-upstream-req-skills/spec.md`

## Summary

本 Feature（`019-upstream-req-skills`）基于已确认的 [docs/upstream-req-skills-design.md](../../docs/upstream-req-skills-design.md)，引入并工程化改造三个可独立安装、零外部依赖、三端兼容（OpenAI Codex / Anthropic Claude Code / Google Antigravity）的前置需求与设计指导技能（`metadata.kind: guidance`，初始版本 `0.1.0`）：
1. **`skills/brainstorming/`**（`model-invoked`，源自 `obra/superpowers@522986dabe61efd8bee711a6ffe30df679cf6195` 及 `v5.0.6` 自检方法）：完整保留先读上下文、动机先行开放单问、强制 2–3 个实质不同方案比选（或唯一可行路径排除确认）、分节设计回述、四项内联规格自检 + 实施者视角 Builder Check，以及未批准前禁实施硬门禁；移除可视化服务器、固定路径自动提交与排他下游绑定，支持开放式工作流衔接。
2. **`skills/grill-with-docs/`**（`user-invoked`，融合 `mattpocock/skills@6634aff3416b6cd9cc6ac825ab68349096ff35eb` 的 `grill-with-docs`、`grilling` 与 `domain-modeling`）：默认只读访谈、先行查证代码/测试/既有文档、区分事实与决策、按决策树前沿（Frontier）苏格拉底式追问并给建议与边界场景；经明确授权后兼容 `GLOSSARY.md`/`CONTEXT.md` 等既有布局同步纯业务词典，仅在三重门槛齐备且获独立授权时记录 ADR 并完整保留历史记录；不分发同名 `grill-me` 避免与 Antigravity 内置命令冲突。
3. **`skills/to-prd/`**（`user-invoked`，综合 `mattpocock/skills@6634aff3416b6cd9cc6ac825ab68349096ff35eb` `to-spec` 与历史 `c5a4a8c2e966e28628f56d1bfef07f401d399df0` `to-prd`）：不重做访谈、零虚构复用领域词典与 ADR、核对最高外部测试接缝（Seams）、输出 9 大标准区块 Markdown PRD（存在未决阻塞项时强制标为“待决草稿”）；默认仅提供预览或授权本地草稿，将可选线上发布置于独立的四要素显式确认门禁之后。
4. 同步交付每包独立 MIT `LICENSE` 与 `references/upstream-attribution.md`、三套高区分度 Tier 3 评估集（`evals/<name>/evals.json`）、Vitest 隔离回归测试（`tests/upstream-req-skills-compat.test.ts`）、Changesets 独立版本记录与仓库文档更新。

## Technical Context

**Language/Version**: Markdown + JSON + YAML + TypeScript（`tests/upstream-req-skills-compat.test.ts`），Node.js `>= 22.13`

**Primary Dependencies**: 无新增依赖；三个 `skills/<name>/package.json` 均零 `dependencies` / `devDependencies` / `peerDependencies`

**Storage**: 纯静态文件系统资产（无数据库、无后台守护进程、无网络状态）

**Testing**: Vitest 隔离环境回归测试（全量既有测试 + 新增 `tests/upstream-req-skills-compat.test.ts`）+ `pnpm skills:validate -- --strict` + `pnpm verify` + `pnpm skills:version-sync -- --check` + `./specifyw integration status`

**Target Platform**: OpenAI Codex · Anthropic Claude Code · Google Antigravity（macOS / Linux / Windows 路径与调用语法中立）

**Project Type**: 通用 Agent Skills 产品包集合（`metadata.kind: guidance`）

**Performance Goals**: 每个 `SKILL.md` 正文控制在 `<= 250` 行（低于校验器 `500` 行上限），激活后按当前阶段仅需渐进读取 `1` 份方法论/模板参考文件，最小化上下文 Token 占用

**Constraints**:
- 必须使用 `pnpm skills:create` CLI 生成三个技能的初始骨架；
- 严禁修改、放宽或绕过 `src/validators/skill-validator.ts`、`src/schemas/*`、`scripts/check-repo-integrity.mjs` 或删减既有测试；
- 严禁触碰开发者真实的 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/`、`~/.gemini/config/skills/`、`~/.gemini/config/skills.json`；
- 严禁在本次研发与验收中创建任何真实线上 GitHub/Tracker Issue，严禁执行未授权的 Git 提交或远端推送；
- 完整保留当前分支基线已有的 Feature `014`–`017` 成果与工作区既有 `docs/roadmap.md` 修改；
- 调用 `.specify/scripts/bash/*.sh` 时必须显式传入 `SPECIFY_FEATURE_DIRECTORY=specs/019-upstream-req-skills` 与 `SPECIFY_FEATURE_NO_PERSIST=1`。

**Scale/Scope**: 3 个通用 `guidance` Skill 包（每包 7 个运行时文件，共 21 个文件）+ 3 份独立 `evals.json`（每份 `>= 11` 条正/反/边界用例）+ 1 份 Vitest 隔离回归测试文件 + 4 份仓库文档更新（`README.md`、`docs/roadmap.md`、`docs/upstream-req-skills-design.md`、`docs/host-compatibility.md`）。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

基于 `.specify/memory/constitution.md`（**v1.1.0**, 2026-12-21）逐条核验：

- **I. 单一权威源码与清晰边界**：**PASS** —— `brainstorming`、`grill-with-docs`、`to-prd` 唯一维护在扁平目录 `skills/<name>/` 下；不包含任何具体业务仓库私有知识、内网地址或凭据；未混入 `.agents/skills/` 或 `.claude/skills/`，亦未修改 Spec Kit 受管文件。
- **II. 可移植、自包含、依赖解耦**：**PASS** —— 将上游 `grill-with-docs` 的外部薄封装依赖（`grilling` + `domain-modeling`）内聚为单包自包含结构；每个包独立携带完整 MIT `LICENSE` 与 `references/upstream-attribution.md`；零外部运行时依赖、零 `devDependencies`、零越界相对链接、零内部软链接、零本机绝对路径；评估用例严格隔离在仓库根 `evals/<name>/evals.json`。
- **III. 规范兼容与三端一致**：**PASS** —— 遵循 `agentskills.io` 最小公共契约，不混淆 Google Antigravity 与 Gemini CLI，主动规避 Antigravity 内置 `/grill-me` 同名冲突；`brainstorming` 保持 `model-invoked`（双端同步省略禁用开关），`grill-with-docs` 与 `to-prd` 严格同步 `disable-model-invocation: true` 与 `policy.allow_implicit_invocation: false` 并在正文顶部保留人工显式触发护栏；正文剥离 `${CLAUDE_SKILL_DIR}`、`$skill-name`、`superpowers:*` 等单宿主/单插件硬编码语法；严格落实五层渐进式上下文加载。
- **IV. 无损生命周期与安全底线**：**PASS** —— 所有安装、卸载、诊断、冲突拒写与原子回滚测试均在 `os.tmpdir()` 隔离 `HOME` 与临时 `projectDir` 中执行，100% 零触碰真实全局目录；`grill-with-docs` 默认只读，`to-prd` 默认仅预览草稿且移除自动线上发单；全包零明文密钥、零 `shell: true`。
- **V. 三层质量保障严禁混淆**：**PASS** —— Tier 1 执行完整确定性静态校验与隔离集成单测；Tier 2 如实标注“纯 `guidance` 技能不适用”；Tier 3 严格区分 `cases-defined` / `schema-valid`（本次自动化达成）与三端真实宿主会话实测 `host-evaluated`（未在三端独立会话逐条跑通项如实标为“待验证”）。
- **VI. KISS、DRY、YAGNI 与规格一致性**：**PASS** —— 纯指导型能力不强造冗余脚本或可视化服务器；完整走通 `speckit-specify → clarify → plan → tasks → analyze → implement` 并使用 Changesets + `skills:version-sync` 维护独立版本；所有设计、规格与治理文档均使用中文。

**Post-Design Re-check**: **PASS** —— Phase 0 `research.md` 与 Phase 1 `data-model.md`、`contracts/req-skills-contract.md`、`quickstart.md` 已全部复核，无任何违反宪章条款或需豁免复杂度项。

## Project Structure

### Documentation (this feature)

```text
specs/019-upstream-req-skills/
├── spec.md                              # 功能规格说明（含 US1-US4、FR-001..019、NFR-001..006、SC-001..006）
├── checklists/
│   └── requirements.md                  # 规格质量检查清单（16/16 通过）
├── plan.md                              # 本实施计划
├── research.md                          # Phase 0 上游快照、入口融合与工程决策研究
├── data-model.md                        # Phase 1 清单、产出物状态机、发布门禁与评估数据模型
├── contracts/
│   └── req-skills-contract.md           # Phase 1 三个技能的目录、触发、工作流、权限与衔接契约
├── quickstart.md                        # Phase 1 本地确定性验收与隔离测试运行指南
└── tasks.md                             # Phase 2 可执行依赖排序任务清单（由 speckit-tasks 生成）
```

### Source Code (repository root)

```text
skills/
├── brainstorming/                       # 新增：需求探索、方案比选与设计自检 Skill（0.1.0, guidance, model-invoked）
│   ├── package.json
│   ├── CHANGELOG.md
│   ├── LICENSE
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   └── references/
│       ├── exploration-and-approaches.md
│       ├── design-template-and-self-review.md
│       └── upstream-attribution.md
├── grill-with-docs/                     # 新增：代码查证决策树访谈与受控领域建模 Skill（0.1.0, guidance, user-invoked）
│   ├── package.json
│   ├── CHANGELOG.md
│   ├── LICENSE
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   └── references/
│       ├── grilling-decision-tree.md
│       ├── domain-glossary-and-adr.md
│       └── upstream-attribution.md
└── to-prd/                              # 新增：既定结论综合撰写 PRD 与受控发布门禁 Skill（0.1.0, guidance, user-invoked）
    ├── package.json
    ├── CHANGELOG.md
    ├── LICENSE
    ├── SKILL.md
    ├── agents/
    │   └── openai.yaml
    └── references/
        ├── prd-template-and-seams.md
        ├── publish-gate-and-safety.md
        └── upstream-attribution.md

evals/
├── brainstorming/
│   └── evals.json                       # 新增：brainstorming 正/反/边界行为评估集（0.1.0）
├── grill-with-docs/
│   └── evals.json                       # 新增：grill-with-docs 正/反/边界行为评估集（0.1.0）
└── to-prd/
    └── evals.json                       # 新增：to-prd 正/反/边界行为评估集（0.1.0）

tests/
└── upstream-req-skills-compat.test.ts   # 新增：三包契约、单包独立复制、溯源完整性、CLI `--` 参数兼容与隔离多宿主生命周期回归测试

src/cli/
└── main.ts                              # 修复：兼容 pnpm `<script> -- <flags>` 透传的独立 `--` 分隔符，确保 `validate -- --strict` 与 `version-sync -- --check` 正确解析选项

docs/
├── upstream-req-skills-design.md        # 更新：标记“已确认”并在验收后同步最终实施状态
├── roadmap.md                           # 更新：保留既有全部内容与未提交改动，增补 Feature 019 交付记录
└── host-compatibility.md                # 更新：补充 user-invoked 技能（grill-with-docs / to-prd）人工护栏与内置 /grill-me 避让说明

README.md                                # 更新：通用 Skills 清单（对齐最新存量版本 + 新增三包）与前置需求协作工作流说明
pnpm-lock.yaml                           # 更新：同步 skills/* 子包空依赖 importers，保障 pnpm 与 CI --frozen-lockfile 通过
```

**Structure Decision**: 严格遵循 ADR-0001（扁平 `skills/<name>/`）、ADR-0002（每包极简 `package.json` 零依赖独立版本）、ADR-0004（`evals/<name>/` 与运行时物理分离）及 ADR-0005（三端统一源码 + `agents/openai.yaml` 同步策略）。

## Complexity Tracking

无宪章违规项，本表留空。
