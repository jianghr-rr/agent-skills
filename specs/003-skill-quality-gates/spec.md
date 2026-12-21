# Feature Specification: Skill 编写规范、质量门禁与 CI

**Feature Branch**: `feat/skill-quality-gates`（规格 `003`）  
**Created**: 2026-12-19  
**Status**: Approved · Phase 3 实施  
**Input**: [总体架构](../../docs/architecture.md) · [ADR-0002](../../docs/adr/0002-per-skill-versioning-and-runtime-decoupling.md) · [ADR-0004](../../docs/adr/0004-evals-separation-and-three-tier-qa.md)

## User Scenarios & Testing

### User Story 1 - 自动化拦截不合规的 Skill (Priority: P1)

维护者运行 `pnpm skills:validate` 时，系统执行完整 Tier 1 静态校验，拦截结构、引用、可移植性、运行时解耦、安全与评估基线问题。

- **Acceptance Scenarios**:
  1. 合法 Skill（`fixtures/valid-skill` 配合有效 `evals/`）通过校验且零错误、零警告。
  2. 反引号或代码块中的正则/示例链接不会被误判为损坏的 Markdown 链接。
  3. 存在目录外越界引用、绝对路径（如 `/Users/...`、`file:///Users/...`）、`skills/<name>/evals/` 混入、未编译 `.ts` 脚本、越界/未声明依赖导入、`shell: true`、明文密钥特征、`devDependencies` 泄漏、版本失步或双端调用策略失步时，校验器明确报错并指出规则 ID 与文件位置。
  4. `SKILL.md` 正文超过 500 行时给出渐进式加载警告；缺失 `evals/<name>/evals.json` 时给出警告；已有 `evals.json` 但缺少正例或反例时报错。

### User Story 2 - 明确区分三层保障与 CI 门禁 (Priority: P1)

CI 仅在 Tier 1 全部通过时给出必过绿灯；Tier 2 生成物验证与 Tier 3 模型行为评估拥有清晰独立边界。

- **Acceptance Scenarios**:
  1. `.github/workflows/ci.yml` 以最小只读权限（`contents: read`）运行 Tier 1 全门禁（Biome、`tsc --noEmit`、Vitest、`build`、`skills:validate`、敏感文件检查）。
  2. `.github/workflows/skill-artifact-verify.yml` 作为 Tier 2 独立入口（手动触发/按需扩展），不与 Tier 1 混淆。
  3. `docs/skill-authoring.md` 完整记录 Skill 编写规范、渐进式加载、12 项质量清单与三层验证流程。

## Functional Requirements

- **FR-001**: 新增 `src/schemas/evals.ts` 使用 Zod 校验 `evals/<skill-name>/evals.json`。
- **FR-002**: 将校验逻辑从 `src/cli/commands.ts` 拆出至独立模块 `src/validators/skill-validator.ts`。
- **FR-003**: `validateSkills` 支持同时报告文件相对路径与规则编号，错误与警告分级明确。
- **FR-004**: 剥离 fenced code block 与 inline code span 后再校验 Markdown 相对链接。
- **FR-005**: 保持确定性夹具中不含真实/可触发提交钩子的明文密钥字符串（敏感信息规则测试使用运行期动态拼接字符串）。
- **FR-006**: 提供合法 GitHub Actions YAML（`ci.yml` 与 `skill-artifact-verify.yml`）及 `main` 分支保护模板 `.github/rulesets/main-protection.json`。

## Success Criteria

- **SC-001**: `fixtures/valid-skill` 通过校验（0 error, 0 warning）。
- **SC-002**: `tests/validator.test.ts` 覆盖全部 16 条校验规则的正/反例。
- **SC-003**: `pnpm verify` 与 YAML 语法检查全部通过。
