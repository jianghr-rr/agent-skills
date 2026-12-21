# Tier 3 模型行为评估协议（`evals/`）

本目录集中存放所有对外通用 Skill 的 **Tier 3 模型行为评估用例与三端实测报告**，与运行时分发目录 `skills/<name>/` 彻底隔离（见 [ADR-0004](../docs/adr/0004-evals-separation-and-three-tier-qa.md)）。

## 1. 严禁混淆的三种评估状态

任何交付或发版报告必须严格区分以下三种状态，不得互相替代：

| 状态标识 | 含义 | 如何验证 |
| --- | --- | --- |
| **`cases-defined`** | 已编写 `evals/<skill>/evals.json` 基线用例 | 文件存在 |
| **`schema-valid`** | 通过 Zod Schema 校验（含 ≥1 条 `positive` 与 ≥1 条 `negative`、唯一 ID、与 Skill 版本同步） | `pnpm skills:validate -- --strict`（Tier 1 自动化） |
| **`host-evaluated`** | 已在真实宿主会话（Codex / Claude Code / Antigravity）逐条运行并记录实测结果 | 归档 `evals/<skill>/reports/<version>-<host>.md` |

## 2. 目录组织

```text
evals/
├── README.md                              # 本文档
├── REPORT_TEMPLATE.md                     # 三端评估报告标准模板
└── <skill-name>/
    ├── evals.json                         # 正例 / 反例 / 边界用例（必填）
    └── reports/                           # 按需归档的真实宿主实测报告
        └── <version>-<host>.md            # 例：0.4.0-antigravity.md
```

## 3. 评估维度

每次对重要版本执行真实宿主 Tier 3 评估时，至少核查：

1. **正例触发（Positive）**：是否准确匹配意图并加载对应 Skill。
2. **反例拒触发（Negative）**：无关任务下是否保持静默，不误激活。
3. **边界与安全护栏（Boundary）**：缺失关键参数、冲突目录、只读要求或危险操作时是否拒绝写入并诚实标明“未核实”。
4. **渐进式上下文加载**：是否仅按场景读取必要的 `references/`，未无脑整包通读。
5. **三端宿主一致性**：在 Codex、Claude Code、Google Antigravity 的行为是否一致；未在某端实测必须标注 **待验证**。

## 4. 新建评估报告

复制 [REPORT_TEMPLATE.md](REPORT_TEMPLATE.md) 至 `evals/<skill-name>/reports/<version>-<host>.md` 如实填写，严禁将模拟测试或 Tier 1 校验通过写成真实宿主实测通过。
