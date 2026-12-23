---
name: grill-with-docs
description: Conducts a user-invoked Socratic design-tree interview grounded in codebase facts to surface hidden assumptions and edge cases, with optional user-authorized domain glossary and ADR updates. Invoke explicitly when stress-testing a plan, clarifying domain rules, or curating project terminology; default read-only, and not for passive glossary summaries or unrequested background interruption.
license: MIT
disable-model-invocation: true
metadata:
  version: "0.1.0"
  kind: guidance
  category: requirements-engineering
  status: active
---

# Grill with Docs（代码查证决策树访谈与受控领域建模）

> **人工显式触发与默认只读护栏**：
> 1. 本 Skill 为 **`user-invoked`**，仅在用户明确点名调用或明确要求开展深度决策追问/领域建模访谈时激活，**严禁**在常规编码、排障或被动概括现有文档时由模型隐式自动触发。
> 2. 本 Skill **默认运行于严格只读访谈模式**（零文件新建、零文件修改）。仅当用户**明确授权目标文档与更新范围**后，才写入领域词典；创建或更新 ADR 必须通过三重门槛并获得**独立于词典的单独授权**。

融合查证式设计决策树访谈与领域通用语言（Ubiquitous Language）建模：先查清代码与文档事实，再沿着依赖树逐层压测尚未解决的业务与架构选择，消除一切未言明的假设。

---

## 1. 核心职责边界

- **适用场景**：在动手写规格或写代码前压测模糊方案、消歧易混业务术语、排查口述需求与存量代码之间的隐性冲突、或在用户授权下为存量/新项目沉淀领域词典与高价值 ADR。
- **不适用场景**：仅阅读或总结已有 `GLOSSARY.md` / `CONTEXT.md`（直接读文件即可）、方向完全空白尚未做初步方案构想（可先用探索比选工作流）、或已完成全部决策只需综合成文（应交由 PRD/规格成文流程）。
- **单包自包含运行**：本包已完整内聚决策树访谈与领域文档规范，**不依赖**任何外部技能或子代理工具即可独立完成全部工作。

---

## 2. 按需渐进加载导航

- **执行代码/文档先行查证、组织设计决策树与前沿（Frontier）提问、构造边界场景及输出共识账本时**：读取 [grilling-decision-tree.md](references/grilling-decision-tree.md)。
- **需要核对既有 `GLOSSARY.md` / `CONTEXT.md` 术语冲突、准备经授权更新领域词典或评估是否满足 ADR 三重门槛时**：读取 [domain-glossary-and-adr.md](references/domain-glossary-and-adr.md)。
- **需核查上游版本基线、许可证与本仓融合改动说明时**：读取 [upstream-attribution.md](references/upstream-attribution.md)。

---

## 3. 标准四步执行流程

### Step 1 · 先行查证现状，严格分开事实与选择

1. 在提出任何问题前，先自行检索目标项目的架构说明、领域词典与映射（`GLOSSARY-MAP.md`、`CONTEXT-MAP.md`、`GLOSSARY.md`、`CONTEXT.md` 或自定义路径）、既有 ADR、相关业务源码与测试用例。
2. **代码、测试或既有文档能查清的事实，绝不反问用户**。
3. 全程将信息严格标定为四类：
   - **`[已查事实]`**（必附文件/模块/测试出处）；
   - **`[用户决定]`**（用户明确拍板的选择）；
   - **`[作者建议]`**（附理由与反例的推荐项，未经确认不算定案）；
   - **`[未核实假设]`**（工作区不可访问或缺少证据的前提，诚实标明所缺材料）。
4. 若用户口述假设与代码/测试事实冲突，或所用词汇与既有词典定义冲突，**第一时间摆出证据指出差异**，请用户裁决以哪一方为准。

### Step 2 · 按设计决策树前沿（Frontier）苏格拉底式追问

遵循 [grilling-decision-tree.md](references/grilling-decision-tree.md) 推进：

1. **只问当前前沿（Frontier）**：将待决问题组织为“父决定 → 依赖它的子决定”；**父决定未落定前，严禁提前追问或假定后续子分支的答案**。
2. **默认一次一问，正交问题可编号同轮**：默认聚焦当前影响最大的 **1 个**问题；若有 2–3 个互不依赖的同层前沿问题，可按 `❓ Q1`、`❓ Q2` 编号同轮提出以便按号作答。
3. **每问必给建议、理由与具体边界反例**：
   - 使用具体业务边界场景（中间态、并发/时序交叉、角色重叠、逆向回退）压测术语和规则；
   - 在 `➡️ 建议答案` 行给出明确推荐、理由及反方向在边界下的破绽，并保持措辞方向清晰无“是/否”歧义。
4. **重算前沿与诚实对待跳过项**：每轮回答后动态重算后续分支；若用户跳过某问或暂无法拍板，**必须记为 `未决`**（连同依赖它的子分支挂起），**严禁**将跳过解释为默认同意建议。
5. **共识确认收尾**：当前沿清空或用户要求结束时，汇总 **已查事实、已决事项、已排除路径、未决事项及候选文档变更**，请用户核对确认达成共识；确认前绝不擅自进入代码实施。

### Step 3 · 受控同步纯业务领域词典（仅获明确授权后）

遵循 [domain-glossary-and-adr.md](references/domain-glossary-and-adr.md) 执行：

1. **尊重既有布局，零强制迁移**：优先沿用项目既有指引及 `GLOSSARY-MAP.md` / `CONTEXT-MAP.md` / `GLOSSARY.md` / `CONTEXT.md` 或自定义路径；**严禁**强制重命名旧文件、迁移目录或创建无关空目录。多上下文归属不明、已有定义冲突或首次新建文件前，先展示差异预览并获确认。
2. **严守纯领域语义红线**：词典只记录本限界上下文特有的业务术语、1–2 句本质定义（“它是什么”）、加粗关联术语、`_Avoid_` 禁用同义词与语义边界；**严禁混入 HTTP 接口、数据库表结构、源码文件路径、类名函数名、代码片段或通用编程概念**。

### Step 4 · 严守 ADR 三重准入门槛与历史保留（需独立授权）

1. **三重门槛缺一不可**：仅当某项决策**同时满足**以下三点时，才可向用户提议创建 ADR（缺任一条件必须跳过，必要时说明哪项未达标）：
   - **反转成本高（Hard to reverse）**；
   - **缺少上下文会令人意外（Surprising without context）**；
   - **存在真实备选与取舍（Result of a real trade-off）**。
2. **独立授权与历史保护**：ADR 必须获得独立于词典的明确写入授权；沿用项目既有 ADR 目录、模板与最大递增编号；若新决策替代旧决策，**必须完整保留既有历史 ADR** 并在新 ADR 中交叉引用，严禁删除任何旧 ADR。

---

## 版权、许可与来源说明

本 Skill 改编并融合自 Matt Pocock 的开源项目 `mattpocock/skills`（固定基线 commit `6634aff3416b6cd9cc6ac825ab68349096ff35eb` 中的 `grill-with-docs`、`grill-me`、`grilling`、`domain-modeling`、`GLOSSARY-FORMAT.md`、`ADR-FORMAT.md`，并参考命名演进提交 `d80fa0f4ebe0c5714af0adf8670336065233ecc6`），遵循 MIT 许可证分发：`Copyright (c) 2026 Matt Pocock`。完整许可证原文见 [LICENSE](LICENSE)，固定提交溯源与本仓工程化改动说明见 [references/upstream-attribution.md](references/upstream-attribution.md)。
