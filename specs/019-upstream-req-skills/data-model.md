# Phase 1 Data Model: 前置需求探索、方案比选与 PRD 成文通用指导技能集 (`019-upstream-req-skills`)

**Date**: 2026-12-23  
**Schemas Reference**: `src/schemas/skill.ts` · `src/schemas/evals.ts` · `src/validators/skill-validator.ts`

---

## 1. 运行时技能包清单模型（Skill Package Manifests）

每个技能包位于扁平目录 `skills/<name>/`（`<name> ∈ {"brainstorming", "grill-with-docs", "to-prd"}`），严格包含以下静态文件实体：

### 1.1 `SKILL.md` Frontmatter 实体（`SkillFrontmatter`）

| 字段 | 类型 | 必填 | 约束与校验规则 | 三包取值规范 |
| --- | --- | --- | --- | --- |
| `name` | `string` | 是 | `^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$`，1–64 字符，禁 `--`，与目录名严格一致，禁 XML 标签 | `"brainstorming"` / `"grill-with-docs"` / `"to-prd"` |
| `description` | `string` | 是 | 去首尾空白后 20–1024 字符，禁 XML 标签；必须明确说明“做什么 + 何时使用 + 何时不应使用” | 第三人称清晰边界描述（见契约文档） |
| `license` | `string` | 是 | 非空字符串 | `"MIT"` |
| `disable-model-invocation` | `boolean` | 条件 | `model-invoked` 必须省略；`user-invoked` 必须为 `true` | `brainstorming`: 省略；`grill-with-docs` / `to-prd`: `true` |
| `metadata.version` | `string` | 是 | 标准 SemVer，必须与 `package.json` `version` 及 `evals.json` `version` 严格一致 | `"0.1.0"` |
| `metadata.kind` | `enum` | 是 | `"guidance" \| "audit" \| "scaffold" \| "automation"` | `"guidance"` |
| `metadata.category` | `string` | 是 | 领域分类标识 | `"requirements-engineering"` |
| `metadata.status` | `string` | 是 | 生命周期状态标识 | `"active"` |

**正文约束**：
- 行数：`<= 250` 行（校验器上限 `<= 500` 行）。
- 链接：剥离代码块后所有相对链接必须在 `skills/<name>/` 目录内真实存在，零越界（`portability-escape`）、零绝对路径（`portability-no-absolute-link` / `portability-no-abs-path`）。
- 语法中立：零 `${CLAUDE_SKILL_DIR}`、零 `$<skill-name>`、零 `superpowers:*`、零 `/setup-matt-pocock-skills`。

### 1.2 `package.json` 实体（`SkillPackageJson`）

| 字段 | 类型 | 必填 | 约束与校验规则 |
| --- | --- | --- | --- |
| `name` | `string` | 是 | `"@local-skill/<name>"` |
| `version` | `string` | 是 | `"0.1.0"`（与 `SKILL.md` 及 `evals.json` 同步） |
| `private` | `boolean` | 是 | `true` |
| `description` | `string` | 是 | 与 `SKILL.md` `description` 对齐 |
| `license` | `string` | 可选 | `"MIT"` |
| `dependencies` / `devDependencies` / `peerDependencies` | `undefined` | 禁止 | 严禁声明任何非空依赖字段（`decoupled-dev-deps` / `decoupled-runtime-deps`） |

### 1.3 `agents/openai.yaml` 实体（`OpenAiYaml`）

| 字段 | 类型 | 必填 | 三包取值规范 |
| --- | --- | --- | --- |
| `interface.display_name` | `string` | 是 | `"Brainstorming"` / `"Grill with Docs"` / `"To PRD"` |
| `interface.short_description` | `string` | 是 | 精炼一句话能力与触发边界说明 |
| `policy.allow_implicit_invocation` | `boolean` | 条件 | `brainstorming`: 省略 `policy`；`grill-with-docs` / `to-prd`: `false`（与 `disable-model-invocation: true` 严格同步） |

### 1.4 版权与上游溯源实体（`LICENSE` & `references/upstream-attribution.md`）

| 文件 | 必填内容契约 |
| --- | --- |
| `LICENSE` | 对应上游仓库完整 MIT License 原文逐字副本（含版权行、授权条款、保留条件与免责声明全文） |
| `references/upstream-attribution.md` | 1. 上游项目名称与仓库 URL；2. 原作者与精确版权声明；3. 固定 commit SHA（完整 40 位哈希，含历史回溯快照 SHA）；4. 实际参考与吸收的上游原始文件路径列表；5. 本仓工程化适配差异摘要（保留项 / 融合强化项 / 移除项） |

---

## 2. 三个技能的业务产出物概念模型

### 2.1 `brainstorming` 产出物状态机与结构

**状态流转**：
`Context Recon` → `Intent & Why Clarification` → `2-3 Approaches Comparison (Gate 1: Direction Picked)` → `Sectional Design Playback` → `4-Point Self-Review & Builder Check` → `User Whole-Doc Approval (Gate 2: Approved)` → `Open Downstream Handoff`

- **特殊分支**：
  - `Trivial / Whole-in-Message Change`：直接展示变更并获确认，无需长设计稿。
  - `User Opt-Out`（仅限隐式触发）：声明关键默认前提后退出本技能门禁。
  - `Throwaway Spike`：经用户同意构建一次性验证原型，显式标记为 `throwaway`；若需保留代码，必须退回 `2-3 Approaches Comparison`。

**完整设计稿核心字段**：
1. 意图与背景动机（Why & Who）
2. 目标、非目标与反目标（Goals / Non-Goals / Anti-Goals）
3. 既有现状与硬性约束（附事实出处或 `未核实` 标记）
4. 备选方案对比（2–3 个实质不同方案的收益、代价、风险、可逆性，或唯一可行路径的排除证据）与选定理由
5. 关键交互/业务场景、边界条件与失败处理（明确标注：`[用户决定]` / `[已查事实]` / `[作者建议]`）
6. 验收方式与留给实施者的合理自由度
7. 自检记录（Placeholder / 歧义 / 范围膨胀 / 内部矛盾 + Builder Check 结论）

### 2.2 `grill-with-docs` 决策树与受控领域资产模型

**证据四分类模型**：
- `已查事实（Verified Fact）`：附具体代码文件、测试或既有文档出处，严禁反问用户。
- `用户决定（User Decision）`：经用户在本轮或前序对话明确拍板的选择。
- `作者建议（Recommended Call）`：附在 `➡️` 后的推荐答案、理由与边界反例，待用户确认。
- `未核实假设（Unverified Assumption）`：当前工作区不可访问或缺证据的前提，必须显式标出所缺材料。

**决策树节点（`DecisionNode`）**：
- `id`: 轮次内编号（如 `Q1`、`Q2`）
- `prerequisites`: 父决策列表（仅当全部 `settled` 时进入当前轮 `Frontier`）
- `question`: 具体业务/架构抉择及边界压测场景
- `recommendation`: `➡️` 推荐答案 + 理由 + 反例
- `status`: `open` | `settled` | `skipped-unresolved`（跳过绝不等同 `settled`）| `excluded`

**受控领域词典条目（`DomainGlossaryEntry`，仅授权后写入）**：
- 目标文件优先级：已有 `GLOSSARY-MAP.md` / `CONTEXT-MAP.md` 指向的子上下文词典 → 既有 `GLOSSARY.md` / `CONTEXT.md` / 项目自定义路径 → 经差异预览与路径授权后新建。
- 条目字段：`术语标准名（Canonical Term）`、`1–2 句本质定义（What it IS，加粗引用关联术语）`、`禁用同义词（_Avoid_）`、`语义边界说明`。
- 严禁出现字段：HTTP 路由、SQL 表/列、文件路径、类名/函数签名、代码片段、通用编程术语。

**受控架构决策记录（`ControlledADR`，仅三门齐备且独立授权后写入）**：
- 三重准入门槛（缺一不可）：`hardToReverse === true && surprisingWithoutContext === true && realTradeOff === true`。
- 存储规则：沿用项目既有 ADR 目录与最大递增编号；若替代旧决策，保留旧 ADR 文件并在新 ADR 中显式引用被替代编号，严禁删除历史 ADR。

### 2.3 `to-prd` 九节文档模型与四要素发布门禁

**PRD 九大必填区块（`PrdDocument`）**：
1. **文档状态（Document Status）**：`待决草稿（含阻塞项）` | `待评审草稿` | `已评审定稿`
2. **问题背景与目标（Problem Statement & Goals）**：用户视角痛点与可感知目标
3. **解决方案（Solution Overview）**：用户视角方案形态与核心交互
4. **范围内与范围外（In Scope & Out of Scope）**：明确本次交付边界与主动拒绝项
5. **编号用户故事（Numbered User Stories）**：`As a <role>, I want <capability>, so that <benefit>`（忠于已定范围，零虚构凑数）
6. **验收标准（Acceptance Criteria）**：关联故事的可观察前提、动作、结果及已知异常边界
7. **已确认的实施约束（Confirmed Implementation Decisions）**：模块职责、接口/状态契约（禁止易失效文件路径与实现代码，原型关键状态机/Schema 精简片段除外并须注明来源）
8. **测试决策与外部行为边界（Testing Decisions & Seams）**：最高层级外部测试接缝（Seam）、既有测试先例、只测外部行为原则
9. **未决事项、阻塞项与依据（Open Questions, Blockers & Evidence）**：缺口描述、影响范围、待决方及参考材料出处（非空阻塞项强制锁定状态为 `待决草稿`）

**线上发布四要素门禁（`PublishAuthorizationGate`）**：
仅当 `hasUnresolvedBlockers === false` 且以下 4 项均由用户在当前会话显式确认后才可执行单次线上发布：
1. `confirmedDraft`: 用户已审阅并确认最终标题与正文定稿；
2. `confirmedTracker`: 明确指定目标系统（如 GitHub Issues、GitLab Issues、Linear 等）；
3. `confirmedTargetRepoOrProject`: 明确指定并核对目标 `owner/repo` 或项目标识（严禁默认采信 Fork 远端）；
4. `confirmedLabels`: 明确指定标签列表或明确确认“不附加任何标签”（严禁默认附加 `ready-for-agent`）。

---

## 3. Tier 3 行为评估集数据模型（`evals/<name>/evals.json`）

遵循 `src/schemas/evals.ts`（`evalsFileSchema`）：

- `skill`: `"brainstorming"` | `"grill-with-docs"` | `"to-prd"`
- `version`: `"0.1.0"`
- `cases`: `EvalCase[]`（每包 `>= 10` 条，ID 唯一）：
  - `positive`（`expectedTrigger: true`，`>= 3` 条，含可观察 `assertions`）
  - `negative`（`expectedTrigger: false`，`>= 3` 条，覆盖微调/日常任务与相邻技能边界反例）
  - `boundary`（`expectedTrigger: true`，`>= 5` 条，含高风险门禁与拒写/禁发单 `assertions`）
