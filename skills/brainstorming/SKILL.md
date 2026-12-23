---
name: brainstorming
description: Explores user intent, clarifies goals and constraints, compares 2-3 distinct approaches with trade-offs and a clear recommendation, and reviews designs section-by-section before implementation. Use when requirements are open-ended, ambiguous, or have multiple viable approaches for a new feature or architectural change; not for clear small tweaks, executing an already-approved plan, or simple code explanations.
license: MIT
metadata:
  version: "0.1.0"
  kind: guidance
  category: requirements-engineering
  status: active
---

# Brainstorming（需求探索、方案比选与设计自检）

在动手构建任何不trivial的功能或架构变更前，先厘清用户**真正想要解决什么问题以及为什么**，比较实质不同的可行方案，并在整份设计获批前守住“零提前实施”边界。

---

## 1. 触发与豁免边界（何时进入 / 何时不进入）

回复前先判断当前请求属于哪一类：

1. **意图与做法完全明确的单点微调**（如“把按钮文案改成收藏”“修掉某处拼写”“按已批准的计划执行具体步骤”或“解释某段代码现有逻辑”）：**不进入本工作流**，直接按常规流程完成并说明结果。
2. **整项改动可在单条回复中完整展示的微改**（实际要改的几行内容一眼可见）：直接展示具体改动与理由并请用户确认，无需额外撰写设计文档。
3. **需求存在模糊地带、目标/边界未定或有多种实现路径需权衡**：**正式进入本技能探索流程**，严格按下方顺序推进。

---

## 2. 不可逾越的双重硬门禁（Hard Gates）

1. **方案比选门禁（Gate 1）**：理解需求动机后、撰写设计文档前，**必须在独立一轮回复中展示 2–3 个有实质差异的可行方案**（含收益、代价、约束、风险、可逆性与明确推荐）。若硬约束客观锁死仅剩唯一路径，必须列出被排除的真实方向与证据并停下请用户确认约束，**严禁**编造伪选项凑数，**严禁**静默跳过比选。
2. **批准前禁实施门禁（Gate 2）**：在用户**明确批准最终设计稿**之前，**严禁**编写产品代码、搭建脚手架、安装依赖、创建工程或调用实施类技能（阅读代码与查证上下文不受限）。注意：**用户赞同某个方案方向 ≠ 批准尚未写出的完整设计稿**。
   - *仅有的两项例外*：(a) 隐式触发时用户明确声明“跳过提问直接做”（须一行交代关键技术前提后退出门禁）；(b) 用户明确同意构建仅用于探路的**抛弃式原型（Throwaway Spike）**——必须显式标记为 `抛弃式`，若后续想保留其代码，必须退回 Gate 1 与 Gate 2 重新审批。
3. **零擅自落盘与零自动提交**：未经用户授权文件路径前只输出对话预览；获授权写入本地 Markdown 后**严禁**自动执行 `git add` 或 `git commit`，亦严禁强塞硬编码专属目录。

---

## 3. 按需渐进加载导航

根据当前所处阶段按需读取对应细则，避免一次性通读全部参考文件：

- **处于上下文查证、动机提问、首轮校准、2–3 方案比选或 Spike 探路阶段**：读取 [exploration-and-approaches.md](references/exploration-and-approaches.md)。
- **用户已选定方案方向，进入体量定级、分节回述、撰写设计稿及执行四项自检 + Builder Check 阶段**：读取 [design-template-and-self-review.md](references/design-template-and-self-review.md)。
- **需核查上游版本基线、许可证与本仓适配差异时**：读取 [upstream-attribution.md](references/upstream-attribution.md)。

---

## 4. 标准六步执行编排

### Step 1 · 先查后问（Look Before You Ask）

- 先阅读目标项目相关代码、测试、既有文档与前序对话，搞清相关模块今天如何工作、改动会触及哪些边界。
- **绝不**向用户询问代码或既有材料已回答的事实，**绝不**无故重开已拍板的决定；工作区不可见的外部前提显式标为 **`未核实`**。

### Step 2 · 确认为什么与单问探索（Clarify the Why）

- 首条回复先用白话复述你理解的“面向谁、做什么、解决什么痛点”及关键现状发现，指出任何会导致原诉求无法成立的硬冲突。
- 在搞清核心动机、成功标准、约束与非目标（Non-Goals / Anti-Goals）之前，**使用无预设选项菜单的开放式提问**，每次只问 **1 个**足以改变构建结果的问题，并说明该回答会如何改变设计走向。
- 若本技能为隐式自动触发，可在首轮核心问题后附一段简短的“若由我直接设计”可采纳提案，尊重不愿长谈的用户；若用户点名要求头脑风暴/探讨方案，则停在问题处等待回答。详见 [exploration-and-approaches.md](references/exploration-and-approaches.md)。

### Step 3 · 独立呈现 2–3 方案比选（Compare 2–3 Approaches）

- 动机与核心约束清晰后，单独发一轮方案比选：聚焦 **2–3 个实质不同的可行路径**，逐项对比用户可见效果、存量契合度、收益、代价/风险与可逆性。
- 给出**唯一明确推荐**、推荐理由及“在何种条件下应换选另一方案”，等待用户选定方向（或按唯一可行路径协议列出被排除方向并请用户确认约束）。

### Step 4 · 工作定级与分节回述（Size & Sectional Playback）

- 按“单消息微改 / 小型简版设计 / 项目级完整设计”告知工作体量（中途范围膨胀时主动停下升级体量；若实为多个独立子项目则商定顺序逐个设计）。
- 按 **目标与非目标 → 核心交互/架构与关键场景 → 边界与失败处理 → 验收方式与实施自由度** 分节回述（需要直观展示界面或流转时附纯文本草图或对照表，不启动任何外部可视化服务器）。
- 严格区分 **`[用户决定]`**、**`[已查事实]`**、**`[作者建议]`**（附理由）与 **`[未核实]`**；每节邀请用户纠偏，前提变动时重开受影响分支。

### Step 5 · 四项规格自检与实施者视角复核（Self-Review & Builder Check）

- 生成完整设计预览或经授权落盘后，**必须重新通读具体版本全文**，依次执行 [design-template-and-self-review.md](references/design-template-and-self-review.md) 中的双层复核：
  1. **四项内联规格自检**：逐一排查 **Placeholder 与未定义引用**、**歧义表述**、**范围膨胀**、**内部矛盾**；
  2. **实施者视角检查（Builder Check）**：无需强制依赖子代理，站在“无法再追问作者的实施工程师”视角排查不得不猜且猜错会改变计划的盲点——已有材料能答的直接补齐，细枝末节拍板标为 `[作者建议]`，必须由用户取舍的阻塞项按重要性汇总在**单轮消息**中请用户裁决。
- 修订后附上本稿 `[作者建议]` 汇总清单，提交用户做整稿审批。

### Step 6 · 开放式下游衔接（Open Handoff）

- 获得用户对设计稿的明确批准后，不强制绑定任何特定下游插件或单一工具，按用户意愿与目标项目工作流衔接：
  - **停留在已批准设计稿**（对话定稿或经授权写入指定本地文档）；
  - **转交产品需求文档综合**（如用户显式调用 `to-prd` 整理成标准 PRD）；
  - **转交工程规格与任务流水线**（如目标项目使用 Spec Kit 时交给 `speckit-specify`）；
  - **进入目标项目常规实施计划**（明确传递已决内容、事实出处、范围边界、未决项与已批状态）。

---

## 版权、许可与来源说明

本 Skill 改编自 Jesse Vincent（obra）及贡献者的开源项目 `obra/superpowers`（固定基线 `v7.1.0`，commit `522986dabe61efd8bee711a6ffe30df679cf6195`，并融合 `v5.0.6` 内联规格自检方法），遵循 MIT 许可证分发：`Copyright (c) 2025 Jesse Vincent`。完整许可证原文见 [LICENSE](LICENSE)，固定提交溯源与本仓工程化改动说明见 [references/upstream-attribution.md](references/upstream-attribution.md)。
