# Data Model: Feature 010

## 1. `SkillKind`
- 枚举：`SKILL_KINDS = ["guidance", "audit", "scaffold", "automation"] as const`
- 存储位置：`SKILL.md` Frontmatter `metadata.kind`（缺省兼容按 `"guidance"` 展示）。

## 2. `InstallActionStatus`
- `"linked" | "would-link" | "already-linked" | "conflict" | "aborted"`

## 3. `CrossTargetIssue`
- `kind`: `"duplicate-copy" | "shape-mismatch" | "shadowed-by-higher-precedence"`
- Antigravity 遮蔽判定条件（仅 `scope === "global"`）：
  - 同一 `name` 同时存在于 `antigravity`（`~/.gemini/config/skills/<name>`）与 `agents`（`~/.agents/skills/<name>`）；
  - 比较两者真实路径（软链取 `resolvedTarget`，物理目录取 `normalizeRealPath(entryPath)`）；
  - 当真实路径不同（非同源桥接软链）且两者均有效存在时，报告 `shadowed-by-higher-precedence`。

## 4. `DoctorReport`
- 新增 `hasIssues: boolean` = `summary.staleManaged > 0 || summary.brokenExternal > 0 || crossTargetIssues.length > 0`。
