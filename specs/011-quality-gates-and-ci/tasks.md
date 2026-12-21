---

description: "Executable task list for Feature 011: 质量保障三层门禁与 CI 体系升级"
---

# Tasks: 质量保障三层门禁与 CI 体系升级

**Input**: Design documents from `/specs/011-quality-gates-and-ci/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `contracts/quality-gates-contract.md`, `quickstart.md`

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: User Story 1 - Tier 1 静态校验器全面补强与 `--strict` 模式 (Priority: P1) 🎯 MVP

- [X] T001 [P] [US1] 更新 `src/core/discovery.ts`：新增 `listAllSkillDirNames(repoRoot)` 返回 `skills/` 下全部非隐藏子目录（含缺少 `SKILL.md` 的孤儿目录）
- [X] T002 [P] [US1] 更新 `src/schemas/skill.ts`：在 `skillFrontmatterSchema` 中增加 Antigravity 官方可选布尔字段 `"disable-slash-command"`
- [X] T003 [US1] 升级 `src/validators/skill-validator.ts`：
  - 无显式 `names` 时通过 `listAllSkillDirNames` 检出孤儿目录（`skill-md-exists`）；
  - 遍历 `skills/<name>/` 时拦截任意内部符号链接（`portability-no-internal-symlink`）；
  - 将后缀白名单升级为“黑名单 + 前 8 KB NUL 探测跳过二进制”，对全部非二进制文本文件扫描绝对路径与密钥；
  - 对路径含 `scripts/` 段的目录（含 `scripts/` 与 `assets/**/scripts/`）统一执行 `script-no-raw-ts`、`unsafe-shell` 与 `script-portability`；
  - 禁止 `package.json` 声明非空 `dependencies` 与 `peerDependencies`（`decoupled-runtime-deps`）；
  - 检测 `SKILL.md` 正文单宿主语法（`${CLAUDE_SKILL_DIR}` 报 `error`，`$<skill-name>` 报 `warning`，规则 `portability-no-host-syntax`）；
  - 支持 `strict?: boolean`（严格模式下任何 `warning` 使 `ok = false`）
- [X] T004 [US1] 更新 `src/lifecycle/validate.ts` 与 `src/cli/main.ts`：透传并解析 `--strict` 选项，更新帮助文案

---

## Phase 2: User Story 2 - 仓级完整性检查脚本与 CI/CD 升级 (Priority: P1)

- [X] T005 [P] [US2] 新建零依赖仓级完整性检查脚本 `scripts/check-repo-integrity.mjs`（校验治理与设计文档全部本地相对链接、`.specify/integrations/*.manifest.json` 全部受管文件存在与 SHA-256 一致性、以及 `src/`/`scripts/`/`docs/` 文本密钥扫描），导出可复用检查函数并在 `package.json` 新增 `"check:repo"` 脚本与接入 `"verify"`
- [X] T006 [P] [US2] 更新 `.github/workflows/ci.yml`：在 `verify` 作业纳入 `validate --strict` 与 `pnpm check:repo`，在 `hygiene` 作业补充 `pnpm audit --audit-level=high`（保持 `permissions: contents: read`）
- [X] T007 [P] [US2] 更新 `.github/workflows/skill-artifact-verify.yml`：新增 `pull_request` 路径触发（`skills/frontend-init/**` 与工作流自身），守卫条件兼容 `inputs.adapter == ''` 默认执行 `all`，补充未来脚手架 Skill 接入 Tier 2 的契约说明

---

## Phase 3: User Story 3 - Tier 3 评估协议与三端报告模板 (Priority: P2)

- [X] T008 [P] [US3] 新建 `evals/README.md` 与 `evals/REPORT_TEMPLATE.md`：固化 `cases-defined` / `schema-valid` / `host-evaluated` 三态定义、评估流程与 Codex / Claude Code / Antigravity 三端报告模板
- [X] T009 [P] [US3] 更新 `docs/skill-authoring.md`、`docs/Contributing.md` 与 `docs/roadmap.md`：关联 `evals/README.md`、`pnpm skills:validate -- --strict`、`pnpm check:repo` 并标记 M4（`011`）已完成

---

## Phase 4: Tests & Full Verification（测试覆盖与全量验收）

- [X] T010 [P] [US1] 扩展 `tests/validator.test.ts`：覆盖 `.conf`/`.ts`/`.vue` 绝对路径与密钥拦截、二进制跳过、孤儿目录检测、内部软链拦截、`assets/shared/scripts/` 脚本安全、非空 `dependencies` 拦截、`${CLAUDE_SKILL_DIR}`/`$skill-name` 检测、`disable-slash-command` 放行与 `--strict` 阻断警告
- [X] T011 [P] [US2] 新建 `tests/repo-integrity.test.ts`：在临时隔离仓测试 `check-repo-integrity.mjs` 正常通过、文档断链拦截、Spec Kit manifest 文件篡改/缺失拦截与源码密钥拦截，并校验两个 GitHub Actions YAML 语法与最小权限
- [X] T012 运行 `specs/011-quality-gates-and-ci/quickstart.md` 全量验证（Biome、`tsc --noEmit`、Vitest 全量、`tsc -p tsconfig.build.json`、`validate --strict`、`node scripts/check-repo-integrity.mjs`、`./specifyw integration status`）
