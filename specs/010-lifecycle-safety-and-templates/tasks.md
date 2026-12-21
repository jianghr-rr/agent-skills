---

description: "Executable task list for Feature 010: 生命周期事务安全升级与统一 Skill 类型模板"
---

# Tasks: 生命周期事务安全升级与统一 Skill 类型模板

**Input**: Design documents from `/specs/010-lifecycle-safety-and-templates/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/lifecycle-contract.md`, `quickstart.md`, `checklists/lifecycle-safety.md`

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Foundational（Schema 与公共生命周期选项模块）

- [X] T001 [P] 更新 `src/schemas/skill.ts` 与 `src/index.ts`：新增 `SKILL_KINDS = ["guidance", "audit", "scaffold", "automation"]`、`SkillKind`、`skillKindSchema`，并在 `skillFrontmatterSchema` 中校验可选 `metadata.kind` 合法性
- [X] T002 [P] 创建 `src/lifecycle/options.ts`：抽出 `DOCTOR_DEFAULT_TARGETS`、`parseTargets`、`parseScope`、`parseSkillKind`、`resolveCommandTargets`、`resolveScopeContext`、`resolveOptionTargets`、`assertValidSkillName`、`resolveRequestedSkills`、`getDirectorySymlinkType(platform)`

---

## Phase 2: User Story 1 - 三阶段原子安装与回滚 + 卸载拆分 (Priority: P1) 🎯 MVP

- [X] T003 [P] [US1] 创建 `src/lifecycle/install.ts`：实现安装前静态校验（默认阻断 `error`，支持 `skipValidate`）、全目标只读预检（默认遇冲突整组中止并标记 `aborted`，支持 `allowPartial`）、按平台选择 `junction`/`dir` 事务写入、写入中途 I/O 异常逆序回滚本批次新建链接（绝不删除已有 `already-linked`）
- [X] T004 [P] [US1] 创建 `src/lifecycle/uninstall.ts`：迁移并保持受管链接与失效受管链接无损卸载逻辑

---

## Phase 3: User Story 2 - 按 Skill 类型创建无 `.gitkeep` 骨架与 `list` 类型展示 (Priority: P1)

- [X] T005 [P] [US2] 创建 `src/lifecycle/create.ts`：支持 `kind`（`guidance` / `audit` / `scaffold` / `automation`，默认 `guidance`），写入 `metadata.kind`，使用 `yaml.stringify()` 安全生成 `agents/openai.yaml`，按类型生成有实际内容的参考/脚本文件（零 `.gitkeep`）
- [X] T006 [P] [US2] 创建 `src/lifecycle/list.ts`：列出每个 Skill 的 `kind`（取自 `metadata.kind`，缺省 `"guidance"`）、`version`、`invocation` 与多宿主安装状态

---

## Phase 4: User Story 3 - Antigravity 遮蔽诊断、退出码与薄 CLI 入口 (Priority: P2)

- [X] T007 [P] [US3] 创建 `src/lifecycle/doctor.ts` 与 `src/lifecycle/validate.ts`：`doctorSkills` 增加全局 Antigravity 优先级遮蔽检测（`shadowed-by-higher-precedence`，排除同源桥接软链）与 `hasIssues: boolean`
- [X] T008 [US3] 将 `src/cli/commands.ts` 瘦身为薄向后兼容 re-export 门面（导出全部 `src/lifecycle/*` 符号与类型）
- [X] T009 [US3] 更新 `src/cli/main.ts`：注册 `--kind`、`--skip-validate`、`--partial`、`--fail-on-issues` 选项，输出 `list` 的 `kind`、`doctor --fail-on-issues` 按 `hasIssues` 返回退出码 `1`，更新帮助文案

---

## Phase 5: Tests & Documentation（隔离安全测试与规范升级）

- [X] T010 [P] [US1] 扩展 `tests/lifecycle.test.ts`：更新冲突测试覆盖默认原子零写入与 `allowPartial: true`，补充损坏 Skill 安装阻断与 `skipValidate`、模拟中途 I/O 异常精确回滚（保护已有 `already-linked`）、Windows `junction` 平台选择测试
- [X] T011 [P] [US2] 扩展 `tests/lifecycle.test.ts`：测试全部 4 种 `--kind` 创建零 `.gitkeep` 且立即通过 `validate`（0 错 0 警告）、特殊字符描述生成合法 `agents/openai.yaml`、`list` 返回 `kind`
- [X] T012 [P] [US3] 扩展 `tests/lifecycle.test.ts`：测试 `doctor` 检出 `~/.gemini/config/skills/` 遮蔽 `~/.agents/skills/` 且不误报同源桥接软链，并验证真实 CLI `doctor --fail-on-issues` 返回退出码 `1`
- [X] T013 [P] 更新 `docs/skill-authoring.md` 与 `docs/roadmap.md`：固化 4 类 Skill 分级规范、五层渐进式上下文加载与三端脚本相对路径约束，并标记 M3（`010`）已完成
- [X] T014 运行 `specs/010-lifecycle-safety-and-templates/quickstart.md` 全量验证（Biome、`tsc --noEmit`、Vitest 全量、`tsc -p tsconfig.build.json`、`validate`、`--help`、`./specifyw integration status`）
