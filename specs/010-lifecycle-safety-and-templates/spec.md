# Feature Specification: 生命周期事务安全升级与统一 Skill 类型模板

**Feature Branch**: `feat/010-lifecycle-safety-and-templates`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: User description: "M3（Feature 010）：将单体 src/cli/commands.ts 拆分为职责清晰的 src/lifecycle/；实现安装前静态校验（可 --skip-validate）、全目标只读预检（默认遇冲突整组中止零写入，支持 --partial 显式放行）、事务写入中途 I/O 失败自动回滚与 Windows junction 分支；升级 skills:create 支持 --kind guidance|audit|scaffold|automation、使用 yaml.stringify() 生成 agents/openai.yaml 并消除冗余 .gitkeep；升级 skills:doctor 增加 Antigravity 优先级遮蔽检测与 --fail-on-issues 非零退出码；同步更新 docs/skill-authoring.md。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 原子化、可回滚的安全安装与安装前质量守卫 (Priority: P1)

开发者在向多个宿主批量安装 Skill 时，系统会先校验待装 Skill 的静态合规性，再对全部目标路径完成只读预检；一旦任一目标存在冲突，默认整组中止且零写入（避免半安装污染）；若写入阶段中途发生 I/O 故障，系统自动逆序清理本批次新建链接并恢复至安装前状态。

**Why this priority**: 多宿主并行安装若缺乏预检与回滚，单点冲突或 I/O 异常会留下难以排查的半安装状态，直接违背无损生命周期底线。

**Independent Test**: 在临时隔离 `HOME` 中构造单目标冲突、损坏 Skill 与模拟写入中断场景，验证默认零写入、`--partial` 显式部分安装、`--skip-validate` 跳过校验以及中途 I/O 失败后的全量自动回滚。

**Acceptance Scenarios**:

1. **Given** Skill `alpha` 在 `codex` 缺失但在 `claude` 存在同名真实目录，**When** 执行默认 `install alpha --target codex,claude`，**Then** 预检阶段即整组中止，`codex` 下**零写入**（状态 `aborted`），`claude` 报告 `conflict`，退出码非零。
2. **Given** 同一场景下显式传入 `--partial`，**When** 执行 `install alpha --target codex,claude --partial`，**Then** `codex` 正常建立受管软链接，`claude` 保持原样并报 `conflict`，退出码非零。
3. **Given** Skill `broken` 存在 Frontmatter 或版本失步错误，**When** 执行默认 `install broken`，**Then** 阶段 0 校验直接阻断安装（零写入）；若显式传 `--skip-validate` 则放行继续预检与安装。
4. **Given** 批量安装 3 个目标，前 2 个成功但第 3 个在建立软链时抛出 I/O 异常，**When** 异常发生，**Then** 自动逆序移除本批次刚创建的前 2 个软链接，目标环境恢复为安装前状态（且绝不误删安装前已存在的 `already-linked` 链接）。

---

### User Story 2 - 按 Skill 类型创建干净、可立即通过校验的脚手架骨架 (Priority: P1)

开发者在创建新通用 Skill 时，可按实际能力类型（`guidance`、`audit`、`scaffold`、`automation`）生成差异化、无冗余 `.gitkeep` 污染的目录骨架，并安全序列化包含特殊字符的描述文本。

**Why this priority**: 未来将持续研发 `logging`、`code-review`、`backend-init`、`database`、`deployment` 等不同类型 Skill，统一模板既能减少样板重复又避免空 `.gitkeep` 进入运行时分发包。

**Independent Test**: 在临时隔离仓分别以 4 种 `--kind` 与含双引号/反斜杠/换行的 `--description` 执行 `create`，确认生成文件不含 `.gitkeep`、YAML 解析无错，且立即通过 `validate`（0 错误 0 警告）。

**Acceptance Scenarios**:

1. **Given** 开发者运行 `create my-guide --kind guidance`、`create my-audit --kind audit`、`create my-init --kind scaffold`、`create my-ops --kind automation`，**When** 创建完成，**Then** 各自在 `SKILL.md` 写入对应 `metadata.kind`，按类型仅生成有实际内容的子文件（零 `.gitkeep`），且立即通过 `skills:validate`（0 错误 0 警告）。
2. **Given** `--description` 包含双引号、反斜杠或换行符，**When** 执行 `create`，**Then** `agents/openai.yaml` 通过标准 YAML 序列化生成且可被 `yaml` 解析器无损还原。
3. **Given** 执行 `list`，**When** 查看已创建 Skill 列表，**Then** 返回结果明确包含每个 Skill 的 `kind` 类型信息。

---

### User Story 3 - 更精准的跨宿主巡检（Antigravity 遮蔽预警与自动化退出码）与模块化生命周期层 (Priority: P2)

开发者运行 `skills:doctor` 时，除既有失效链接与跨目标冲突外，还能自动识别 Antigravity 全局目录（`~/.gemini/config/skills/`）对跨工具目录（`~/.agents/skills/`）的优先级遮蔽风险（排除合法互链），并可通过 `--fail-on-issues` 在脚本或 CI 中以非零退出码感知异常。同时 `src/cli/commands.ts` 拆分为清晰的 `src/lifecycle/` 模块，提升长期可维护性。

**Why this priority**: 随着三端与多 Skill 演进，单体 621 行 `commands.ts` 已难以维护，且 `doctor` 恒返退出码 `0` 限制了自动化诊断集成。

**Independent Test**: 在隔离 `HOME` 构造 `~/.gemini/config/skills/dup` 与 `~/.agents/skills/dup` 指向不同源的遮蔽场景及同源合法互链场景，验证仅对真实遮蔽告警，且 `--fail-on-issues` 按 `hasIssues` 返回准确退出码。

**Acceptance Scenarios**:

1. **Given** `~/.gemini/config/skills/foo` 与 `~/.agents/skills/foo` 存在同名条目且解析后的真实目录不同，**When** 执行 `doctor`，**Then** `crossTargetIssues` 报告 `shadowed-by-higher-precedence` 并注明 `~/.gemini/config/skills/` 会遮蔽 `~/.agents/skills/`。
2. **Given** `~/.gemini/config/skills/foo` 是指向 `~/.agents/skills/foo` 的桥接软链（两者真实路径一致），**When** 执行 `doctor`，**Then** 不误报 `shadowed-by-higher-precedence`。
3. **Given** `doctor` 检出失效链接或跨目标问题，**When** 带 `--fail-on-issues` 执行 CLI，**Then** 退出码为 `1`；未带该参数时保持既有退出码 `0` 向后兼容。

---

### Edge Cases

- Windows 平台下建立目录软链接类型如何处理？→ 通过平台辅助函数在 `win32` 返回 `"junction"`，在 macOS / Linux 返回 `"dir"`（并在文档诚实注明未在真实 Windows 主机实测）。
- 写入阶段回滚时，如何确保绝不误删安装前原本就存在的 `already-linked` 受管软链？→ `createdLinks[]` 仅记录本批次由 `missing` 状态实际新建的链接路径。
- `--kind` 传入非法值时如何处理？→ 立即抛出清晰校验错误并列出允许值（`guidance, audit, scaffold, automation`）。
- 既有测试或外部模块从 `src/cli/commands.ts` 导入函数与类型时如何保持兼容？→ 保留 `src/cli/commands.ts` 为薄 re-export 门面，100% 兼容既有导出签名。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 必须将 `src/cli/commands.ts` 拆分为职责清晰的 `src/lifecycle/` 子模块（`options.ts`、`create.ts`、`list.ts`、`install.ts`、`uninstall.ts`、`doctor.ts`、`validate.ts`），并保留 `src/cli/commands.ts` 作为向后兼容的 re-export 门面。
- **FR-002**: `installSkills` 必须实现三阶段安全事务：
  - 阶段 0：安装前调用静态校验器校验目标 Skill，若存在 `error` 级问题则直接阻断（零写入），支持 `--skip-validate` / `skipValidate: true` 显式跳过；
  - 阶段 1：对全部 `(skill, resolvedTarget)` 执行只读预检，默认（`allowPartial: false`）遇任一冲突即整组中止、零写入，将冲突项标为 `conflict`、其余可建项标为 `aborted`；显式传 `--partial` / `allowPartial: true` 时允许跳过冲突项继续安装非冲突项；
  - 阶段 2：记录本批次新建软链接路径，若写入过程中发生任意 I/O 异常，立即逆序删除本批次新建链接完成回滚（绝不删除既有 `already-linked` 或外部资产），并抛出含回滚数量的明确错误。
- **FR-003**: 创建目录软链接必须按平台选择链接类型（`win32` 使用 `"junction"`，POSIX 使用 `"dir"`），并允许单测注入底层链接创建函数以确定性验证中途 I/O 异常回滚逻辑。
- **FR-004**: `src/schemas/skill.ts` 必须定义 `SKILL_KINDS = ["guidance", "audit", "scaffold", "automation"]` 及 `skillKindSchema`，并在 `SKILL.md` Frontmatter `metadata.kind` 存在时校验其合法性。
- **FR-005**: `createSkill` 必须支持 `--kind <guidance|audit|scaffold|automation>`（默认 `"guidance"`），写入 `metadata.kind`，使用 `yaml.stringify()` 序列化 `agents/openai.yaml`，按类型生成有实际内容的目录与文件（严禁生成空 `.gitkeep`），且生成结果立即可通过 `skills:validate` 零错误零警告。
- **FR-006**: `listSkills` 必须在 `ListSkillItem` 中返回 `kind` 字段（取自 `metadata.kind`，缺省为 `"guidance"`）。
- **FR-007**: `doctorSkills` 必须在全局作用域下检测 Antigravity 优先级遮蔽（`antigravity` 与 `agents` 均存在同名 Skill 且解析后真实路径不同时，报告 `kind: "shadowed-by-higher-precedence"`），并在 `DoctorReport` 中提供 `hasIssues: boolean`；CLI `doctor` 新增 `--fail-on-issues` 选项（有异常返回退出码 `1`，不传时保持退出码 `0` 向后兼容）。
- **FR-008**: 必须同步更新 `docs/skill-authoring.md`（纳入 4 类 Skill 分级标准、五层渐进式上下文加载与三端相对路径规范）及 `docs/roadmap.md`。

### Key Entities

- **SkillKind**：`"guidance" | "audit" | "scaffold" | "automation"`，决定脚手架骨架结构与后续质量分级。
- **InstallActionStatus**：扩展支持 `"aborted"`（同批次预检遇冲突被整组中止）。
- **CrossTargetIssueKind**：扩展支持 `"shadowed-by-higher-precedence"`（高优先级全局目录遮蔽低优先级目录）。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 自动化隔离测试 100% 覆盖：多宿主单点冲突默认零写入、`--partial` 显式放行、损坏 Skill 预检阻断、`--skip-validate` 放行、写入中途模拟 I/O 异常后精确回滚（仅回滚新建项、保留已有 `already-linked`）。
- **SC-002**: 4 种 `--kind` 创建的骨架均无 `.gitkeep`、特殊字符描述生成合法 `openai.yaml`、全部以 0 错误 0 警告通过 `validate`。
- **SC-003**: `doctor` 精准检出 Antigravity 真实遮蔽且不误报同源桥接软链，`--fail-on-issues` 退出码行为经真实 CLI 进程调用验证无误。
- **SC-004**: `src/cli/commands.ts` 缩减为薄导出门面，全仓 `biome check`、`tsc --noEmit`、`vitest run`、`build`、`skills:validate` 与 `./specifyw integration status` 全部退出码 `0`。

## Assumptions

- 阶段 0 安装前校验仅对 `severity === "error"` 阻断安装，`warning` 级提示不阻断本地开发安装（`--strict` 校验模式归属 M4 Feature `011`）。
- Windows `junction` 分支逻辑通过跨平台抽象与单测验证（传入 `platform: "win32"`），但在 macOS 本机无法做真实 Windows 内核实测，将在文档中诚实注明。
