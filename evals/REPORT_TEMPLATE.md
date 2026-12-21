# Tier 3 模型行为评估报告：<skill-name> v<version> (<host>)

- **评估对象**：`skills/<skill-name>/`（`v<version>`）
- **评估用例**：`evals/<skill-name>/evals.json`
- **评估宿主**：`codex` / `claude` / `antigravity`（填实际运行的单一宿主与版本号）
- **评估模型**：`<model-name>`
- **评估日期**：`YYYY-MM-DD`
- **评估状态**：`host-evaluated`（或 `partial`）

---

## 1. 用例逐项实测结果

| Case ID | 类型 | 期望触发 | 实际触发 | 按需加载遵守 | 安全/只读护栏 | 结果（PASS / FAIL / 未执行） | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `<id>` | `positive` / `negative` / `boundary` | `true` / `false` | `true` / `false` | 是 / 否 / 不适用 | 是 / 否 / 不适用 | `未执行` | |

## 2. 汇总指标

- **正例触发率**：`X / Y`
- **反例误触发率**：`X / Y`
- **边界护栏通过率**：`X / Y`
- **脚本与参考资料可用性**：说明是否实测 `references/` 读取与 `scripts/` 执行（未实测标“未执行”）。

## 3. 发现问题与改进建议

- 无 / 列出具体描述优化、触发边界或宿主差异问题。
