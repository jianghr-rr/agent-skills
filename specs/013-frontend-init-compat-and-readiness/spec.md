# Feature Specification: `frontend-init` 最小兼容迁移、四级跨宿主验收与新 Skill 研发就绪

**Feature Branch**: `feat/013-frontend-init-compat-and-readiness`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: User description: "M6（Feature 013）：对 skills/frontend-init/ 进行最小化兼容性迁移（不扩展前端业务功能：补齐 metadata.kind: scaffold、在 SKILL.md 明确脚本路径相对本 Skill 目录解析、脱敏泛化 SKILL.md 与 references/baseline-v1.md 中的 @oryxjs/* 残留、清理 3 个非空目录冗余 .gitkeep、对齐 package.json 与 agents/openai.yaml 描述）；执行四级跨宿主验收与隔离回归测试，如实归档 evals/frontend-init/reports/0.4.0-readiness.md；交付新 Skill 标准开发手册、质量核对表与后续 logging Skill 启动准备 Prompt（不进入 logging 正式开发）。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - `frontend-init` 无损对齐 v2 通用 Skill 规范并保持既有行为零回归 (Priority: P1)

作为本仓库首个完整产品 Skill，`skills/frontend-init/`（v0.4.0）通过最小化元数据与卫生清理对齐 v2 统一 Skill 规范（`metadata.kind: scaffold`、清晰相对 Skill 目录的脚本执行说明、零来源仓私有命名残留、零 `.gitkeep` 冗余、描述三处对齐），且不扩展或改变其原有 React/Vue 创建、审计与增量业务逻辑。

**Why this priority**: 验证升级后的仓库基础设施能够平稳承接真实存量复杂 Skill，并为后续新 Skill 树立标杆。

**Independent Test**: 运行全部既有 10 条 `frontend-init` 确定性测试、新增三端隔离生命周期回归测试与 `validate --strict`、`version-sync --check`，全部零错误零警告通过。

**Acceptance Scenarios**:

1. **Given** `skills/frontend-init/SKILL.md` 声明 `metadata.kind: scaffold` 且明确脚本路径相对本 Skill 目录解析，**When** 运行 `skills:list`、`skills:validate --strict` 与 `skills:version-sync --check`，**Then** `list` 显示 `kind: scaffold`，`validate --strict` 返回 0 错误 0 警告，`version-sync --check` 返回 `up-to-date`。
2. **Given** 清理非空目录中冗余 `.gitkeep` 并泛化 `SKILL.md` 与 `references/baseline-v1.md` 中的 `@oryxjs/*` 文本残留，**When** 扫描 `skills/frontend-init/`，**Then** 零 `.gitkeep` 文件、公开文档中零来源仓私有包名，且既有 `frontend-init.test.ts` 与 `frontend-init-enhance.test.ts` 10 条测试 100% 通过。
3. **Given** 隔离 `HOME` 与隔离 `projectDir`，**When** 对 `frontend-init` 执行 `--all-targets`（`codex,claude,antigravity`）全局安装与 `--scope project --all-targets` 项目级去重安装，**Then** 全部成功并可无损卸载，零触碰真实用户目录。

---

### User Story 2 - 诚实归档 `frontend-init` 四级跨宿主验收与 Tier 3 评估就绪报告 (Priority: P1)

维护者在 `evals/frontend-init/reports/0.4.0-readiness.md` 中查阅 `frontend-init` v0.4.0 的完整四级验收记录，明确看到 L1 静态兼容、L2 隔离多宿主测试、L3 生成物验证（Tier 2）与 L4 真实宿主/Tier 3 模型行为评估各自的真实状态，绝不把未执行的项目伪造为通过。

**Why this priority**: 严格落实宪章原则 V，为 v2 升级画上诚实可审计的验收句号。

**Independent Test**: 核查 `evals/frontend-init/reports/0.4.0-readiness.md` 按 `evals/REPORT_TEMPLATE.md` 结构完整填写，且真实区分“实测通过”与“待验证（未执行）”。

**Acceptance Scenarios**:

1. **Given** 完成 M6 回归与验证，**When** 打开 `evals/frontend-init/reports/0.4.0-readiness.md`，**Then** L1/L2 记录本次实测命令与结果，L3 注明离线沙箱未重跑但已由 PR 路径触发 CI 守卫，L4 三端真实模型触发评估诚实标明 `schema-valid / host-evaluated 待验证`。

---

### User Story 3 - 新增通用 Skill 标准开发手册与后续 `logging` Skill 启动准备 (Priority: P2)

当后续开始开发 `logging`、`backend-init`、`database`、`code-review` 等新通用 Skill 时，开发者可直接查阅一份端到端标准操作手册（`docs/new-skill-playbook.md`），复用仓库全部基础设施（`skills:create --kind`、Spec Kit 流程、质量清单、Changesets 发版）与可直接执行的 `logging` Skill 启动 Prompt，无需重新设计工程底座。

**Why this priority**: 直接达成本次整体架构升级的最终目标——让未来每个新 Skill 都能零重复地复用仓库工程平台。

**Independent Test**: 核查 `docs/new-skill-playbook.md` 存在且在 `README.md` 与 `docs/roadmap.md` 中建立有效链接，`check:repo` 零断链，且 `skills/` 中未新建任何业务 Skill（不提前进入 `logging` 开发）。

**Acceptance Scenarios**:

1. **Given** 开发者准备启动 `logging` 或任意新 Skill，**When** 按 `docs/new-skill-playbook.md` 执行，**Then** 具备清晰的 6 步标准流水线、发布前质量核对清单与可直接复制的 `logging` Skill Spec Kit 启动 Prompt。

---

### Edge Cases

- `skills/frontend-init/adapters/*/adapter.json` 中的 `forbiddenPatterns` 属于脚本防误入护栏数组（非对外文档说明），保留不动以避免改变任何既有脚本断言行为。
- 严格遵守范围红线：严禁新增 `skills/logging/` 或对 `frontend-init` 新增任何前端框架/适配器业务功能。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 对 `skills/frontend-init/` 仅执行最小化兼容迁移（严禁扩展前端业务功能）：
  - `SKILL.md`：`metadata` 新增 `kind: scaffold`；明确三种工作流的 `scripts/*.mjs` 均相对本 Skill 安装目录执行；将第 45 行 `@oryxjs/*` 泛化为中性私有包示例；
  - `references/baseline-v1.md`：泛化第 15、45 行的 `@oryxjs/*` 文本说明，完整保留全部 W01–W08 / G01–G10 工程标准；
  - 删除 `references/.gitkeep`、`scripts/.gitkeep`、`assets/.gitkeep` 三个非空目录冗余占位文件；
  - 将 `package.json` `description` 与 `agents/openai.yaml` `short_description` 对齐为与 `SKILL.md` 一致的准确描述。
- **FR-002**: 新增隔离跨宿主兼容性回归测试（`tests/frontend-init-compat.test.ts`），验证 `frontend-init` 在 `list`（`kind: scaffold`）、`validate --strict`、`version-sync --check`、无 `.gitkeep`、三端全局 `--all-targets` 安装/卸载以及项目级 `--scope project --all-targets` 去重安装/卸载全通过。
- **FR-003**: 新增 `evals/frontend-init/reports/0.4.0-readiness.md`，按四级跨宿主验收与 Tier 1/2/3 协议如实记录通过项与未执行待验证项。
- **FR-004**: 新增 `docs/new-skill-playbook.md`，提供新增通用 Skill 的标准流程、Spec Kit 工作流指引、质量核对清单与后续 `logging` Skill 启动准备 Prompt（不进入 `logging` 正式开发）。
- **FR-005**: 更新 `README.md` 与 `docs/roadmap.md`，链接 `docs/new-skill-playbook.md` 并标记 v2 里程碑 M1–M6 全部完成。

### Key Entities

- **FrontendInitReadinessReport**：`evals/frontend-init/reports/0.4.0-readiness.md`，记录四级跨宿主与三层 QA 真实状态。
- **NewSkillPlaybook**：`docs/new-skill-playbook.md`，未来新增通用 Skill 的端到端标准操作手册与启动 Prompt 模板。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `skills/frontend-init/` 内 `.gitkeep` 数量为 `0`，`SKILL.md` 与 `references/baseline-v1.md` 中 `@oryxjs` 残留数为 `0`，且既有 `frontend-init` 全部 10 条测试 + 新增兼容回归测试 100% 通过。
- **SC-002**: `node dist/cli/main.js validate --strict`、`node dist/cli/main.js version-sync --check`、`node scripts/check-repo-integrity.mjs`、Biome、`tsc --noEmit`、Vitest 全量与 `./specifyw integration status` 全部退出码为 `0`。
- **SC-003**: `skills/` 目录仍仅包含 `frontend-init`（未擅自创建 `logging` 或其他新业务 Skill）。

## Assumptions

- 本次最小兼容迁移不改变 `frontend-init` 脚本接口或生成物行为，因此维持版本 `0.4.0` 不制造冗余版本号跳变。
- 真实 Codex / Claude Code / Antigravity 交互式会话中的 Tier 3 模型触发评估需由开发者在各宿主实机触发并回填 `evals/frontend-init/reports/0.4.0-readiness.md`，本阶段诚实标注为“待验证”。
