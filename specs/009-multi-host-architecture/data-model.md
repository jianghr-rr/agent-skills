# Data Model: Feature 009（多宿主基础架构）

## 1. `HostId` / `InstallTarget`

- 枚举值：`"codex" | "claude" | "antigravity" | "agents"`
- 分组常量：
  - `DEFAULT_INSTALL_TARGETS = ["codex", "claude"] as const`（保持向后兼容）
  - `PRIMARY_HOST_TARGETS = ["codex", "claude", "antigravity"] as const`（`--all-targets` 展开目标）
  - `OPTIONAL_INSTALL_TARGETS = ["antigravity", "agents"] as const`
  - `ALL_INSTALL_TARGETS = ["codex", "claude", "antigravity", "agents"] as const`

## 2. `InstallScope`

- 枚举值：`"global" | "project"`（默认 `"global"`）

## 3. `HostCapabilities`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `openSpec` | `true` | 遵循 `agentskills.io` 开放规范 |
| `supportsSymlink` | `boolean \| "unverified"` | 目录软链接支持状态（三端均已验证为 `true`） |
| `supportsProjectScope` | `boolean` | 是否支持项目级安装目录 |
| `supportsDisableModelInvocation` | `boolean \| "unverified"` | `disable-model-invocation` 强制语义（Antigravity 为 `"unverified"`） |
| `supportsOpenAiYaml` | `boolean` | 是否识别 `agents/openai.yaml` |
| `supportsSkillsJsonManifest` | `boolean` | 是否支持 `skills.json` 声明式清单 |
| `invocationPrefix` | `"$" \| "/" \| "neutral"` | 宿主默认显式调用前缀 |

## 4. `HostAdapter`

| 字段 / 方法 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `HostId` | 宿主唯一标识 |
| `displayName` | `string` | 人类可读名称 |
| `isPrimaryHost` | `boolean` | 是否属于一等宿主（`codex` / `claude` / `antigravity` 为 `true`，`agents` 为 `false`） |
| `isDefaultTarget` | `boolean` | 是否为未指定 `--target` 时的默认目标（`codex` / `claude` 为 `true`） |
| `capabilities` | `HostCapabilities` | 宿主能力声明 |
| `resolveSkillsDir(ctx)` | `(ctx: TargetResolutionContext) => string` | 解析对应作用域下的 Skills 绝对路径 |

## 5. `ResolvedTargetDirectory`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `target` | `HostId` | 主目标标识（请求顺序中首个映射到该目录的宿主） |
| `sharedTargets` | `HostId[]` | 所有映射到同一规范化物理目录的请求宿主列表 |
| `dir` | `string` | 目标 Skills 目录路径 |
| `normalizedDir` | `string` | 经 `normalizeRealPath` 归一化后的物理目录路径（去重键） |
