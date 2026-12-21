# Feature Specification: 质量保障三层门禁与 CI 体系升级

**Feature Branch**: `feat/011-quality-gates-and-ci`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: User description: "M4（Feature 011）：补强 Tier 1 静态校验器（全文本文件绝对路径与密钥扫描、孤儿目录检测、内部软链拦截、全目录 scripts 校验、禁止 package.json 非空运行时 dependencies、--strict 模式、跨宿主单宿主语法泄漏校验与 Antigravity disable-slash-command 字段支持）；新增仓级完整性校验（文档断链、Spec Kit 清单 SHA-256 核验、非 skills 源码密钥扫描）并接入 ci.yml 与 pnpm audit；为 skill-artifact-verify.yml 补齐 PR 路径自动触发与通用 Tier 2 契约；建立 Tier 3 评估协议与报告模板。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 消除 Tier 1 静态校验盲区并支持 `--strict` 严格门禁 (Priority: P1)

维护者在运行 `pnpm skills:validate` 或 CI 门禁时，校验器能自动扫描 Skill 内全部非二进制文本文件（包括 `.ts/.tsx/.vue/.conf/.alloy/.toml/.env` 等模板与配置），拦截缺失 `SKILL.md` 的孤儿目录、Skill 内部符号链接、非空外部运行时 `dependencies`、`**/scripts/**` 中的危险命令与未打包源码、以及 `SKILL.md` 正文中的单宿主硬编码语法；并在传入 `--strict` 时将任何 `warning` 转为阻断失败。

**Why this priority**: 审计发现 `AUD-02`、`AUD-03`、`AUD-04`、`AUD-10`、`AUD-13` 属于 P1/P2 门禁盲区，若不封堵，未来开发 `logging`、`database`、`deployment` 等含 `.conf`/`.env`/`.sql`/`.ts` 的 Skill 时可能放行硬编码路径、密钥或单宿主绑定。

**Independent Test**: 构造覆盖所有新规则的反例与正例测试夹具，运行 Vitest 单元测试与真实 `validate --strict`，确认全部违规项精确报错且既有合规 Skill（`frontend-init` 与 `valid-skill`）零误报通过。

**Acceptance Scenarios**:

1. **Given** Skill 模板目录包含 `.conf`、`.ts` 或 `.vue` 文件且内含硬编码本机绝对路径或疑似 Token，**When** 运行 `validate`，**Then** 检出 `portability-no-abs-path` 与 `secret-scan` 错误并阻断。
2. **Given** `skills/` 下存在缺少 `SKILL.md` 的孤儿目录，或 Skill 内存在内部符号链接，或 `assets/shared/scripts/` 下存在 `shell: true` / 未编译 `.ts`，或 `package.json` 声明了非空 `dependencies`，**When** 运行 `validate`，**Then** 全部检出明确 `error` 规则并阻断。
3. **Given** `SKILL.md` 正文出现 `${CLAUDE_SKILL_DIR}` 或直接写死 `$<skill-name>` 调用符，**When** 运行 `validate`，**Then** 检出 `portability-no-host-syntax` 违规；设置 Antigravity 官方字段 `disable-slash-command: true` 时合法通过。
4. **Given** Skill 仅存在 `warning`（无 `error`），**When** 运行 `validate` 返回退出码 `0`，**When** 运行 `validate --strict`，**Then** `ok` 为 `false` 且返回退出码 `1`。

---

### User Story 2 - CI 自动化门禁覆盖仓级文档断链、Spec Kit 清单与 Tier 2 PR 路径触发 (Priority: P1)

每次提交 PR 到 `main` 时，CI 除现有 Biome/TS/Vitest/build/validate 外，还自动核验全仓治理文档无相对断链、Spec Kit 受管清单文件与 SHA-256 校验和完整、非 `skills/` 文本文件无疑似密钥、以及依赖高危安全审计；当 PR 修改 `skills/frontend-init/**` 时，Tier 2 生成物验证工作流自动触发。

**Why this priority**: 消除 `AUD-09`（Tier 2 仅手动触发）与 `AUD-14`（CI 缺少文档断链、Spec Kit 完整性与依赖审计），把人工记忆转化为自动化阻断门禁。

**Independent Test**: 本地直接运行仓级完整性检查命令验证全仓零断链、Spec Kit manifest 校验和全通过，并校验两个 GitHub Actions YAML 语法合法与最小只读权限。

**Acceptance Scenarios**:

1. **Given** 执行 `pnpm check:repo`，**When** 校验全仓文档相对链接与 `.specify/integrations/*.manifest.json` 全部受管文件 SHA-256，**Then** 全部存在且哈希一致时返回退出码 `0`；若人为构造断链或篡改受管文件则返回退出码 `1`。
2. **Given** 某个 PR 修改 `skills/frontend-init/**` 下文件，**When** 触发 `.github/workflows/skill-artifact-verify.yml`，**Then** 自动执行全部三套适配器（`react-vite`、`vue-vite`、`react-start`）的隔离生成与门禁验证（无需人工点按钮），同时保留 `workflow_dispatch` 手动按单适配器执行能力。

---

### User Story 3 - 清晰的 Tier 3 模型行为评估协议与跨宿主报告模板 (Priority: P2)

作者与维护者在 `evals/` 目录拥有明确的 Tier 3 评估协议与标准化报告模板，严格区分“用例存在（`cases-defined`）”“Schema 通过（`schema-valid`）”与“真实三端宿主评估通过（`host-evaluated`）”，为后续 M6 对 `frontend-init` 及未来新 Skill 执行真实模型行为评估建立统一基线。

**Why this priority**: 防止把 Tier 1 静态校验绿灯误报为模型在三端已经实测触发通过（宪章原则 V）。

**Independent Test**: 核查 `evals/README.md` 与 `evals/REPORT_TEMPLATE.md` 存在、相对链接有效且被 `docs/skill-authoring.md` 正确索引。

**Acceptance Scenarios**:

1. **Given** 维护者准备为某个 Skill 记录 Codex / Claude Code / Antigravity 的 Tier 3 评估结果，**When** 查阅 `evals/README.md` 与复制 `evals/REPORT_TEMPLATE.md`，**Then** 模板包含三端触发精度、渐进式加载遵守度、拒写红线与明确“未执行/待验证”状态字段。

---

### Edge Cases

- 如何识别并跳过二进制文件（如图片、字体、压缩包）而不报错？→ 结合常见二进制扩展名黑名单与前 8 KB 是否含 NUL 字节（`0x00`）双保险跳过，其余所有文件均按 UTF-8 扫描。
- `adapters/*/template/` 与 `assets/shared/src/` 中的 `.ts`/`.tsx`/`.vue` 属于生成给用户前端工程的模板源码，不能误判为“Skill 自身未编译的 TS 脚本” → `script-no-raw-ts`、`unsafe-shell`、`script-portability` 规则严格限定在路径含 `scripts/` 段（如 `scripts/**` 与 `assets/shared/scripts/**`）的脚本文件，而绝对路径与密钥扫描覆盖全部非二进制文件（含模板 `.ts`/`.tsx`/`.vue`）。
- CI 中运行 `pnpm audit` 若无网络或遇上游 devDependency 瞬时通告如何处理？→ 在 `ci.yml` 中作为独立审计步骤运行并保留只读权限。
- `skill-artifact-verify.yml` 在 `pull_request` 事件下 `inputs.adapter` 为空字符串 → 守卫条件必须兼容 `inputs.adapter == ''`（默认视作 `all`）。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `src/core/discovery.ts` 必须提供列出 `skills/` 下全部非隐藏子目录的方法（`listAllSkillDirNames`），供全量校验检出缺失 `SKILL.md` 的孤儿目录（`skill-md-exists` 错误）。
- **FR-002**: 静态校验器（`src/validators/skill-validator.ts`）必须：
  - 将固定后缀白名单升级为“跳过二进制文件 + 扫描全部文本文件”，覆盖 `.ts/.tsx/.vue/.conf/.alloy/.toml/.env` 等所有文本资产的绝对路径与密钥扫描；
  - 检测并拦截 Skill 内部的任何符号链接（`portability-no-internal-symlink` 错误）；
  - 对路径包含 `scripts/` 段的全部可执行脚本目录（含 `scripts/` 与 `assets/**/scripts/`）执行 `script-no-raw-ts`、`unsafe-shell` 与 `script-portability` 检查；
  - 禁止 `skills/<name>/package.json` 声明非空 `dependencies` 与 `peerDependencies`（`decoupled-runtime-deps` 错误），同时继续禁止 `devDependencies`。
- **FR-003**: 静态校验器与 Schema 必须支持 Antigravity 官方 `disable-slash-command` 布尔 Frontmatter 字段，并在 `SKILL.md` 正文检测单宿主硬编码语法（`${CLAUDE_SKILL_DIR}` 报 `error`，正文直接写死 `$<skill-name>` 报 `warning` 或 `error`，统一规则 `portability-no-host-syntax`）。
- **FR-004**: 校验器与 CLI 必须支持 `--strict`（`strict?: boolean`），在严格模式下任何 `warning` 均导致 `ok === false` 且 CLI 退出码为 `1`。
- **FR-005**: 必须提供零外部依赖的仓级完整性检查模块与命令（`scripts/check-repo-integrity.mjs` + `pnpm check:repo`），在无 Python 环境依赖下校验：① 治理与设计文档全部本地 Markdown 相对链接存在；② `.specify/integrations/*.manifest.json` 受管文件全部存在且 SHA-256 一致；③ `src/`、`scripts/`、`docs/` 文本文件无疑似密钥。
- **FR-006**: 必须升级 `.github/workflows/ci.yml`（纳入 `pnpm check:repo`、`validate --strict`、`pnpm audit --audit-level=high`）与 `.github/workflows/skill-artifact-verify.yml`（新增 `pull_request` 路径触发 `skills/frontend-init/**`，兼容 `inputs.adapter == ''` 默认执行 `all`）。
- **FR-007**: 必须新增 `evals/README.md` 与 `evals/REPORT_TEMPLATE.md` 固化 Tier 3 模型行为评估协议与三端报告模板，并在 `docs/skill-authoring.md` 与 `docs/roadmap.md` 同步索引与状态。

### Key Entities

- **StrictValidationMode**：`strict: boolean`，控制 `warning` 是否阻断校验退出码。
- **RepoIntegrityReport**：包含文档断链数、Spec Kit 清单校验结果与仓级密钥扫描结果的确定性检查结果。
- **Tier3EvaluationProtocol**：定义 `cases-defined` / `schema-valid` / `host-evaluated` 三态及三端评估报告字段契约。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Vitest 新增单元测试 100% 覆盖：`.conf`/`.ts`/`.vue` 密钥与绝对路径拦截、孤儿目录检测、内部软链拦截、`assets/shared/scripts/` 脚本安全检查、非空 `dependencies` 拦截、`${CLAUDE_SKILL_DIR}`/`$skill-name` 拦截、`disable-slash-command` 放行、`--strict` 阻断警告以及二进制文件安全跳过。
- **SC-002**: `pnpm check:repo` 在本仓库实测通过（0 文档断链、Spec Kit 20 个受管文件 SHA-256 全部匹配、0 密钥告警），且针对人为构造断链/篡改清单的隔离单测准确失败。
- **SC-003**: 既有 `frontend-init` 与 `fixtures/valid-skill` 在升级后的校验器下通过 `validate --strict`（0 错误 0 警告）。
- **SC-004**: `.github/workflows/ci.yml` 与 `skill-artifact-verify.yml` YAML 语法合法、保持 `permissions: contents: read` 最小只读权限；全仓 Biome、TS、Vitest、build、validate、check:repo 与 `./specifyw integration status` 全部退出码 `0`。

## Assumptions

- `frontend-init` 当前版本（v0.4.0）不含 `dependencies`、不含 `${CLAUDE_SKILL_DIR}`、不含内部软链，因此本 Feature 无需改动 `skills/frontend-init/`（其最小兼容迁移留待 M6 Feature `013`）。
- `pnpm audit --audit-level=high` 在无网沙箱环境无法连接 registry，CI 在线环境可执行；本地无网验证时记录如实状态。
