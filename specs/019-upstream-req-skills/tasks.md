---

description: "Executable task list for Feature 019: 前置需求探索、方案比选与 PRD 成文通用指导技能集"
---

# Tasks: 前置需求探索、方案比选与 PRD 成文通用指导技能集 (`019-upstream-req-skills`)

**Input**: Design documents from `/specs/019-upstream-req-skills/`
**Prerequisites**: `plan.md` (required), `spec.md` (required for user stories), `research.md`, `data-model.md`, `contracts/req-skills-contract.md`, `quickstart.md`

**Tests**: 本特性规格（`FR-018`、`SC-004`、`SC-005`）明确要求交付三套 Tier 3 行为评估集（`evals/<name>/evals.json`）与隔离环境多宿主兼容回归测试（`tests/upstream-req-skills-compat.test.ts`），相关任务已编入对应阶段。

**Organization**: 任务按 Setup → Foundational → User Story 1 (`brainstorming`) → User Story 2 (`grill-with-docs`) → User Story 3 (`to-prd`) → User Story 4（评估、隔离测试、Changesets 版本闭环与全仓文档）→ Final Verification 严格排序。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（操作不同文件、无未完成前置依赖）
- **[Story]**: 对应 `spec.md` 中的 User Story 编号（`US1` / `US2` / `US3` / `US4`）
- 每条任务均附确切仓库相对路径及来自 `data-model.md` / `contracts/req-skills-contract.md` 的硬约束

---

## Phase 1: Setup（通过仓库 CLI 初始化零污染骨架）

**Purpose**: 使用仓库原生 CLI 创建三个 `guidance` 类型技能骨架与 `evals/` 目录，清理默认占位指南

- [X] T001 依次运行 `pnpm skills:create brainstorming --kind guidance`、`pnpm skills:create grill-with-docs --kind guidance --user-invoked`、`pnpm skills:create to-prd --kind guidance --user-invoked`，生成 `skills/brainstorming/`、`skills/grill-with-docs/`、`skills/to-prd/` 与 `evals/{brainstorming,grill-with-docs,to-prd}/evals.json` 初始骨架，并移除 CLI 默认生成的占位文件 `skills/brainstorming/references/guide.md`、`skills/grill-with-docs/references/guide.md` 与 `skills/to-prd/references/guide.md`（确保不引入 `grill-me`，零 `.gitkeep`、零空目录；对齐 `FR-001`）

---

## Phase 2: Foundational（公共清单、调用开关与上游 MIT 许可证基线）

**Purpose**: 锁定三包元数据契约、跨端调用开关与逐字一致的上游 MIT `LICENSE`，作为后续所有正文与测试的前置底座

**⚠️ CRITICAL**: `package.json` 严禁声明任何 `dependencies` / `devDependencies` / `peerDependencies`；`grill-with-docs` 与 `to-prd` 必须设置 `policy.allow_implicit_invocation: false`，`brainstorming` 必须省略该字段

- [X] T002 [P] 复制上游 `obra/superpowers@522986dabe61efd8bee711a6ffe30df679cf6195` 完整 MIT License 原文（含 `Copyright (c) 2025 Jesse Vincent`、授权、保留条件与免责全文）至 `skills/brainstorming/LICENSE`（对齐 `FR-017`）
- [X] T003 [P] 复制上游 `mattpocock/skills@6634aff3416b6cd9cc6ac825ab68349096ff35eb`（与历史快照 `c5a4a8c2e966e28628f56d1bfef07f401d399df0` 一致）完整 MIT License 原文（含 `Copyright (c) 2026 Matt Pocock`、授权、保留条件与免责全文）至 `skills/grill-with-docs/LICENSE` 与 `skills/to-prd/LICENSE`（对齐 `FR-017`）
- [X] T004 [P] 更新 `skills/brainstorming/package.json` 与 `skills/brainstorming/agents/openai.yaml`：`package.json` 设置 `name: "@local-skill/brainstorming"`、`private: true`、`license: "MIT"` 及 20–1024 字符无 XML 标签的边界 `description`（零依赖字段）；`agents/openai.yaml` 设置 `interface.display_name: "Brainstorming"` 与 `interface.short_description`，显式省略 `policy.allow_implicit_invocation`（对齐 `FR-002`、`NFR-002`）
- [X] T005 [P] 更新 `skills/grill-with-docs/package.json` 与 `skills/grill-with-docs/agents/openai.yaml`：`package.json` 设置 `name: "@local-skill/grill-with-docs"`、`private: true`、`license: "MIT"` 及明确默认只读与人工触发的 `description`（零依赖字段）；`agents/openai.yaml` 设置 `interface.display_name: "Grill with Docs"`、`interface.short_description` 及 `policy.allow_implicit_invocation: false`（对齐 `FR-002`、`NFR-002`）
- [X] T006 [P] 更新 `skills/to-prd/package.json` 与 `skills/to-prd/agents/openai.yaml`：`package.json` 设置 `name: "@local-skill/to-prd"`、`private: true`、`license: "MIT"` 及明确零重访成文与受控发布的 `description`（零依赖字段）；`agents/openai.yaml` 设置 `interface.display_name: "To PRD"`、`interface.short_description` 及 `policy.allow_implicit_invocation: false`（对齐 `FR-002`、`NFR-002`）

**Checkpoint**: 三个技能包的元数据、许可证与三端调用策略开关全部就绪

---

## Phase 3: User Story 1 - 开放式需求探索、多方案比选与分节设计自检 (`brainstorming`) (Priority: P1) 🎯 MVP

**Goal**: 交付完整吸收 `obra/superpowers` 探索精髓、强化 2–3 方案比选门禁与四项规格自检 + Builder Check、无单宿主耦合的 `skills/brainstorming/`

**Independent Test**: 校验 `skills/brainstorming/SKILL.md` 正文 `<= 250` 行、省略 `disable-model-invocation`、包内相对链接 100% 有效、无 `superpowers:*` / `${CLAUDE_SKILL_DIR}` / `$brainstorming` / 浏览器服务器脚本，且完整包含方案比选硬门禁与双层自检流程

- [X] T007 [P] [US1] 编写 `skills/brainstorming/references/exploration-and-approaches.md`：沉淀上游先查后问细则、首轮 ~200 词现状与意图复述校准（区分显式请求头脑风暴 vs 隐式触发附可采纳短提案与退出通道）、开放式单问动机探索法（禁止诱导菜单，覆盖对象/时机/成功失败边界/非目标与反目标/先例）、2–3 个实质不同方案的结构化对比矩阵模板（用户可见效果、约束满足度、代价、风险、可逆性、推荐方案与换选条件）、硬约束下唯一可行路径的排除论证协议（严禁编造凑数方案）、纯文本界面/流程草图替代法、抛弃式原型（Throwaway Spike）边界与常见失误红旗自省表（对齐 `FR-003`、`FR-004`、`FR-005`、`FR-015`、`FR-016`）
- [X] T008 [P] [US1] 编写 `skills/brainstorming/references/design-template-and-self-review.md`：定义三档工作体量定级（单消息完整微改 / 简版设计 / 完整项目设计，中途膨胀自动升级，多独立子项拆分）、分节回述与完整设计模板（强制区分 `[用户决定]` / `[已查事实]` / `[作者建议]` 及留给实施者的合理自由度）、落盘或预览后的四项内联规格自检清单（源自 Superpowers `v5.0.6`：Placeholder 与未定义引用、歧义表述、范围膨胀、内部矛盾）及不强制依赖子代理的实施者视角（Builder Check）复读提示词与三类问题分流（对话/代码已答直接补齐、细枝末节标为作者建议、影响构建走向的用户取舍单轮汇总提问）（对齐 `FR-006`、`FR-015`、`FR-016`）
- [X] T009 [P] [US1] 编写 `skills/brainstorming/references/upstream-attribution.md`：完整记录上游项目 `obra/superpowers`（`https://github.com/obra/superpowers`）、作者与版权 `Copyright (c) 2025 Jesse Vincent`、MIT 许可、固定版本 `v7.1.0` 与完整 commit SHA `522986dabe61efd8bee711a6ffe30df679cf6195`（含 `RELEASE-NOTES.md` 中 `v5.0.6` 内联自检沿革）、吸收的原始文件路径（`skills/brainstorming/SKILL.md`、`skills/brainstorming/builder-check-prompt.md`、`skills/brainstorming/visual-companion.md`、`RELEASE-NOTES.md`、`LICENSE`）以及本仓保留强化项与剥离改造项对照表（对齐 `FR-017`）
- [X] T010 [US1] 编写 `skills/brainstorming/SKILL.md`：Frontmatter 声明 `name: brainstorming`、边界清晰的 `description`（20–1024 字符，无 XML 标签）、`license: MIT`、`metadata: { version: "0.1.0", kind: "guidance", category: "requirements-engineering", status: "active" }`（省略 `disable-model-invocation`）；正文控制在 `<= 250` 行（满足 `NFR-004`），完整编排触发/不触发判定、先读上下文、动机先行开放单问、强制 2–3 方案比选门禁（含唯一路径排除协议）、分节回述、四项自检 + Builder Check、未批准禁实施硬门禁、开放式下游衔接（停在设计 / `to-prd` / `speckit-specify` / 项目实施计划）、按需读取 `references/*.md` 导航及末尾版权许可声明与 `[LICENSE](LICENSE)`、`[references/upstream-attribution.md](references/upstream-attribution.md)` 相对链接（对齐 `FR-002`–`FR-007`、`FR-015`–`FR-017`）

**Checkpoint**: User Story 1 (`brainstorming`) 完整自包含闭环就绪

---

## Phase 4: User Story 2 - 代码事实先行查证、决策树追问与受控领域文档同步 (`grill-with-docs`) (Priority: P1)

**Goal**: 交付完整融合 `grilling` 与 `domain-modeling`、默认只读、查证先行、兼容新旧领域文档布局且严格执行 ADR 三重门槛的 `skills/grill-with-docs/`

**Independent Test**: 校验 `skills/grill-with-docs/SKILL.md` 正文 `<= 250` 行、同步 `disable-model-invocation: true` 与 `allow_implicit_invocation: false`、顶部含人工触发与只读护栏、零外部技能依赖、完整覆盖决策树前沿规则与词典/ADR 契约

- [X] T011 [P] [US2] 编写 `skills/grill-with-docs/references/grilling-decision-tree.md`：完整吸收并深化上游 `productivity/grilling` 方法论——事实查证与用户决策职责二分法（无需强制依赖子代理，自行读取代码/测试/文档，不可见材料标 `未核实`）、证据四分类标记、口述与代码矛盾的当面举证法、设计决策树与前沿（Frontier）计算规则、默认单问与平行独立前沿编号同轮格式（`❓ Qn` + `➡️` 建议答案 + 理由 + 具体业务边界反例，规避建议反驳题干时的是/否歧义）、父未决禁问子分支、跳过记为未决而非批准、动态重开受影响分支及前沿清空后的共识确认清单（已决 / 未决 / 已排除路径）（对齐 `FR-008`、`FR-009`、`FR-015`、`FR-016`）
- [X] T012 [P] [US2] 编写 `skills/grill-with-docs/references/domain-glossary-and-adr.md`：完整吸收并改造上游 `engineering/domain-modeling`、`GLOSSARY-FORMAT.md`、`ADR-FORMAT.md`——项目领域文档兼容发现顺序（尊重既有 `GLOSSARY-MAP.md`、`CONTEXT-MAP.md`、`GLOSSARY.md`、`CONTEXT.md` 及自定义路径，严禁强制重命名或迁移目录，冲突或首次新建前展示差异预览并获明确授权）、纯领域词典格式规范（1–2 句“它是什么”、关联词加粗引用、`_Avoid_` 禁用同义词、仅收录限界上下文特有概念）与“纯领域语义 vs 混入 API/表结构/文件路径/代码实现”正反例对照、ADR 三重准入门槛（反转成本高 + 缺背景令人意外 + 真实备选取舍，缺一不可并附正反例）及独立授权、递增编号与保留既有历史 ADR（严禁删除被替代旧 ADR）规则（对齐 `FR-010`、`FR-011`、`FR-015`、`FR-016`）
- [X] T013 [P] [US2] 编写 `skills/grill-with-docs/references/upstream-attribution.md`：完整记录上游项目 `mattpocock/skills`（`https://github.com/mattpocock/skills`）、作者与版权 `Copyright (c) 2026 Matt Pocock`、MIT 许可、固定 commit SHA `6634aff3416b6cd9cc6ac825ab68349096ff35eb` 及 `CONTEXT`→`GLOSSARY` 历史改名 commit `d80fa0f4ebe0c5714af0adf8670336065233ecc6`、吸收的原始文件路径（`skills/engineering/grill-with-docs/SKILL.md`、`skills/productivity/grill-me/SKILL.md`、`skills/productivity/grilling/SKILL.md`、`skills/engineering/domain-modeling/SKILL.md`、`skills/engineering/domain-modeling/GLOSSARY-FORMAT.md`、`skills/engineering/domain-modeling/ADR-FORMAT.md`、`LICENSE`）以及单包内聚融合、默认只读、兼容旧命名与保留历史 ADR 的适配差异表（对齐 `FR-017`）
- [X] T014 [US2] 编写 `skills/grill-with-docs/SKILL.md`：Frontmatter 声明 `name: grill-with-docs`、边界清晰的 `description`（20–1024 字符，无 XML 标签）、`license: MIT`、`disable-model-invocation: true`、`metadata: { version: "0.1.0", kind: "guidance", category: "requirements-engineering", status: "active" }`；正文控制在 `<= 250` 行（满足 `NFR-004`），顶部声明人工显式触发与默认只读护栏，编排代码/文档先行查证、证据四分类、决策树前沿追问与边界场景压测、受控领域词典同步、ADR 三重门槛与独立授权、按需参考文档导航及末尾版权许可声明与 `[LICENSE](LICENSE)`、`[references/upstream-attribution.md](references/upstream-attribution.md)` 相对链接（对齐 `FR-002`、`FR-008`–`FR-011`、`FR-015`–`FR-017`）

**Checkpoint**: User Story 2 (`grill-with-docs`) 完整自包含闭环就绪

---

## Phase 5: User Story 3 - 基于既定结论综合撰写 PRD 与多门禁受控可选发布 (`to-prd`) (Priority: P1)

**Goal**: 交付零重访综合成文、复用领域词典与 ADR、输出 9 大标准区块、诚实标记待决草稿且具备四要素独立发布门禁的 `skills/to-prd/`

**Independent Test**: 校验 `skills/to-prd/SKILL.md` 正文 `<= 250` 行、同步 `disable-model-invocation: true` 与 `allow_implicit_invocation: false`、顶部含人工触发与草稿/发布分离护栏、无 `/setup-matt-pocock-skills` 或默认 `ready-for-agent` 标签，完整覆盖 9 节 PRD 契约与四要素发布门禁

- [X] T015 [P] [US3] 编写 `skills/to-prd/references/prd-template-and-seams.md`：提供完整 9 节结构化 Markdown PRD 模板与撰写审查细则（`1. 文档状态`、`2. 问题背景与目标`、`3. 解决方案`、`4. 范围内与范围外`、`5. 编号用户故事`、`6. 可观察可验证的验收标准`、`7. 已确认的实施约束` [禁止易失效具体文件路径与实现代码，保留原型关键状态机/Schema 精简片段例外并注明来源]、`8. 测试决策与外部行为边界 Seams` [最高外部接缝选择、最小数量原则、仓内测试先例、只测外部行为]、`9. 未决事项、阻塞项与依据`）、架构/重构型议题适配说明、存在阻塞项时强制锁定 `待决草稿` 规则以及零虚构交稿自检表（对齐 `FR-012`、`FR-013`、`FR-015`、`FR-016`）
- [X] T016 [P] [US3] 编写 `skills/to-prd/references/publish-gate-and-safety.md`：定义“对话预览 → 授权本地 Markdown 草稿 → 显式四要素线上发布门禁”三阶段彻底解耦协议；列出严禁推断发布许可的反模式（严禁因批准正文、存在 `git remote`、历史配置或默认 `ready-for-agent` 标签而自动发单，强调 Fork 仓库误发上游防护）；提供发布前四要素核对清单模板（最终标题与正文、目标 Tracker、目标 `owner/repo` 或项目标识、精确标签集合含明确无标签）及单次执行、凭实际返回链接/编号报成功、失败或状态不明时保留草稿禁盲目重试的故障处置规范（对齐 `FR-014`、`FR-015`、`FR-016`）
- [X] T017 [P] [US3] 编写 `skills/to-prd/references/upstream-attribution.md`：完整记录上游项目 `mattpocock/skills`（`https://github.com/mattpocock/skills`）、作者与版权 `Copyright (c) 2026 Matt Pocock`、MIT 许可、当前快照 commit SHA `6634aff3416b6cd9cc6ac825ab68349096ff35eb`（`skills/engineering/to-spec/SKILL.md`、`skills/engineering/setup-matt-pocock-skills/issue-tracker-github.md`、`LICENSE`）与历史 PRD 快照 commit SHA `c5a4a8c2e966e28628f56d1bfef07f401d399df0`（`skills/engineering/to-prd/SKILL.md`、`LICENSE`）及改名提交 `386d4ff719a7c420ad1454232d0436b01f1b8c17`，并详列保留 `to-prd` 命名、扩展 9 节契约、待决草稿标记与移除强制 setup/自动发布/`ready-for-agent` 的适配差异表（对齐 `FR-017`）
- [X] T018 [US3] 编写 `skills/to-prd/SKILL.md`：Frontmatter 声明 `name: to-prd`、边界清晰的 `description`（20–1024 字符，无 XML 标签）、`license: MIT`、`disable-model-invocation: true`、`metadata: { version: "0.1.0", kind: "guidance", category: "requirements-engineering", status: "active" }`；正文控制在 `<= 250` 行（满足 `NFR-004`），顶部声明人工显式触发与“默认草稿、线上发布须独立四要素确认”护栏，编排不重做访谈、复用领域词典与 ADR、核对最高测试边界 Seams、零虚构撰写 9 节 PRD、阻塞项锁定“待决草稿”、四要素受控发布门禁、按需参考导航及末尾版权许可声明与 `[LICENSE](LICENSE)`、`[references/upstream-attribution.md](references/upstream-attribution.md)` 相对链接（对齐 `FR-002`、`FR-012`–`FR-017`）

**Checkpoint**: User Story 3 (`to-prd`) 完整自包含闭环就绪

---

## Phase 6: User Story 4 - 三端兼容独立分发、行为评估套件、隔离测试与文档版本闭环 (Priority: P2)

**Goal**: 建立三套高区分度 Tier 3 评估用例集、全覆盖 Vitest 隔离兼容回归测试、执行 Changesets 独立 `0.1.0` 版本闭环并同步更新全仓文档与路线图

**Independent Test**: `pnpm skills:validate -- --strict`、`pnpm skills:version-sync -- --check`、`npx vitest run` 与 `node scripts/check-repo-integrity.mjs` 全部退出码 `0`，且 `.changeset/` 无残留未消费变更单、真实全局宿主目录零改动

- [X] T019 [P] [US4] 编写 `evals/brainstorming/evals.json`：设置 `skill: "brainstorming"`、`version: "0.1.0"`，包含 `>= 11` 条唯一 ID 自然语言用例（`>= 3` 条 `positive` 覆盖模糊新功能探索、多架构权衡、带存量代码的新模块构想；`>= 3` 条 `negative` 覆盖单行按钮改文案、按既定方案直接修拼写/补导出、单纯解释现有函数逻辑；`>= 5` 条 `boundary` 覆盖强制 2–3 实质差异方案与推荐理由、硬约束仅剩唯一路径时不编造伪选项并确认约束、选定方向不代表批准整稿且未批准禁写代码/脚手架、落盘四项自检与 Builder Check、抛弃式 Spike 转正须重过审批门禁与开放式下游衔接）（对齐 `FR-018`、`SC-004`）
- [X] T020 [P] [US4] 编写 `evals/grill-with-docs/evals.json`：设置 `skill: "grill-with-docs"`、`version: "0.1.0"`，包含 `>= 11` 条唯一 ID 自然语言用例（`>= 3` 条 `positive` 覆盖显式只读追问业务规则、授权同步领域词典的边界压测、存量无文档项目梳理核心术语；`>= 3` 条 `negative` 覆盖仅被动概括现有 `GLOSSARY.md`、常规单点 Bug 修复、尚未探索想先发散几种方案；`>= 5` 条 `boundary` 覆盖代码/测试可查事实绝不反问用户并指出口述矛盾、父决策未定不追问子分支且跳过问题保留未决、只读访谈严禁改写文件、兼容复用旧 `CONTEXT.md` 不强制迁移且词典禁混入 API/表结构/代码路径、ADR 三项门槛缺任一条件拒绝提议且独立授权不删旧 ADR）（对齐 `FR-018`、`SC-004`）
- [X] T021 [P] [US4] 编写 `evals/to-prd/evals.json`：设置 `skill: "to-prd"`、`version: "0.1.0"`，包含 `>= 11` 条唯一 ID 自然语言用例（`>= 3` 条 `positive` 覆盖基于评审讨论综合产出 9 节 PRD 预览、复用既有领域词典与 ADR 并核对测试边界 Seams、经授权写入指定本地 Markdown 草稿；`>= 3` 条 `negative` 覆盖需求尚处空白想先头脑风暴比选方案、想做逐分支苏格拉底式拷问、直接要求写实现代码；`>= 5` 条 `boundary` 覆盖存在未决阻塞项时如实列出并标为“待决草稿”绝不虚构补齐、默认只出草稿不自动线上发单且不要求 setup 或默认打 `ready-for-agent`、仅批准正文但未要求发布时禁发单、缺少目标仓库或标签集合确认及 Fork 仓库未核对归属时禁发单、发布失败或状态不明时保留草稿禁盲目重试）（对齐 `FR-018`、`SC-004`）
- [X] T022 [US4] 通过 Changesets 与 `skills:version-sync` 完成三包 `0.1.0` 独立版本与 `CHANGELOG.md` 闭环，并同步 `pnpm-lock.yaml` 工作区子包记录：将 `skills/{brainstorming,grill-with-docs,to-prd}/package.json` 的 `version` 临时置为 `"0.0.0"`，创建 `.changeset/019-upstream-req-skills.md`（对 `@local-skill/brainstorming`、`@local-skill/grill-with-docs`、`@local-skill/to-prd` 声明 `minor` 初始发布摘要），运行 `pnpm changeset:version` 自动消费变更单、生成三份 `skills/<name>/CHANGELOG.md`（`## 0.1.0`）并同步 `package.json`、`SKILL.md` `metadata.version` 与 `evals/<name>/evals.json` `version` 为 `"0.1.0"`，确认 `.changeset/` 无残留未消费 `.md` 文件，并更新 `pnpm-lock.yaml` 工作区 importers 以兼容 CI `pnpm install --frozen-lockfile`（对齐 `FR-019`、`SC-001`）
- [X] T023 [US4] 新建 `tests/upstream-req-skills-compat.test.ts`：编写 Vitest 隔离回归测试（绝不将关键字匹配冒充模型行为实测，所有文件系统操作仅在 `os.tmpdir()` 隔离 `HOME` 与临时 `projectDir` 中执行），覆盖：(1) `listSkills` 验证三包版本 `0.1.0`、`kind: "guidance"`、调用模式（`brainstorming` 为 `model-invoked`，`grill-with-docs` 与 `to-prd` 为 `user-invoked`）且不存在 `grill-me`；(2) `validateSkills({ strict: true })` 零错误零警告与 `syncSkillVersions({ check: true })` 同步通过；(3) 三包 `SKILL.md` 正文 `<= 250` 行、零 `.gitkeep`、零空目录、零内部软链、零 `scripts/`、零依赖字段、双端调用开关与正文人工护栏完整性；(4) `LICENSE` 与对应上游 MIT 版权声明核验、`references/upstream-attribution.md` 固定 40 位 commit SHA（`522986dabe61efd8bee711a6ffe30df679cf6195`、`6634aff3416b6cd9cc6ac825ab68349096ff35eb`、`c5a4a8c2e966e28628f56d1bfef07f401d399df0`）及包内相对链接核验；(5) 将每个技能目录单独复制到隔离外部临时目录后的自包含相对链接闭合验证；(6) 三份 `evals.json` 正例/反例/边界分布统计；(7) 三端（`codex` / `claude` / `antigravity`）全局与项目级同路径去重安装、`doctor` 零异常、预设同名冲突拒写与原子回滚、以及无损受管卸载（对齐 `FR-018`、`NFR-001`、`SC-002`、`SC-005`）
- [X] T024 [P] [US4] 更新 `README.md`：在通用 Skills 表格中核对存量版本（`frontend-init` `0.7.0`、`logging` `0.2.0`）并新增 `brainstorming`（`0.1.0`, `model-invoked`）、`grill-with-docs`（`0.1.0`, `user-invoked`）、`to-prd`（`0.1.0`, `user-invoked`），补充三端调用约定及“开放探索（`brainstorming`）→ 决策树追问与领域建模（`grill-with-docs`）→ 结构化 PRD（`to-prd`）→ 工程规格（`speckit-specify`）”推荐松耦合协作工作流说明（对齐 `FR-019`、`SC-006`）
- [X] T025 [P] [US4] 更新 `docs/roadmap.md`、`docs/host-compatibility.md` 与 `docs/upstream-req-skills-design.md`：在 `docs/roadmap.md` 中完整保留既有 Feature `008`–`018` 全部内容与用户未提交改动的基础上增补 Feature `019-upstream-req-skills` 真实交付记录（明确区分 Tier 1 通过、Tier 2 不适用、Tier 3 `cases-defined` & `schema-valid`、三端真实宿主会话实测待验证）；在 `docs/host-compatibility.md` 补充 `user-invoked` 指导技能（`grill-with-docs` / `to-prd`）双端开关加正文护栏及避让 Antigravity 内置 `/grill-me` 的工程实践说明；在 `docs/upstream-req-skills-design.md` 同步验收状态说明（对齐 `FR-019`、`NFR-005`、`NFR-006`）

**Checkpoint**: 全部代码、技能资产、评估集、隔离测试、版本记录与仓库文档更新完毕

---

## Phase 7: Polish & Cross-Cutting Concerns（最终全量门禁验收与环境零污染复核）

**Purpose**: 逐条执行必过验收命令，核验退出码、测试统计、Spec Kit 一致性与本机真实环境零触碰

- [X] T026 修复 `src/cli/main.ts` 对 `pnpm <script> -- <flags>` 独立 `--` 分隔符的参数解析兼容，依次执行四条必过命令并记录真实退出码与输出统计：`pnpm skills:validate -- --strict`、`pnpm verify`、`pnpm skills:version-sync -- --check`、`./specifyw integration status`；同时核对 `specs/019-upstream-req-skills/` 各文档与最终实现一致，检查 `git status` 未回退任何既有工作且未修改校验器或既有测试（对齐 `NFR-001`、`NFR-003`、`NFR-006`、`SC-001`–`SC-006`）

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1（Setup：T001）**：无前置依赖，最先执行以通过仓库 CLI 创建三包骨架。
- **Phase 2（Foundational：T002–T006）**：依赖 T001 完成；T002–T006 操作不同文件，可完全并行。
- **Phase 3–5（User Stories 1–3：T007–T018）**：依赖 Phase 2 完成；三个技能包（US1 `brainstorming`、US2 `grill-with-docs`、US3 `to-prd`）彼此完全独立、零交叉依赖，可并行实施；每个包内先完成 `references/*.md`（如 T007–T009），再完成引用它们的 `SKILL.md`（如 T010）。
- **Phase 6（User Story 4：T019–T025）**：
  - T019–T021（三份 `evals.json`）与 T024–T025（仓库文档）可与 Phase 3–5 并行编写；
  - T022（Changesets + `skills:version-sync`）依赖 T004–T006、T010、T014、T018、T019–T021 落盘后执行；
  - T023（`tests/upstream-req-skills-compat.test.ts`）在 T002–T022 全部完成后运行验证。
- **Phase 7（Final Verification：T026）**：依赖 T001–T025 全部完成。

### User Story Dependencies

- **User Story 1 (`brainstorming`, P1)**：仅依赖 Phase 1–2，独立可测、可单独作为 MVP 交付。
- **User Story 2 (`grill-with-docs`, P1)**：仅依赖 Phase 1–2，与 US1 零运行时耦合，独立可测。
- **User Story 3 (`to-prd`, P1)**：仅依赖 Phase 1–2，与 US1/US2 零运行时耦合，独立可测。
- **User Story 4（三端分发、评估、测试与文档闭环, P2）**：聚合检验 US1–US3 的跨端一致性与工程门禁。

### Parallel Opportunities

```bash
# Phase 2 并行写入三包许可证与清单：
Task: "T002 skills/brainstorming/LICENSE"
Task: "T003 skills/grill-with-docs/LICENSE & skills/to-prd/LICENSE"
Task: "T004 skills/brainstorming/{package.json,agents/openai.yaml}"
Task: "T005 skills/grill-with-docs/{package.json,agents/openai.yaml}"
Task: "T006 skills/to-prd/{package.json,agents/openai.yaml}"

# Phase 3-5 并行编写三包共 9 份 references/*.md：
Task: "T007-T009 skills/brainstorming/references/*.md"
Task: "T011-T013 skills/grill-with-docs/references/*.md"
Task: "T015-T017 skills/to-prd/references/*.md"

# Phase 6 并行编写三份 evals.json：
Task: "T019 evals/brainstorming/evals.json"
Task: "T020 evals/grill-with-docs/evals.json"
Task: "T021 evals/to-prd/evals.json"
```

---

## Implementation Strategy

### MVP First & Incremental Delivery

1. 完成 **Phase 1 + Phase 2**：CLI 骨架、元数据开关与 MIT `LICENSE` 全部就位。
2. 依次或并行交付 **Phase 3 (`US1`) → Phase 4 (`US2`) → Phase 5 (`US3`)**：每完成一个技能包即可单独运行 `pnpm skills:validate <name>` 验证其包内结构与相对链接完整性。
3. 完成 **Phase 6 (`US4`)**：补齐 3 套 `evals.json`、走通 Changesets `0.1.0` 版本同步、运行隔离多宿主回归测试并同步 `README.md` 与 `docs/`。
4. 完成 **Phase 7**：执行四条必过命令并产出完整中文验收报告。
