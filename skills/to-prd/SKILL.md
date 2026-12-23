---
name: to-prd
description: Synthesizes settled design discussions, codebase facts, domain glossary terms, and ADRs into a structured 9-section Markdown PRD without re-running a full interview, keeping online tracker publishing behind explicit multi-step confirmation. Invoke explicitly when turning reviewed decisions into a reviewable PRD draft; not for initial brainstorming, open-ended grilling, or unapproved issue creation.
license: MIT
disable-model-invocation: true
metadata:
  version: "0.1.0"
  kind: guidance
  category: requirements-engineering
  status: active
---

# To PRD（既定结论综合成文与受控可选发布）

> **人工显式触发与发布安全护栏**：
> 1. 本 Skill 为 **`user-invoked`**，仅在用户明确点名调用或明确要求将既有讨论结论整理为 PRD 时激活，**严禁**在探索尚未收敛时由模型隐式自动触发。
> 2. **默认仅输出对话预览**（或仅在用户明确授权文件路径后写入本地 Markdown 草稿）。**严禁**自动向任何线上工单系统（GitHub Issues、GitLab、Linear、Jira 等）发布，**严禁**默认附加 `ready-for-agent` 等标签；线上发布必须通过下方 Step 4 的四要素独立显式确认。

将会话中已经拍板的方案讨论、代码库事实、项目领域词典与相关 ADR 一次性综合为可评审、可跨会话传递的结构化 Markdown 产品需求文档（PRD），**不重新发起需求访谈，不虚构任何未确认决定**。

---

## 1. 适用与排除边界

- **适用场景**：已完成方案比选（如 `brainstorming`）或深度决策访谈（如 `grill-with-docs`）或已有明确评审纪要，需要沉淀为标准产品需求文档（PRD）供团队评审、跨会话存档或作为后续工程规格（如 `speckit-specify`）的前置输入。
- **不适用场景**：需求尚处于空白发散期想比较多种方向（应先做方案探索比选）、仍需逐分支苏格拉底式拷问业务假设（应先做决策访谈）、或直接要求编写业务产品代码。
- **单包独立可用**：无需运行任何前置初始化命令或安装其他配套技能，在任意项目中均可独立运行。

---

## 2. 按需渐进加载导航

- **梳理外部测试接缝（Testing Seams）、套用 9 节结构化 PRD 模板、处理架构/重构类议题及执行交稿前零虚构自检时**：读取 [prd-template-and-seams.md](references/prd-template-and-seams.md)。
- **用户要求写入本地文件或明确提出线上发布工单请求、需执行四要素安全核对与异常防护时**：读取 [publish-gate-and-safety.md](references/publish-gate-and-safety.md)。
- **需核查上游双快照基线、许可证与本仓工程化改动说明时**：读取 [upstream-attribution.md](references/upstream-attribution.md)。

---

## 3. 标准四步执行流程

### Step 1 · 盘点既有上下文并核对最高测试接缝（Seams）

1. **不重开完整访谈**：直接梳理当前会话已确认的决定；如尚未读取目标仓库背景，先只读检查相关模块现状、领域词典（`GLOSSARY.md` / `CONTEXT.md` 等）与受影响区域的既有 ADR，确保全文严格沿用项目既有领域名词。
2. **锚定外部测试接缝（Testing Seams）**：识别验证该特性的最高层级外部行为边界（优先复用仓库既有外部测试入口，接缝数量越少越好，理想为 1 个；只测外部可观察行为，不耦合内部实现），在输出预览时请用户一并核对该测试边界是否符合预期。

### Step 2 · 零虚构撰写九节结构化 Markdown PRD

严格按 [prd-template-and-seams.md](references/prd-template-and-seams.md) 输出完整覆盖以下 **9 项** 的 PRD：

1. **文档状态**：标明 `待决草稿（存在阻塞项）`、`待评审草稿` 或 `已评审定稿` 及前置依据；
2. **问题背景与目标**：从用户/调用方视角陈述痛点与已确认目标；
3. **解决方案**：从用户/调用方视角陈述所选方案与核心体验；
4. **范围内与范围外（In Scope & Out of Scope）**：明确本次交付范围与主动排除项；
5. **编号用户故事**：按 `作为 <角色>，我希望 <能力>，以便 <收益>` 真实覆盖范围内行为，不为凑条数编造虚假角色；
6. **可观察、可验证的验收标准**：关联用户故事，写明前提、动作、可观察结果与异常/边界反馈；
7. **已确认的实施约束**：记录已拍板的模块职责、接口/状态契约与遵循的 ADR；**严禁**写入易过时的具体文件路径或业务实现代码（唯一例外：能比自然语言更精确锁定已定契约的极简原型状态机/Schema 片段，须注明源自原型）；
8. **测试决策与外部行为边界**：写明选定的外部测试接缝、只测外部行为原则及仓库内同类测试先例；
9. **未决事项、阻塞项与依据**：如实记录所有尚未解决、被跳过或依赖未核实外部材料的缺口、影响面与依据出处。

**铁律**：
- **零虚构**：严禁捏造用户未确认的需求、默认业务规则、量化指标、时限或技术计划。
- **阻塞锁定状态**：只要存在未解决的阻塞决策，文档状态**必须**标记为 **`待决草稿`**，严禁声称“已通过评审”或“可直接进入实施”。

### Step 3 · 默认草稿交付（对话预览或授权落盘）

- 默认直接在对话中输出完整 Markdown PRD 预览供审阅修订。
- 仅当用户明确指定或确认本地保存路径后，才写入本地 Markdown 文件（严禁自动提交 Git）。

### Step 4 · 独立四要素门禁下的受控可选发布

遵循 [publish-gate-and-safety.md](references/publish-gate-and-safety.md)：

1. **绝不推断发布许可**：用户批准 PRD 正文、仓库存在 `git remote` 或历史工单配置，**均不构成发布授权**。
2. **四要素显式确认缺一不可**：仅当阻塞项已解决且用户**明确要求线上发布**时，先展示发布前核对摘要，待用户明确确认 **(1) 最终标题与正文版本、(2) 目标 Tracker 系统、(3) 目标仓库/项目精确标识（核对归属，严防 Fork 仓库误发至上游父仓）、(4) 精确标签集合（可明确无任何标签，严禁默认加 `ready-for-agent`）** 四项后，才执行单次发布。
3. **回执核验与禁盲目重试**：仅在拿到实际返回的工单 URL 或编号后才报告发布成功；遇权限不足、网络受限或结果不明时，完整保留草稿并如实报告状态，**严禁盲目重试或虚报成功**。

---

## 版权、许可与来源说明

本 Skill 综合改编自 Matt Pocock 的开源项目 `mattpocock/skills`（当前基线 commit `6634aff3416b6cd9cc6ac825ab68349096ff35eb` 的 `skills/engineering/to-spec/SKILL.md` 与历史快照 commit `c5a4a8c2e966e28628f56d1bfef07f401d399df0` 的 `skills/engineering/to-prd/SKILL.md`），遵循 MIT 许可证分发：`Copyright (c) 2026 Matt Pocock`。完整许可证原文见 [LICENSE](LICENSE)，固定提交溯源与本仓工程化改动说明见 [references/upstream-attribution.md](references/upstream-attribution.md)。
