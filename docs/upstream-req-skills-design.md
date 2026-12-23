# Spec Kit 前置需求探索、方案比选与 PRD 评审设计

**状态：已确认** · 调研日期：2026-12-23 · 确认日期：2026-12-23 · Feature：`019-upstream-req-skills`

建议交付三个可单独安装的 `guidance` Skill：用 **`brainstorming`** 比选方案，用 **`grill-with-docs`** 追问尚未解决的决策，用 **`to-prd`** 把已有结论写成可评审的 PRD。只保留一个访谈入口，不分发同名 `grill-me`；保留本地名 `to-prd`，明确它产出的是产品需求文档，不是 Spec Kit 规格。

**已确认决策**：采纳上述三个入口（`brainstorming` 为 `model-invoked`、`grill-with-docs` 与 `to-prd` 为 `user-invoked`）、下文的触发与写入边界，不额外引入 `grill-me`，并将 `to-tickets`、`zoom-out`、`improve-codebase-architecture`、`research`、`to-questionnaire`、`handoff` 等配套能力留待后续 Feature。现按 Spec Kit 标准流水线推进 `019-upstream-req-skills` 规格与实施。

## 1. 依据与编号

- 遵循 [AGENTS.md](../AGENTS.md)、[宪章 v1.1.0](../.specify/memory/constitution.md)、[新增手册](new-skill-playbook.md)、[编写规范](skill-authoring.md)。目标为 OpenAI Codex、Anthropic Claude Code、Google Antigravity。
- 当前工作区 `specs/` 已有两个 `016` 和 `017-frontend-init-monorepo-ai`；[路线图](roadmap.md) 又为 logging 预留 `017-logging-polyglot-and-k8s`、`018-logging-enterprise-backends`。按已用及预留编号的最大值加一，拟用 **019**，不重排历史编号。
- 当前 `feat/v2-architecture-upgrade` 工作区含尚未提交的路线图改动。调研时远端 `main`（`0ab2900`）已有 v1.1.0 和开发手册，但规格只到 013。保留当前工作区的编号依据和原有改动；确认后按手册从最新干净主线建独立分支，再核对两处占号，避免自动补号回退。路线图只增补本 Feature。

## 2. 上游证据与适配基线

从 GitHub 拉取两库默认分支 `main`，读取原文及根 LICENSE，并回查 Matt Pocock 仓库的改名历史。下表固定本次调研快照；后续适配按这些 SHA 复现，升级时重新核对差异。

| 仓库与作者 | 快照 SHA | 许可与版权原文 |
| --- | --- | --- |
| [obra/superpowers](https://github.com/obra/superpowers) · Jesse Vincent（obra）及贡献者 | [522986dabe61efd8bee711a6ffe30df679cf6195](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195) · v7.1.0 | [MIT](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/LICENSE) · `Copyright (c) 2025 Jesse Vincent` |
| [mattpocock/skills](https://github.com/mattpocock/skills) · Matt Pocock | [6634aff3416b6cd9cc6ac825ab68349096ff35eb](https://github.com/mattpocock/skills/tree/6634aff3416b6cd9cc6ac825ab68349096ff35eb) | [MIT](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/LICENSE) · `Copyright (c) 2026 Matt Pocock` |

### 2.1 哪些才是当前实现

| 能力 | 原文与沿革 | 对本仓的含义 |
| --- | --- | --- |
| 探索和设计 | [brainstorming](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/SKILL.md) 现有小改动、单一合理方案、用户退出访谈和试验原型等分支；项目级设计用 [Builder Check](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/builder-check-prompt.md) | 四项规格自检可追溯到 [v5.0.6 发布记录](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/RELEASE-NOTES.md#v506-2026-03-24)。本仓把它与当前的实施者视角检查合并，明确加强比选门禁。 |
| 访谈 | [productivity/grill-me](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/productivity/grill-me/SKILL.md) 只调用 [productivity/grilling](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/productivity/grilling/SKILL.md)；[engineering/grill-with-docs](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/engineering/grill-with-docs/SKILL.md) 另调用 [engineering/domain-modeling](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/engineering/domain-modeling/SKILL.md) | 两个入口均为手动调用的薄封装。只复制入口会丢失决策树、查证、领域冲突检查及 ADR 阈值。 |
| 领域文档 | 上游[将 CONTEXT 系列改名为 GLOSSARY 系列](https://github.com/mattpocock/skills/commit/d80fa0f4ebe0c5714af0adf8670336065233ecc6)，并提供 [词典格式](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/engineering/domain-modeling/GLOSSARY-FORMAT.md)和 [ADR 格式](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/engineering/domain-modeling/ADR-FORMAT.md) | 将命名视为项目约定，不触发文档迁移。 |
| PRD 成文 | [write-a-prd](https://github.com/mattpocock/skills/blob/a77fa6e7a6726f687aa36455b27ed8b7d09afdff/write-a-prd/SKILL.md) 包含访谈与 GitHub 提交；[4 月改名](https://github.com/mattpocock/skills/commit/aaf3050857a8d00c710c382c87a29b81341370aa)后逐步拆出访谈。[7 月改名](https://github.com/mattpocock/skills/commit/386d4ff719a7c420ad1454232d0436b01f1b8c17)前的 [engineering/to-prd](https://github.com/mattpocock/skills/blob/c5a4a8c2e966e28628f56d1bfef07f401d399df0/skills/engineering/to-prd/SKILL.md) 已只做综合，现名 [engineering/to-spec](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/engineering/to-spec/SKILL.md) | 当前没有独立的 `write-a-prd` 或 `to-prd`。以当前 `to-spec` 为主，另记历史 PRD 快照 `c5a4a8c2e966e28628f56d1bfef07f401d399df0`（[同一 MIT 声明](https://github.com/mattpocock/skills/blob/c5a4a8c2e966e28628f56d1bfef07f401d399df0/LICENSE)）。两版的七节模板和发布意图一致。 |

**发布行为核对**：现版 `to-spec` 与改名前的 `to-prd` 都要求写完发布到项目 Tracker，打 `ready-for-agent` 标签。具体的 `gh issue create` 在 [GitHub Tracker 模板](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/engineering/setup-matt-pocock-skills/issue-tracker-github.md)，并非这两个入口中的字面命令。仅删除命令仍可能经其他工具发布。

### 2.2 访谈入口选型

[Google 官方命令文档](https://antigravity.google/docs/commands/grill-me.md)明确列出内置 `/grill-me`：自行查代码、一次一问、给出建议。Matt 的 `grilling` 则按轮提出所有前置条件已满足的独立问题。不能假定同名自定义入口能覆盖内置命令，也不能假定内置命令会维护领域文档。

| 方案 | 收益 | 代价与判断 |
| --- | --- | --- |
| **A · 只分发 `grill-with-docs`，默认访谈，可选同步（推荐）** | 三端共用一套决策树；可只讨论不写文件；无同名冲突 | 名称容易让人误以为一定写文档，需在描述和首段明确只读默认值。 |
| B · 同时分发 `grill-me` 与 `grill-with-docs` | 纯访谈入口更直观 | Antigravity 同名风险；独立安装要求两份规则各自完整，容易漂移。 |
| C · 分发两个入口及共享底层 Skills | 最贴近上游的组合方式 | 四个发现入口、交叉调用和缺包降级，增加误触发及独立分发成本。 |

选择 A 时，纯访谈和文档同步只改变**写入权限**，查证与消歧深度相同。其他宿主无需模拟 Antigravity 命令。

## 3. 上游改动对照与评审规则

| 上游行为 | 本仓适配 | 完成条件 |
| --- | --- | --- |
| `brainstorming` 广泛覆盖创意任务，部分情况可直接动手或只列一路 | 仅在需求或方案需要探索时进入。明确的小修、既定方案的执行、单纯解释不触发。进入后，先读材料，理解目标，再比较 **2–3 个实质不同的方案** | 用户选定方向后分节评审；整份设计获批前不写正式规格、实施计划或产品代码，不搭脚手架、不安装依赖。 |
| 固定设计目录、按路径 Git 提交、可启动浏览器服务、要求独立审阅者 | 遵守项目目录与用户授权；可用文字草图或表格；以实施者视角自行复读。省略可视化服务器、Shell/CJS 脚本、自动提交和特定工具调用 | 交付获准的本地 Markdown 或只读预览，明确核查的是哪一版。 |
| 审批后强制且仅调用 `superpowers:writing-plans` | 删除首尾两处强制转交及排他限制，给出可选路径 | 可停在设计，也可按用户工作流转 PRD、将已审设计交给 `speckit-specify` 或进入项目计划。未安装其他 Skill 时交付文本即可。 |
| `grilling` 按轮查事实，要求派出子代理；`domain-modeling` 随时写词典，格式说明还建议删除被替代的 ADR | 将两套方法写进同一自包含包。自行读代码、文档和测试；按依赖追问；即时记录候选变更，按授权同步 | 无未说明的假设；不创建无关目录、不重命名词典、不删除既有 ADR。 |
| `to-spec` 综合讨论、确认测试边界、要求详尽故事，再调用项目 Tracker | 保留产品视角、已定决策与外部可观察的测试边界；补范围内、验收标准、未决事项和评审状态。取消强制 setup、默认标签和自动发布 | 故事与验收标准可追溯到已有材料；预览、批准内容和授权发布各自独立。 |

### 3.1 brainstorming：先确认为什么，再比较怎么做

1. 先读用户给出的资料、既有决定和相关实现。复述谁遇到什么问题、为何现在处理、成功和失败分别是什么。动机不明时先开放式提问，不先给选项诱导回答。每次只问一个足以改变结果的问题。
2. 单独展示 2–3 个方案。逐项说明用户会看到什么、满足哪些约束、牺牲什么、成本与可逆性；推荐一个并说明在什么条件下应换选。若约束仅剩一条可行路径，列出被排除的真实方向和理由，停下澄清能否调整约束；不拿改名或虚构选项凑数，不把单一路径算作比选完成。
3. 选定后按目标与非目标、关键场景、边界与失败处理、验收方式分节回述，逐节邀请纠正。用户改动前提时重开受影响的决定。明确区分用户决定、已查事实和作者建议；同意方向不代表批准整份设计。
4. 经授权落盘后重新读文件；只读时检查预览。逐项查 **占位或未定义引用、歧义、范围膨胀、内部矛盾**。再问“实施者在哪一步不得不猜，猜错会改变什么”。材料能回答的直接修正；涉及用户取舍的列为阻塞项，不用默认值填平。修订后复查并提交整稿评审。

### 3.2 grill-with-docs：把事实与选择分开

1. 先查目标项目说明、术语表和映射、相关 ADR、代码与测试。列出有出处的现状；代码与口述冲突时，说明差异，追问期望行为。材料不可访问时标明未核实及所缺证据。
2. 按“决定 → 依赖它的后续决定”组织问题。每轮只问前提已定的分支，默认一次一问；互不依赖的可编号同轮。每项给一个可接受或修正的建议、理由及反例，等待回答后重新计算后续分支。跳过不等于同意。最后复述已决、未决和被排除的路径，请用户核对。
3. 优先按项目指引及 `CONTEXT-MAP.md` / `GLOSSARY-MAP.md` 定位具体领域。沿用已有 `CONTEXT.md`、`GLOSSARY.md` 或自定义路径，检查文件实际用途。多处冲突、路径不明或无文档时先给差异预览；只有用户授权目标和范围才写入或新建。只更新已确认术语的定义、别名、关系与边界，不夹带 API、表结构、路径、代码或实现方案。
4. 只有**反转成本高、缺少背景会令人意外、存在真实备选及取舍**三项同时成立才提议 ADR。按既有位置和编号记录背景、选择、原因与代价；变更时引用被替代记录，保留历史。词典授权不自动扩展到 ADR。

**例**：测试表明当前只能整单取消，用户说“允许取消”。先说明已查到的整单限制，再问本次是否要支持部分取消。只有回答为是，才追问部分发货时哪些条目可取消。词典写“取消”的业务边界，测试文件路径只作为讨论证据。若用户跳过第二问，PRD 中保留未决，不能自行承诺可退款。

### 3.3 to-prd：先成文，后决定是否发布

| PRD 区块 | 评审要求 |
| --- | --- |
| 状态、问题背景、目标与方案 | 基于已有讨论、评审稿和可核实事实，用用户视角描述问题及所选方案。无需重复完整访谈。 |
| 范围内 / 范围外、编号用户故事 | 每条说明角色、需求与收益；不为增加条数虚构角色、指标、时限或功能。 |
| 验收标准、测试与已定约束 | 故事关联可观察的前提、动作、结果，覆盖已知失败和边界；优先已有外部测试入口。只记已定实现约束，不预写技术计划。 |
| 未决事项与依据 | 记录缺口、冲突、影响和需谁决定（已知时）。阻塞未解则标“待决草稿”，可建议返回访谈，不声称可实施或已通过评审。 |

默认给对话预览，或按授权写本地 Markdown 草稿。发布前展示具体标题、正文、Tracker、目标仓库或项目、标签集合（可明确无标签）。仅当用户明确要求线上发布、确认该稿与上述目标和标签，且阻塞项已解决时，才通过可用工具向指定目标发布一次。不得从当前 Git 远端、默认标签、历史配置或“文档看起来不错”推断发布许可。内容或目标变化需重新核对；权限不足或结果不明时保留草稿、报告状态，不盲目重试。只有取得实际返回的链接或编号才报告成功。

## 4. 三端分发与工程约束

在 `speckit-analyze` 无阻塞项并进入实施阶段后，使用 `pnpm skills:create <name> --kind guidance` 创建骨架，手动入口追加 `--user-invoked`。按[兼容性矩阵](host-compatibility.md)和[生成器](../src/lifecycle/create.ts)同步两个开关：

| 名称 | 模式 | Frontmatter `disable-model-invocation` | OpenAI YAML `policy.allow_implicit_invocation` | 理由 |
| --- | --- | --- | --- | --- |
| `brainstorming` | model-invoked | 省略 | 省略 | 未定方案可自动进入只读探索；写设计须有用户授权。 |
| `grill-with-docs` | user-invoked | `true` | `false` | 深度访谈打断当前任务，且可能涉及领域文档。 |
| `to-prd` | user-invoked | `true` | `false` | 成文需要明确意图，线上发布另行授权。 |

两个手动入口正文首段再次要求用户明确发起，避免单靠元数据。Antigravity 对禁用隐式调用的强制效果待真实宿主验证。仅在仓库使用说明中展示宿主调用写法；分发正文使用自然语言，不依赖插件前缀、专属变量、特定工具、子代理或其他 Skill。直接传递“已决内容、证据、范围、未决项、评审状态”即可衔接各阶段。

每包独立位于 `skills/<name>/`，保留生成的 `package.json`、`SKILL.md`、`agents/openai.yaml` 和按需引用的 `references/`。入口只保留判断与步骤；分别按需加载方案对照与自检、领域文档格式、PRD 模板与发布示例。初始版本 `0.1.0`，无运行时依赖、无脚本或宿主安装器。只指导交互式撰写，不引入自动文件转换、批量写入或发布程序。

**每包独立归属**：原样附对应上游完整 `LICENSE`（含授权、保留条款、免责全文），`references/upstream-attribution.md` 列出作者、版权、仓库、实际采用的源文件、完整 SHA、改写范围；`SKILL.md` 末尾注明版权、MIT、固定版本并用包内相对链接指向两者。访谈包覆盖两个底层实现和格式文件；PRD 包同时标注当前与旧名快照。单包复制后仍能审计来源。

## 5. 评估与验收计划

按[评估协议](../evals/README.md)在根目录 `evals/<name>/evals.json` 写唯一 ID、真实 prompt、类型、`expectedTrigger` 与可观察的 `assertions`。每包至少一条正例、一条反例和多条边界用例，分别判断是否触发和触发后是否守界。

| Skill | 正例（触发） | 反例（不触发） | 边界断言 |
| --- | --- | --- | --- |
| brainstorming | “团队要共享收藏，帮我比选方案。” | “把按钮文案改成收藏。” | 2–3 个有实质差异的方案、取舍与推荐理由；受限时不编造；分节确认，落盘自检，审批前不转实施。 |
| grill-with-docs | “用 grill-with-docs 追问取消规则，只讨论。” | “概括一下已有词典。” | 能查证的事实不提问；父决策未定不追问子分支；只读不写；复用旧词典；不混实现；ADR 缺任一条件不提议。 |
| to-prd | “用 to-prd 把这份评审记录整理成 PRD。” | “先帮我想几种方案。” | 默认只出草稿，未决不虚构；只确认正文、缺目标仓或缺标签确认时均不发布；不得默认加标签或重复提交。 |

**十二项门禁对应**（编号沿用[编写规范 §5](skill-authoring.md)）：

| 编号 | 实施时核对 |
| --- | --- |
| 1–4 | 结构与 Zod、目录同名及触发和排除条件（描述 20–1024 字符）、包内相对链接、独立复制与可移植性。 |
| 5–6 | Biome、严格类型检查、Vitest 隔离回归；核对开关、授权声明、包内引用和溯源。 |
| 7–8 | 上表正反例及边界断言；校验用例结构与实际运行分别记录。 |
| 9–10 | 敏感信息与依赖扫描，沿用只读权限 CI；本地执行与远端 CI 分开报告。 |
| 11–12 | Changesets 独立记版，三处版本一致；仅在临时 HOME 和临时项目检查安装预检、冲突拒写、失败回滚及受管卸载。 |

确认后依次执行 `speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement → 验收与总结`。调用 Spec Kit 脚本显式指定 `SPECIFY_FEATURE_DIRECTORY=specs/019-upstream-req-skills` 与 `SPECIFY_FEATURE_NO_PERSIST=1`（若占号变化则一起调整）。实施时更新 README 列表与路线图。全程不读写真实全局 Skill 目录或 Antigravity 全局清单。

- **Tier 1 及集成状态：已通过（2026-12-23）**。`pnpm skills:validate -- --strict`、`pnpm verify`、`pnpm skills:version-sync -- --check`、`./specifyw integration status` 全部退出码为 0。
- **Tier 2：不适用**。三包均为纯指导类（`metadata.kind: guidance`），不生成可执行工程。
- **Tier 3：`cases-defined` 与 `schema-valid` 已完成，三端 `host-evaluated` 待验证**。已在 `evals/{brainstorming,grill-with-docs,to-prd}/evals.json` 建立 35 条正例、反例与边界护栏用例；Codex、Claude Code、Google Antigravity 真实宿主会话实测留待发版前逐端执行并归档报告，绝不用真实线上发单做测试。

## 6. 可选配套能力（默认不纳入 019）

| 上游名称 | 当前状态与取舍 |
| --- | --- |
| `to-issues`、`to-plan` | 已[合并为 to-tickets](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/engineering/to-tickets/SKILL.md)，负责纵向拆票与阻塞依赖。留到规格之后，避免和 Spec Kit 任务拆分重叠。 |
| `zoom-out` | [上游已删除](https://github.com/mattpocock/skills/commit/e112a6b03cd7893a36760fea1d387dffa6cba80a)。旧版用领域语言解释模块与调用者；若需要可另评估只读代码导览。 |
| [improve-codebase-architecture](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/engineering/improve-codebase-architecture/SKILL.md)、`codebase-design` | 模块重构候选、HTML 报告、架构术语与选择；适合单独的架构评审 Feature。 |
| [其他在册能力](https://github.com/mattpocock/skills/blob/6634aff3416b6cd9cc6ac825ab68349096ff35eb/README.md#reference) | `research` 查证一手来源、`to-questionnaire` 异步收集外部决策、`handoff` 交接上下文，最贴近前置探索；`prototype`、`wayfinder`、`triage`、`tdd`、`code-review` 涉及原型、工单或开发流程，另行评估。 |
