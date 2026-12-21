# Feature Specification: 多宿主基础架构与 Google Antigravity 集成

**Feature Branch**: `feat/009-multi-host-architecture`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: User description: "M2（Feature 009）：基于已完成的 Antigravity 真实目录软链只读实证，建立轻量声明式宿主适配层 src/hosts/（codex / claude / antigravity / agents）与统一发现模块 src/core/discovery.ts；升级 CLI 支持 --target antigravity、--all-targets、--scope global|project、--project <dir> 及项目级同路径自动去重；严格保持默认安装目标 codex,claude 向后兼容，并在临时隔离目录全量测试覆盖。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 将通用 Skill 安全安装与管理到 Google Antigravity 全局目录 (Priority: P1)

开发者能够使用统一生命周期命令，将本仓库 `skills/` 下的通用 Skill 幂等、无损地软链接安装、列出、巡检与卸载到 Google Antigravity 官方全局目录（`~/.gemini/config/skills/`），同时继续保持原有默认目标（`codex,claude`）行为不变，且绝不触碰用户已有非受管资产。

**Why this priority**: 打通 OpenAI Codex、Anthropic Claude Code 与 Google Antigravity 三端全局分发是本次 v2 架构升级最核心的业务能力缺口。

**Independent Test**: 在临时隔离 `HOME` 环境中，针对 `antigravity` 目标完整执行 `install --dry-run`、`install`、重复 `install`（幂等）、`list`、`doctor`、`uninstall` 及冲突拒写测试，确认仅操作受管软链接且真实 `HOME` 零变动。

**Acceptance Scenarios**:

1. **Given** 一个隔离 `HOME` 与合法通用 Skill `alpha`，**When** 执行 `install alpha --target antigravity`，**Then** 在 `<HOME>/.gemini/config/skills/alpha` 创建指向本仓 `skills/alpha` 的软链接，重复执行返回 `already-linked`。
2. **Given** 未显式传 `--target` 或 `--all-targets`，**When** 执行 `install alpha`，**Then** 保持向后兼容，仅作用于默认目标 `codex` 与 `claude`，不静默写入 `antigravity`。
3. **Given** 执行 `install alpha --all-targets`，**When** 命令完成，**Then** 作用于全部三个一等宿主（`codex`、`claude`、`antigravity`），不在低优先级跨工具目录 `agents` 制造多余重复副本。
4. **Given** `<HOME>/.gemini/config/skills/alpha` 已存在真实目录、外部软链或外部失效软链，**When** 执行 `install` 或 `uninstall`，**Then** 拒绝覆盖或删除，保留用户原有资产并标示冲突/保护跳过。

---

### User Story 2 - 支持将通用 Skill 按项目级作用域安装并自动处理共享目录去重 (Priority: P1)

开发者能够在指定业务项目目录中，按宿主将通用 Skill 安装到项目级约定目录（Codex 与 Antigravity 均为 `<project>/.agents/skills/`，Claude Code 为 `<project>/.claude/skills/`），当同一命令同时选中的多个宿主映射到同一物理目录时自动去重，并阻止误将产品 Skill 安装到 `agent-skills` 管理仓库自身目录。

**Why this priority**: 除个人全局安装外，跨项目复用的通用 Skill 常需按项目级挂载以便团队或特定仓库使用，且 Codex 与 Antigravity 共享 `.agents/skills/` 必须正确去重。

**Independent Test**: 在临时隔离项目目录中分别以 `--scope project --project <tmpProject>` 执行单宿主、多宿主（`codex,antigravity`）及 `--all-targets` 的 `install`/`list`/`doctor`/`uninstall`，验证路径映射、去重行为及对管理仓自身的拦截。

**Acceptance Scenarios**:

1. **Given** 一个合法的外部项目目录 `<project>`，**When** 执行 `install alpha --scope project --project <project> --all-targets`，**Then** 在 `<project>/.agents/skills/alpha`（由 `codex` 与 `antigravity` 共享，只执行一次）和 `<project>/.claude/skills/alpha` 各创建一条受管软链接，无重复操作或假冲突。
2. **Given** 传入的 `--project` 指向本管理仓库根目录（或其子目录内的管理仓自身 `.agents/skills/` 位置），**When** 执行 `--scope project` 安装或卸载，**Then** 立即报错拒绝执行，防止产品 Skill 污染本仓开发专用 `.agents/skills/speckit-*` 目录。
3. **Given** 传入的 `--project` 不存在或不是目录，**When** 执行 `--scope project` 任意生命周期命令，**Then** 返回清晰错误并以非零退出码终止。

---

### User Story 3 - 统一的宿主能力注册表与单一 Skill 发现逻辑 (Priority: P2)

维护者通过集中、极简的声明式宿主适配注册表与唯一 Skill 发现入口扩展和维护多宿主逻辑，不再在多个文件重复实现目录扫描或硬编码路径映射。

**Why this priority**: 消除当前 `src/cli/commands.ts` 与 `src/validators/skill-validator.ts` 的重复发现代码，并为 M3（生命周期事务安全、遮蔽诊断）与 M4（跨宿主静态校验）提供稳定基座。

**Independent Test**: 运行专门的宿主注册表与发现模块单元测试，验证所有已注册宿主的路径解析、能力声明、去重逻辑与 CLI 校验器共享同一发现实现。

**Acceptance Scenarios**:

1. **Given** 宿主注册表包含 `codex`、`claude`、`antigravity`、`agents`，**When** 查询每个宿主的全局与项目目录及能力声明，**Then** 返回符合 [多宿主兼容性矩阵](../../docs/host-compatibility.md) 与 [ADR-0005](../../docs/adr/0005-multi-host-adapter-and-antigravity-support.md) 的确定结果。
2. **Given** 生命周期命令与静态校验器均需要列出 `skills/` 下的有效 Skill，**When** 两者调用统一发现模块，**Then** 行为完全一致且仓库内不存在第二份重复的 `listSkillDirNames` 实现。

---

### Edge Cases

- 同时传入 `--target <list>` 与 `--all-targets` 时如何处理？→ 视为参数冲突并立即报错，避免歧义。
- `--scope` 传入非法值（非 `global` / `project`）时如何处理？→ 立即抛出清晰参数校验错误。
- 在 `--scope global` 下传入 `--project <dir>` 时如何处理？→ 明确报错提示 `--project` 仅适用于 `--scope project`，防止用户误以为在操作项目目录却改了全局目录。
- `skills:doctor` 默认巡检哪些目标？→ 在 `global` 作用域默认巡检全部 4 个目标（`codex,claude,antigravity,agents`）；在 `project` 作用域默认巡检去重后的项目目标目录（`.agents/skills` 与 `.claude/skills`）。
- macOS 上 `/var` 与 `/private/var` 软链路径差异是否会导致项目级同路径去重误判或管理仓自检绕过？→ 必须通过 `normalizeRealPath` 归一化后再比较去重与边界判断。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 系统必须建立统一的 Skill 发现模块（单一实现），供 CLI 生命周期命令与静态校验器共同调用，彻底消除重复目录扫描逻辑。
- **FR-002**: 系统必须建立轻量声明式宿主适配层，支持 4 个目标标识：`codex`、`claude`、`antigravity`、`agents`，每个适配器声明唯一标识、展示名、是否默认目标、宿主能力集合及全局/项目级 Skill 目录解析方法。
- **FR-003**: `antigravity` 宿主必须解析全局目录为 `<HOME>/.gemini/config/skills`、项目级目录为 `<project>/.agents/skills`，并沿用与 `codex`/`claude` 一致的无状态 `lstat + readlink + realpath` 软链接归属判定（已由本机 Antigravity 运行时实证支持目录软链接）。
- **FR-004**: `codex`、`claude`、`agents` 既有全局目录路径（`~/.codex/skills`、`~/.claude/skills`、`~/.agents/skills`）及默认安装目标（`codex,claude`）必须 100% 向后兼容。
- **FR-005**: CLI（`list`、`install`、`uninstall`、`doctor`）必须新增支持 `--target antigravity`、`--all-targets`（展开为三个一等宿主 `codex,claude,antigravity`）、`--scope global|project`（默认 `global`）与 `--project <dir>`（`--scope project` 时默认当前工作目录）。
- **FR-006**: CLI 必须拦截互斥或危险参数组合：同时传 `--target` 与 `--all-targets` 报错；`--scope global` 同时传 `--project` 报错；`--scope` 非法值报错；`--project` 目录不存在或指向本管理仓库根目录时拒绝执行。
- **FR-007**: 当同一操作中多个宿主解析到同一规范化物理目录（如项目级 `codex`、`antigravity`、`agents` 均指向 `<project>/.agents/skills`）时，系统必须自动按物理目录去重，确保同一路径仅执行一次文件操作，并在结果中明确记录目标标识与共享宿主信息。
- **FR-008**: `skills:doctor` 在全局作用域下必须默认将 `antigravity` 纳入巡检目标（`codex,claude,antigravity,agents`），能够发现受管链接、失效受管链接、外部失效软链、外部软链、物理目录与跨目标重名/形态差异。
- **FR-009**: 必须同步更新 `docs/host-compatibility.md`（回填 Antigravity 目录软链接已实证通过的证据）、`README.md` 与 `docs/roadmap.md`，保持文档与实现完全一致。

### Key Entities

- **HostAdapter（宿主适配器）**：声明式描述单个 Agent 宿主的标识、展示名、默认标志、能力矩阵及全局/项目路径解析规则。
- **ResolvedTargetDirectory（去重目标目录）**：将一组请求宿主按规范化物理目录聚合后的执行单元，包含主目标标识、共享该目录的全部宿主标识与目标目录绝对路径。
- **InstallScope（安装作用域）**：`global`（用户主目录）或 `project`（目标项目目录）。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 在临时隔离 `HOME` 与临时 `projectDir` 中，`codex`、`claude`、`antigravity`、`agents` 四个目标在 `global` 与 `project` 作用域下的 `list`/`install`/`uninstall`/`doctor` 自动化测试 100% 通过。
- **SC-002**: 对 `--scope project --all-targets` 的自动化测试证实 `<project>/.agents/skills/<skill>` 仅被操作一次（0 次重复写或误冲突），且 `<project>/.claude/skills/<skill>` 同步生效。
- **SC-003**: 既有全部 21 条自动化测试保持 100% 向后兼容通过，新增多宿主与作用域测试全部通过，真实用户全局目录 0 改动。
- **SC-004**: 全仓只存在一份 `listSkillDirNames` 实现，`biome check`、`tsc --noEmit`、`vitest run`、`build`、`skills:validate` 与 `./specifyw integration status` 全部退出码为 `0`。

## Assumptions

- 已通过本机只读实证确认：当前 Google Antigravity 运行时直接从 `~/.gemini/config/skills/` 稳定加载目录软链接（例如 `open-code-review -> ../../../.agents/skills/open-code-review` 已在当前会话原生加载），因此 Feature `009` 采用 ADR-0005 方案 A（无状态直连软链接），无需修改用户 `~/.gemini/config/skills.json`。
- `disable-model-invocation: true` 在 Antigravity 运行时的强制语义尚未实测，仍按诚实原则在 `docs/host-compatibility.md` 中标注为“尚未确认”。
- 两阶段安装预检、部分失败原子回滚、拆分 `src/lifecycle/` 与 `create --kind` 属于 M3（Feature `010`），本 Feature 严守范围不越界提前实施。
