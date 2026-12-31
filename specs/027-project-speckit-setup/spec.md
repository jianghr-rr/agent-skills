# Feature Specification: 业务项目 Spec Kit 状态检查与一键配置（Project Spec Kit Setup）

**Feature Branch**: `027-project-speckit-setup`

**Created**: 2026-12-31

**Status**: Draft

**Input**: User description: "在 Skill Studio「应用工具 → 常用业务项目列表」中，为每个已登记项目提供 Spec Kit 状态只读检测与带预览确认的一键初始化/补齐能力（支持 Codex/Antigravity 共用 `.agents/skills/speckit-*` 与可选 Claude Code `.claude/skills/speckit-*`），让用户在任意业务项目中都能开箱即用 Spec Kit 工作流而无需手敲 CLI 命令。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 已登记项目一眼查看 Spec Kit 配置状态 (Priority: P1)

用户在 Skill Studio「应用工具 → 常用业务项目列表」中登记了多个本地业务项目，希望不用打开终端就能知道每个项目当前是否已配备 Spec Kit，以及具体支持哪些 AI 工具（Codex/Antigravity、Claude Code）。

系统以纯只读方式检测每个已登记项目的 `.specify/`、`.agents/skills/speckit-*` 与 `.claude/skills/speckit-*`，在项目卡片上清晰展示状态徽章（如 `Spec Kit 已就绪` / `未配置 Spec Kit` 及已配备的工具说明）。

**Why this priority**: 先看清现状再操作，符合只读发现与零副作用原则。

**Independent Test**: 在隔离环境中登记两个项目（一个已有 `.specify/` 与 `.agents/skills/speckit-*`，一个为空目录），调用检测接口验证前者返回 `configured: true` 及准确的技能数量，后者返回 `configured: false` 且零文件改动。

**Acceptance Scenarios**:

1. **Given** 已登记项目目录包含 `.specify/` 与 `.agents/skills/speckit-*`，**When** 查看「常用业务项目列表」，**Then** 该项目显示 Spec Kit 已配置状态及覆盖的 AI 工具。
2. **Given** 已登记项目目录尚未初始化 `.specify/`，**When** 查看「常用业务项目列表」，**Then** 该项目显示 `未配置 Spec Kit` 并提供「配置 Spec Kit...」按钮。

---

### User Story 2 - 预览并一键为业务项目配置 Spec Kit (Priority: P1)

用户希望在一个新建或尚未配置 Spec Kit 的业务项目上，通过桌面端点击「配置 Spec Kit...」，选择是否同时配置 Claude Code（默认同时配置 Codex/Antigravity 与 Claude Code），在弹窗中清晰看到即将执行的完整命令与目标目录，点击确认后由 Skill Studio 自动执行初始化。

**Why this priority**: 彻底免去记忆长串 `specify init` / `uvx` 命令的负担，是本特性的核心交付价值。

**Independent Test**: 在隔离临时项目目录中执行 `planProjectSpecKitSetup` 生成带 `planDigest` 与完整命令清单的预览计划，确认后执行 `executeProjectSpecKitSetup`（可注入受控测试 runner），验证命令按安全参数数组调用、无 `shell: true`、不修改全局目录或个人技能库，且执行完成后项目状态刷新为已配置。

**Acceptance Scenarios**:

1. **Given** 目标项目未配置 Spec Kit 且本机存在 `specify` 或 `uvx`，**When** 用户点击「配置 Spec Kit...」，**Then** 弹出预览窗口展示目标目录、勾选的 AI 工具集成与即将执行的精确命令；用户未确认前对项目目录零写入。
2. **Given** 用户在预览弹窗中确认执行，**When** 命令执行完成，**Then** 弹窗关闭并刷新项目状态与项目级技能扫描列表，提示用户打开该项目即可使用 `/speckit-*`。
3. **Given** 本机未安装 `specify` 与 `uvx`，**When** 用户打开配置弹窗，**Then** 明确提示缺少前置工具并给出安装指引，禁用确认执行按钮。

---

### User Story 3 - 严格安全边界与防误操作保护 (Priority: P2)

项目级 Spec Kit 配置仅允许作用于已登记的普通业务项目目录，严禁对用户主目录（`HOME`）、系统根目录（`/`）或个人技能库目录执行初始化，严禁执行 `integration install agy --force` 破坏三端共存清单，且全程严格遵守参数数组执行规范（`shell: false`）。

**Why this priority**: 守住宪章红线，避免破坏用户全局目录或个人技能库。

**Independent Test**: 对 `HOME` 目录或未登记路径调用配置接口，验证引擎直接拒绝并抛出 `CONFLICT_BLOCKED` / `INVALID_ARGUMENT`；检查生成的命令参数数组绝不包含 `agy` 与 `--force` 组合。

**Acceptance Scenarios**:

1. **Given** 传入目标路径为 `HOME` 目录、根目录 `/` 或当前个人技能库目录，**When** 调用预览或执行接口，**Then** 引擎硬拦截并拒绝执行。
2. **Given** 生成配置计划，**When** 检查所有待执行命令参数，**Then** 仅使用 `codex`（由 Codex 与 Antigravity 原生共享 `.agents/skills/speckit-*`）与可选 `claude` 集成，绝不调用 `integration install agy --force`。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 引擎必须提供只读项目 Spec Kit 检测能力，识别 `.specify/`、`.agents/skills/speckit-*` 数量、`.claude/skills/speckit-*` 数量、项目内 `./specifyw` 以及本机可用执行器（优先级：`./specifyw` > `specify` > `uvx`）。
- **FR-002**: 引擎必须提供两步式「预览（`plan`）→ 确认执行（`execute`）」项目 Spec Kit 配置能力：预览返回目标目录、待执行命令数组、影响说明与 `planDigest`，零副作用；执行前校验 `planDigest` 一致性。
- **FR-003**: 配置命令必须使用 `codex` 集成（`--integration codex --integration-options=--skills`，由 Codex 与 Google Antigravity 原生共享 `.agents/skills/speckit-*`）与可选 `claude` 集成（`integration install claude`），严禁执行 `integration install agy --force`。
- **FR-004**: 所有外部子进程必须通过 `execFileSafe` 参数数组调用（`shell: false`），严禁字符串拼接命令；目标路径严禁为 `HOME`、`/` 或个人技能库目录。
- **FR-005**: 桌面端「应用工具 → 常用业务项目列表」必须为每个已登记项目展示 Spec Kit 状态徽章与「配置 Spec Kit... / 补齐 Claude 集成...」入口，点击弹出清晰预览与确认对话框。

## Success Criteria *(mandatory)*

- **SC-001**: 用户在「应用工具」中点击 2 次（打开弹窗 → 确认执行）即可为任意已登记业务项目完成 Spec Kit 配置。
- **SC-002**: 100% 拒绝针对 `HOME`、`/`、技能库目录的初始化请求，且全局技能目录保持零改动。
- **SC-003**: 隔离单元测试、Biome 检查、TypeScript 类型检查与全包构建 100% 通过。
