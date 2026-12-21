---
name: valid-skill
description: Demonstrates a compliant agent skill layout with self-contained script execution and progressive disclosure. Use when verifying repository validation rules.
license: MIT
metadata:
  version: "1.0.0"
  category: example
  status: stable
---

# valid-skill

## 工作流

1. 需要详细说明时按需阅读 [参考文档](references/guide.md)。
2. 确定性处理通过 `scripts/echo-path.mjs` 完成。

说明：反引号里的正则示例 `^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$` 不应被误判为损坏链接。

```markdown
[示例链接](references/not-checked-inside-code-fence.md)
```
