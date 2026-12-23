# 上游来源与本仓工程化适配说明（Upstream Attribution）

## 1. 上游版权与固定基线

- **上游仓库**：[mattpocock/skills](https://github.com/mattpocock/skills)
- **原作者与版权声明**：`Copyright (c) 2026 Matt Pocock`
- **开源许可证**：MIT License（完整原文见本包根目录 [LICENSE](../LICENSE)）
- **固定基线 Commit SHA**：
  - 主基线：`6634aff3416b6cd9cc6ac825ab68349096ff35eb`
  - 领域文档命名演进核查：`d80fa0f4ebe0c5714af0adf8670336065233ecc6`（上游将 `CONTEXT.md` / `CONTEXT-MAP.md` 约定重命名为 `GLOSSARY.md` / `GLOSSARY-MAP.md`）
- **参考与吸收的上游原始路径**：
  - `skills/engineering/grill-with-docs/SKILL.md`
  - `skills/productivity/grill-me/SKILL.md`
  - `skills/productivity/grilling/SKILL.md`
  - `skills/engineering/domain-modeling/SKILL.md`
  - `skills/engineering/domain-modeling/GLOSSARY-FORMAT.md`
  - `skills/engineering/domain-modeling/ADR-FORMAT.md`
  - `LICENSE`

---

## 2. 本仓保留与融合的核心方法论

1. **单包完整内聚（消除薄封装失灵风险）**：上游 `grill-with-docs` 与 `grill-me` 自身仅有一行委托调用（分别指向 `grilling` 与 `domain-modeling`），单独安装或跨宿主执行时常因子技能未加载而退化。本包将 `grilling` 的设计决策树机制与 `domain-modeling` 的通用语言/ADR 建模准则完整融合为自包含包，零外部技能依赖。
2. **代码事实先行查证与矛盾举证**：保留“查清环境事实是助手的责任、拍板业务选择是用户的权利”核心分工，在提问前先查代码、测试、词典与 ADR，主动揭露口述假设与代码实现的偏差。
3. **设计决策树与前沿（Frontier）追问**：保留按前置依赖推进的前沿计算、带编号与 `➡️` 推荐答案的结构化提问、用具体业务边界场景压测概念边界，以及前沿清空后必须经用户确认达成共识才收尾的门禁。
4. **纯领域词典与 ADR 三重准入门槛**：完整保留词典“只定义概念本质与 `_Avoid_` 同义词、零实现细节污染”的严苛纪律，以及 ADR 必须同时满足“反转成本高、缺少背景令人意外、来自真实备选取舍”三项条件的准入标尺。

---

## 3. 为满足跨宿主兼容、安全与无损资产保护所做的改造

| 上游原始行为 | 本仓工程化改造 | 改造原因 |
| --- | --- | --- |
| 同时存在 `grill-me`（纯访谈）与 `grill-with-docs`（默认边聊边直接改写仓库词典和 ADR） | 只分发 `grill-with-docs` 单一入口，设为 `user-invoked`（双端禁用隐式触发 + 正文首段人工护栏），并将**默认模式改为严格只读访谈、按显式授权同步文档** | 避免与 Google Antigravity 内置 `/grill-me` 同名冲突，同时防止未经允许自动改动用户工作区文档 |
| `grilling` 要求每遇环境事实即派发独立子代理查询 | 改为直接自行读取目标项目代码、测试与文档（不强制依赖特定宿主子代理工具），并对不可见材料诚实标 `未核实` | 兼容无子代理或受限沙箱环境，确保单包跨三端一致运行 |
| `grilling` 默认每轮一次性抛出当前整个前沿；未显式界定跳过某题的状态 | 默认一次一问，互不依赖的平行前沿问题支持编号同轮提出；明确规定**用户跳过问题记为未决而非默认同意**，并优化推荐措辞防止“是/否”歧义 | 兼顾深度聚焦与多分支效率，杜绝跳过项被模型擅自当成已批准进入下游 |
| 上游改名后统一寻找/创建 `GLOSSARY.md` 与 `GLOSSARY-MAP.md` | 同时兼容项目既有 `CONTEXT.md`、`CONTEXT-MAP.md`、`GLOSSARY.md`、`GLOSSARY-MAP.md` 与自定义路径，**严禁强制迁移、重命名或预建无关目录** | 尊重存量项目历史资产，零破坏接入各种既有工程布局 |
| `ADR-FORMAT.md` 指示在决策变更时删除被替代的旧 ADR 及未达标旧 ADR | **严禁删除任何既有历史 ADR**；词典授权与 ADR 授权独立，新 ADR 沿用既有目录与递增编号并交叉引用被替代记录 | 遵守无损生命周期与架构审计可追溯底线，防止误删用户历史文档 |
