# Data Model: Feature `017-frontend-init-monorepo-ai`

## `WorkspacePlan`（`plan.mjs` 返回新增字段）
- `enabled`: `boolean`
- `workspaceRoot`: `string | null`
- `rootPackageManager`: `string | null`
- `usedPorts`: `number[]`
- `allocatedPort`: `number | null`

## `EnhanceModule`（`enhance.mjs --modules=...`）
- 允许枚举：`"core" | "agents" | "ci" | "hooks" | "env"`
- 默认值：`["core"]`
- 返回新增字段：`modules: string[]`
