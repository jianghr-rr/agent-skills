# Contracts: `brainstorming` · `grill-with-docs` · `to-prd` 技能接口与行为契约

**Feature**: `019-upstream-req-skills`  
**Version**: `0.1.0`  
**Target Hosts**: OpenAI Codex · Anthropic Claude Code · Google Antigravity

---

## 1. 三包目录与渐进式加载契约

三个技能包均独立位于 `skills/<name>/`，**零 `scripts/`、零 `assets/`、零 `adapters/`、零空目录、零 `.gitkeep`、零外部依赖**：

```text
skills/
├── brainstorming/
│   ├── package.json
│   ├── CHANGELOG.md
│   ├── LICENSE                                        # MIT: Copyright (c) 2025 Jesse Vincent
│   ├── SKILL.md                                       # <= 250 行：路由、比选硬门禁、自检与下游衔接
│   ├── agents/
│   │   └── openai.yaml                                # model-invoked（省略 policy.allow_implicit_invocation）
│   └── references/
│       ├── exploration-and-approaches.md              # 开放提问法、首轮校准、2-3 方案比选矩阵、唯一路径协议、Spike 与红旗表
│       ├── design-template-and-self-review.md         # 工作定级、分节设计模板、四项规格自检 + Builder Check 内联/子代理协议
│       └── upstream-attribution.md                    # obra/superpowers@522986dabe61efd8bee711a6ffe30df679cf6195 溯源与改动清单
├── grill-with-docs/
│   ├── package.json
│   ├── CHANGELOG.md
│   ├── LICENSE                                        # MIT: Copyright (c) 2026 Matt Pocock
│   ├── SKILL.md                                       # <= 250 行：人工触发护栏、只读默认、查证先行、决策树与受控文档同步
│   ├── agents/
│   │   └── openai.yaml                                # user-invoked（policy.allow_implicit_invocation: false）
│   └── references/
│       ├── grilling-decision-tree.md                  # 决策树与 Frontier 轮次法、❓/➡️ 格式、事实 vs 决策分离、场景压测与共识收尾
│       ├── domain-glossary-and-adr.md                 # GLOSSARY/CONTEXT 兼容发现、纯领域词典契约与正反例、ADR 三重门槛与历史保留
│       └── upstream-attribution.md                    # mattpocock/skills@6634aff3416b6cd9cc6ac825ab68349096ff35eb 溯源与融合说明
└── to-prd/
    ├── package.json
    ├── CHANGELOG.md
    ├── LICENSE                                        # MIT: Copyright (c) 2026 Matt Pocock
    ├── SKILL.md                                       # <= 250 行：人工触发护栏、零重访综合成文、9 节契约、待决草稿与发布四门禁
    ├── agents/
    │   └── openai.yaml                                # user-invoked（policy.allow_implicit_invocation: false）
    └── references/
        ├── prd-template-and-seams.md                  # 9 节完整 PRD 模板、最高外部测试边界（Seams）核对法、原型片段例外与自检表
        ├── publish-gate-and-safety.md                 # 预览/本地草稿/线上发布三阶段解耦、四要素确认模板、Fork 防呆与失败处置协议
        └── upstream-attribution.md                    # mattpocock/skills@6634aff3 + 历史 to-prd@c5a4a8c2 双快照溯源与改动清单
```

---

## 2. 触发边界与调用模式契约

| 技能 | `metadata.kind` | 调用模式 | Frontmatter `disable-model-invocation` | `openai.yaml` `allow_implicit_invocation` | 应当触发（In-Scope） | 严禁误触发（Out-of-Scope） |
| --- | --- | --- | --- | --- | --- | --- |
| **`brainstorming`** | `guidance` | `model-invoked` | 省略 | 省略 | 需求目标或实现方案未定、存在多种可行路线需权衡、新功能/新模块构想探索 | 意图与做法完全明确的单点小修（如改文案/改颜色/修明显拼写）、按已批准方案直接编码、纯代码解读或只读排障 |
| **`grill-with-docs`** | `guidance` | `user-invoked` | `true` | `false` | 用户显式点名调用 `grill-with-docs` 以压测方案/设计决策树、消歧业务术语或受控维护领域词典与 ADR | 模型绝不隐式自动触发；普通摘要/阅读既有 `GLOSSARY.md`、常规代码问答不触发 |
| **`to-prd`** | `guidance` | `user-invoked` | `true` | `false` | 用户在完成探索或访谈后显式点名调用 `to-prd`，要求将已定结论综合整理为结构化 PRD 草稿（及可选受控发布） | 模型绝不隐式自动触发；需求尚未开始探索（应先探索或访谈）、直接要求生成 Spec Kit `spec.md`/`tasks.md` 或直接写业务代码时不触发 |

---

## 3. 各技能输入、执行纪律与输出契约

### 3.1 `brainstorming` 行为契约

1. **Frontmatter `description`**：
   `Explores user intent, clarifies goals and constraints, compares 2-3 distinct approaches with trade-offs and a clear recommendation, and reviews designs section-by-section before implementation. Use when requirements are open-ended, ambiguous, or have multiple viable approaches for a new feature or architectural change; not for clear small tweaks, executing an already-approved plan, or simple code explanations.`
2. **输入**：自然语言构想、模糊需求，以及可选的目标项目代码库、历史文档或草稿路径。
3. **强制流程与门禁**：
   - **Step 1 · 先查后问（Look Before You Ask）**：先读相关代码、既有文档与前序上下文；材料能回答的绝不提问；材料不可访问时标 `未核实`。
   - **Step 2 · 确认为什么（Clarify the Why）**：先复述已理解的“谁、解决什么问题、为何现在做、成功与失败边界”；动机未明时采用无诱导选项的开放式单问（每次只问 1 个足以改变构建结果的问题；若为隐式自动触发，可在问题后附简短可采纳默认提案并允许用户显式退出访谈）。
   - **Step 3 · 独立方案比选（Mandatory 2–3 Approaches Gate）**：在写设计稿前，单独用一轮列出 **2–3 个实质不同的可行方案**，对比用户体验、约束满足度、实现代价、风险与可逆性，给出明确推荐与换选条件；若硬约束仅留唯一可行路径，必须列出被排除的真实方向与排除原因并停下确认约束，严禁编造凑数选项或静默跳过。
   - **Step 4 · 定级与分节回述（Size & Sectional Playback）**：按“单条消息可完整展示的微改 / 简版设计 / 完整设计”定级；按目标与非目标、关键场景、边界与失败处理、验收方式分节回述并区分 `[用户决定]` / `[已查事实]` / `[作者建议]`，逐节或整稿邀请纠偏；视觉结构需要辅助时使用纯文本草图或 Markdown 对比表（不启动浏览器服务器）。
   - **Step 5 · 四项规格自检与实施者视角复核（4-Point Self-Review & Builder Check）**：经用户授权落盘（或只读预览）后重新通读，逐项核查 **(1) Placeholder 与未定义引用、(2) 歧义表述、(3) 范围膨胀、(4) 内部矛盾**，并按实施者视角自问“实施者在哪一步不得不猜且猜错会改变计划”（可内联执行，不强制依赖子代理）；材料可答的直接修正，涉及用户取舍的汇总为单轮阻塞问题请用户拍板。
   - **Step 6 · 审批硬门禁与开放下游衔接（Hard Approval Gate & Open Handoff）**：整份设计未获用户明确批准前，**严禁**写产品代码、搭脚手架、装依赖或调用实施技能（经确认的 `throwaway` Spike 除外，且保留 Spike 代码须重新过门禁）；批准后不自动执行 `git commit`，不排他绑定任何外部技能，可按用户意愿停在设计稿、转 `to-prd`、交给 `speckit-specify` 或进入项目实施计划。

### 3.2 `grill-with-docs` 行为契约

1. **Frontmatter `description`**：
   `Conducts a user-invoked Socratic design-tree interview grounded in codebase facts to surface hidden assumptions and edge cases, with optional user-authorized domain glossary and ADR updates. Invoke explicitly when stress-testing a plan, clarifying domain rules, or curating project terminology; default read-only, and not for passive glossary summaries or unrequested background interruption.`
2. **输入**：用户显式调用指令、待压测方案/议题、目标代码库与（可选）既有领域文档及写入授权指令。
3. **强制流程与门禁**：
   - **Step 1 · 权限确认与代码先行查证（Default Read-Only & Fact Recon）**：默认**严格只读**（零文件创建、零文件修改）；先自行查阅项目说明、`GLOSSARY-MAP.md`/`CONTEXT-MAP.md`、`GLOSSARY.md`/`CONTEXT.md`、自定义领域文档、既有 ADR、相关代码与测试；严格区分 `已查事实（附出处）`、`用户决定`、`作者建议`、`未核实假设`；代码能查清的事实绝不问用户；代码与用户口述矛盾时先展示证据并请用户裁决。
   - **Step 2 · 决策树与前沿追问（Design Tree & Frontier Rounds）**：将待决事项构建为决策依赖树，仅提问前置条件已落定的前沿（Frontier）问题；默认一次一问，互不依赖的平行前沿决策可编号（`❓ Q1`、`❓ Q2`）同轮提出；每问必附 `➡️` 建议答案、理由与具体业务边界场景/反例；父决策未定前严禁追问或假定子分支；用户跳过某问时记为 `未决`，严禁视为默认同意；每轮回答后重算前沿，直至前沿清空并输出“已决 / 未决 / 已排除路径”清单请用户确认达成共识。
   - **Step 3 · 受控领域词典同步（Authorized Glossary Sync）**：仅在用户明确授权目标文件与更新范围后才写入词典；优先沿用项目既有 `GLOSSARY.md`、`CONTEXT.md`、`*-MAP.md` 或自定义路径，**严禁**强制迁移、重命名或创建无关目录；路径不明、多上下文冲突或首次新建前先给差异预览；词典仅写本上下文特有业务术语、1–2 句本质定义、关联加粗引用、`_Avoid_` 禁用同义词与业务语义边界，**严禁**混入 API、数据库结构、文件路径、代码实现或通用编程词汇。
   - **Step 4 · 受控 ADR 提议与历史保留（3-Gate ADR & History Preservation）**：仅当决策**同时满足** (1) 反转成本高、(2) 缺少背景会令人意外、(3) 存在真实备选取舍三项条件时才提议创建 ADR（缺任一条件不提议或说明未达标项）；词典写入授权不自动扩展至 ADR，须获独立授权；沿用既有 ADR 目录与递增编号，替代旧决策时保留历史 ADR 并在新 ADR 中交叉引用，**严禁**删除既有 ADR。

### 3.3 `to-prd` 行为契约

1. **Frontmatter `description`**：
   `Synthesizes settled design discussions, codebase facts, domain glossary terms, and ADRs into a structured 9-section Markdown PRD without re-running a full interview, keeping online tracker publishing behind explicit multi-step confirmation. Invoke explicitly when turning reviewed decisions into a reviewable PRD draft; not for initial brainstorming, open-ended grilling, or unapproved issue creation.`
2. **输入**：用户显式调用指令、前序会话讨论结论/设计稿、目标仓库既有领域词典/ADR/测试先例，以及（可选）本地保存路径授权或线上发布四要素授权。
3. **强制流程与门禁**：
   - **Step 1 · 上下文盘点与测试接缝核对（Context & Testing Seams Check）**：不重开完整访谈；读取并对齐项目既有领域词典术语与相关 ADR；梳理验证该功能外部行为的最高层级测试接缝（Testing Seams，优先复用已有外部测试入口，接缝数越少越好，理想为 1 个），在预览或成文时请用户核对。
   - **Step 2 · 零虚构九节综合成文（Zero-Hallucination 9-Section PRD Synthesis）**：严格基于已有结论与可核实事实撰写包含 9 个标准区块的 Markdown PRD（`1. 文档状态`、`2. 问题背景与目标`、`3. 解决方案`、`4. 范围内与范围外`、`5. 编号用户故事`、`6. 可观察可验证的验收标准`、`7. 已确认的实施约束`、`8. 测试决策与外部行为边界`、`9. 未决事项、阻塞项与依据`）；严禁虚构角色、指标、时限或未确认需求；实施约束不含易过时的具体文件路径与大段实现代码（仅允许精简保留能比散文更精确表达已定契约的原型状态机/Schema 片段并注明源自原型）；若存在未决阻塞项，状态必须标为 **`待决草稿`**，严禁声称已可实施。
   - **Step 3 · 默认草稿交付（Preview or Authorized Local Draft）**：默认在对话中输出完整 Markdown PRD 预览；仅当用户明确授权本地文件路径时写入本地 Markdown 草稿。
   - **Step 4 · 独立四要素线上发布门禁（4-Element Online Publish Gate）**：彻底移除 `/setup-matt-pocock-skills` 前置要求、自动发布与默认 `ready-for-agent` 标签；仅当阻塞项清零、用户显式要求发布，并在发布前预览核对中明确确认了 **(1) 最终标题与正文、(2) 目标 Tracker、(3) 目标仓库/项目归属（防 Fork 误发上游）、(4) 标签集合（可明确无标签）** 后，才通过用户环境可用工具执行单次发布；仅在拿到实际返回的链接或编号后才报告成功，失败或状态不明时保留草稿、如实报告、绝不盲目重试。

---

## 4. 跨技能松耦合衔接协议（Open Handoff Payload）

三个技能之间**零代码/指令级硬绑定**，任一技能单独安装均可独立闭环；当用户在同一项目组合使用时，通过自然语言对话或本地 Markdown 文档传递以下五项标准上下文：

1. **已确认决定（Settled Decisions）**：用户明确拍板的方案与业务规则；
2. **已核实事实与术语（Verified Facts & Glossary Terms）**：带出处的现状证据与规范领域名词；
3. **范围边界（In Scope / Out of Scope）**：本次明确包含与排除的事项；
4. **未决与阻塞项（Open Questions & Blockers）**：跳过或尚缺外部依据的问题；
5. **当前评审状态（Review Status）**：探索中 / 设计已批 / 待决草稿 / 已评审定稿（可无缝喂给 `speckit-specify` 进入正式工程规格流水线）。
