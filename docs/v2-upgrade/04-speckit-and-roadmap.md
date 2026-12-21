# Spec Kit 三端研发体系、重构路线（v2 里程碑）与实施 Prompt

> **文档状态**：Phase 0 正式研发体系与实施路线设计（待用户评审确认）  
> **设计日期**：2026-12-21  
> **关联决策**：[ADR-0006（拟议）：Spec Kit 三端共存与多 Feature 并行规范](../adr/0006-speckit-three-host-coexistence-and-parallel-features.md)

---

## 1. Spec Kit 现状核查与三端共存方案

### 1.1 当前安装核查（源码级证据）

通过实测 `./specifyw` 与阅读 `.venv-speckit/lib/python3.14/site-packages/specify_cli/integrations/` 源码，核实如下事实：

- **锁定版本**：`specify-cli==1.2.5`（`tools/spec-kit/requirements.txt`），运行于 gitignored `.venv-speckit/`（Python 3.14.3），通过 `./specifyw` 调用。
- **已装集成**：`codex`（默认）+ `claude`，均启用 `--events false`，`multi_install_safe: yes`，`Modified/Missing managed files: 0`。
  - `codex` → `.agents/skills/speckit-<name>/SKILL.md`（正文调用示例使用 `$speckit-<name>`）
  - `claude` → `.claude/skills/speckit-<name>/SKILL.md`（正文调用示例使用 `/speckit-<name>`，并额外注入 `user-invocable: true`、`disable-model-invocation: false`、`argument-hint`）
- **Antigravity (`agy`) 内置支持核实**：
  - `specify-cli 1.2.5` **已内置 `AgyIntegration`（key = `agy`）**；
  - 其安装路径为 `.agents/skills/speckit-<name>/SKILL.md`——**与 `codex` 完全重叠**；
  - 正因目录重叠，`AgyIntegration` 未声明 `multi_install_safe = True`（列表显示 `Multi-install Safe: no`）；
  - 若强行执行 `./specifyw integration install agy --force`，会覆盖 `.agents/skills/speckit-*/SKILL.md` 的内容，导致 `codex.manifest.json` 全部 10 个文件校验和失效（`Modified managed files: 10`）！
- **本会话关键实证**：Google Antigravity 原生自动发现工作区 `.agents/skills/*/SKILL.md`；**在当前会话中，Antigravity 已经自动加载了由 `codex` 集成生成的全部 10 个 `speckit-*` Skills，且无需复制第三份文件！**

### 1.2 三端 Spec Kit 共存方案对比

| 方案 | 做法 | 优点 | 缺点 | 推荐结论 |
| --- | --- | --- | --- | --- |
| **方案 A（推荐）：`codex` + `claude` 双集成 + Antigravity 原生共享 `.agents/skills/`** | 保持 `specify` 中仅安装 `codex` + `claude`；Antigravity 自动发现 `.agents/skills/speckit-*`；在 `AGENTS.md` 与 `tools/spec-kit/README.md` 注明三端调用提示（Codex 用 `$speckit-*`，Claude/Antigravity 用 `/speckit-*` 或直接要求执行对应 Skill） | 零文件冲突、`./specifyw integration status` 100% 绿灯、不产生第三份漂移副本、已在本机 Antigravity 实测可用 | `.agents/skills/speckit-*` 正文示例字符显示为 `$speckit-*`（不影响 Antigravity 理解执行）；若需用 `specify workflow` 无头调用 `agy --print`，需临时切集成 | **推荐采用**（最符合 KISS、零漂移、官方 Manifest 洁净） |
| **方案 B：卸载 `codex` 改用 `agy` + `claude`** | `specify integration uninstall codex && specify integration install agy` | `.agents/skills/speckit-*` 示例变为 `/speckit-*` 且支持 `agy --print` 无头调用 | 丢失 `codex` 官方集成与 `codex exec` 支持，且 `agy` 为 `multi_install_safe=no` | 仅当未来放弃 Codex 或全面转向 `agy` 无头流水线时考虑 |
| **方案 C：强行 `--force` 同时装 `codex` + `claude` + `agy`** | 强制三装 | 无实质收益 | 直接破坏 `codex.manifest.json` 完整性，后续 `upgrade` 必冲突 | **明确禁止** |

### 1.3 `specify-cli` 版本升级评估（`1.2.5` → `1.5.1`）

| 评估维度 | 详情 |
| --- | --- |
| **当前版本** | `specify-cli==1.2.5`（已验证稳定，已内置 `codex`/`claude`/`agy`、支持 `SPECIFY_FEATURE_DIRECTORY` 与 `SPECIFY_FEATURE_NO_PERSIST`） |
| **目标版本** | `specify-cli==1.5.1`（上游最新稳定版） |
| **升级理由** | 获取 v1.3–v1.5 期间对 `SkillsIntegration`、`agy` 无头参数与多集成清单校验的常规修复 |
| **是否阻塞本次重构** | **否**。`1.2.5` 已具备本次重构所需的全部能力（且 `v1.5.1` 中 `agy` 仍为 `multi_install_safe = False`，无法消除 `.agents/skills/` 路径共享这一根本物理事实） |
| **兼容性影响** | 升级后需重新执行 `./specifyw integration upgrade codex` 与 `claude`，可能引起 `.specify/scripts/` 与 `.agents/.claude/skills/speckit-*` 批量 diff |
| **建议决策** | **暂不作为前置阻断项**；建议保持 `1.2.5` 完成本次 M1–M6 重构，或由用户决定是否在独立 `chore(speckit)` 分支单独验证升级 |
| **迁移与回滚方案** | 迁移：独立分支改 `tools/spec-kit/requirements.txt` → 重建 `.venv-speckit` → `./specifyw integration status` 核验。回滚：`git checkout` 还原 `requirements.txt` 与 `.specify/` 并重建 `.venv-speckit` |

### 1.4 标准 Spec Kit 工作流与多 Feature 并行规范

#### 固定阶段流水线（含启用条件）

```mermaid
flowchart LR
  D["需求调研 / 设计文档"] --> C["1. speckit-constitution\n(仅需修宪时单独执行，日常跳过)"]
  C --> S["2. speckit-specify\n(创建 specs/NNN-name/spec.md)"]
  S --> CL["3. speckit-clarify\n(消除关键歧义)"]
  CL --> P["4. speckit-plan\n(plan.md / research / data-model / contracts)"]
  P --> T["5. speckit-tasks\n(可执行依赖有序 tasks.md)"]
  T --> A["6. speckit-analyze\n(跨文档+宪章+三端一致性分析)"]
  A --> IM["7. speckit-implement\n(严格按 tasks.md 实施)"]
  IM --> V["8. 质量验证与阶段总结\n(Tier 1/2/3 如实记录)"]
```

- **`speckit-checklist`**：仅在涉及安全红线（生命周期防删、密钥扫描、多宿主迁移）的 Feature（如 `009`/`010`）中按需启用，生成验收清单。
- **`speckit-converge`**：仅在代码与 `tasks.md` 存在历史差量或需要收口残余未建项时按需启用，不作为每个新 Feature 的必跑步骤。
- **宪章修订原则**：绝不在每个 Feature 都重写宪章；仅在 **M1（Feature `008` 前置或独立小 PR）** 对 `.specify/memory/constitution.md` 执行一次受控 MINOR 修订（`1.0.0 → 1.1.0`），后续 Feature 仅在 `speckit-analyze` 中核验一致性。

#### 解决多 Agent / 多 Worktree 并行 Feature 冲突（解决 AUD-08）

1. **禁止依赖可变全局状态文件**：`.specify/feature.json` 仅代表单人单线的默认上下文；当多 Agent 或多分支并行开发时，调用 Spec Kit 脚本必须显式传环境变量：
   ```bash
   SPECIFY_FEATURE_DIRECTORY=specs/009-multi-host-architecture SPECIFY_FEATURE_NO_PERSIST=1 ...
   ```
   （已在 `.specify/scripts/bash/common.sh:172-178` 源码验证 `1.2.5` 原生支持该环境变量！）
2. **Feature 编号与分支规范**：
   - 目录命名：`specs/<NNN>-<kebab-name>/`，顺序自增，当前已有最大编号为 `007-docker-log-stack`，本次架构升级严格从 **`008`** 起编；
   - 分支命名：`feat/<NNN>-<kebab-name>` 或 `chore/<NNN>-<kebab-name>`；
   - **禁止跨 Feature 篡改历史规格**：已完成 Feature（`002`–`006`）作为历史实施记录封存，体系级现行规范统一在 `docs/` 维护。
3. **Spec Kit 研发边界**：Spec Kit 严格属于本仓库的**研发依赖**，最终用户安装和使用 `skills/<name>/` 绝对不需要安装 Python、uv 或 Spec Kit。

---

## 2. 重构路线与 Feature 拆分（v2 里程碑 M1–M6）

为避免与仓库历史 **Phase 0–5C** 编号混淆，本次架构升级采用独立里程碑编号 **M1–M6**，Feature 编号自 **`008`** 起编。已完整可用的核心能力全部复用，不重复建设。

### 2.1 Feature 依赖关系图

```mermaid
flowchart TD
  M0["Phase 0 (当前已完成)\n现状审计 + 总体架构设计"] --> F008
  F008["M1 · Feature 008\n项目治理、宪章 v1.1.0、\nSpec Kit 三端规范与文档去漂移"] --> F009
  F009["M2 · Feature 009\n多宿主抽象 (src/hosts/) 与\nAntigravity 集成 (含真实宿主实测)"] --> F010
  F010["M3 · Feature 010\n生命周期安全升级 (预检/回滚/项目级/\nSkill 类型模板/doctor 退出码)"] --> F011
  F011["M4 · Feature 011\n质量门禁补强 (全文本扫描/--strict/\nTier 2 自动触发/CI 补齐/Tier 3 协议)"] --> F012
  F011 --> F013
  F012["M5 · Feature 012\n版本管理闭环 (遗留 Changeset 清理/\nversion-sync/发布与分发规范)"] --> F013
  F013["M6 · Feature 013\nfrontend-init 最小兼容迁移、\n三端实测验收与新 Skill (logging) 模板就绪"]
```

### 2.2 里程碑与 Feature 总表

| 里程碑 | Feature 编号与名称 | 解决的审计项 | 核心交付范围 | 依赖 | 关键验收标准 |
| --- | --- | --- | --- | --- | --- |
| **M1 · 治理与工作流** | **`008-repo-governance-and-docs`** | AUD-07, AUD-08 | ① 宪章独立 MINOR 修订（`1.0.0 → 1.1.0`，纳入三端与 `~/.gemini/config/` 保护）；② 更新 `AGENTS.md`、`README.md`、`docs/architecture.md`、`docs/Contributing.md`、`docs/roadmap.md` 消除全部漂移；③ 正式化 `docs/host-compatibility.md` 与 `ADR-0005`/`0006`（转正）；④ 落地三端 Spec Kit 与 `SPECIFY_FEATURE_NO_PERSIST` 规范 | Phase 0 确认 | 零文档-代码矛盾；`AGENTS.md` 准确反映现状；`./specifyw integration status` 保持 `OK`；`pnpm verify` 全绿 |
| **M2 · 多宿主基础架构** | **`009-multi-host-architecture`** | AUD-01, AUD-11 (部分), AUD-13 | ① **前置实测** Antigravity 目录软链 vs `skills.json` 与 `disable-model-invocation`；② 抽出 `src/core/discovery.ts` 与 `src/hosts/`（`codex`/`claude`/`antigravity`/`agents`）；③ 支持 `--target antigravity`、`--all-targets`、`--scope global\|project`、`--project <dir>` 及项目级同路径去重；④ 保持默认目标向后兼容 | `008` | 隔离 `HOME` + 隔离 `projectDir` 测试全覆盖 4 目标；Antigravity 实测结果写入兼容性矩阵；未触碰真实用户目录 |
| **M3 · 生命周期与模板升级** | **`010-lifecycle-safety-and-templates`** | AUD-05, AUD-10 (doctor), AUD-11, AUD-12, AUD-15 | ① 拆分 `src/cli/commands.ts` 至 `src/lifecycle/`；② 安装两阶段预检 + 默认整组拒写 + 失败自动回滚 + 安装前校验 + Windows `junction` 分支；③ `skills:create` 支持 `--kind`、改用 `yaml.stringify()`、移除冗余 `.gitkeep`；④ `doctor` 支持 Antigravity 遮蔽检测与 `--fail-on-issues` 非零退出码；⑤ 更新 `docs/skill-authoring.md`（4 类 Skill 规范） | `009` | 模拟多宿主部分冲突与中途 I/O 失败回滚单测全通过；4 种 `--kind` 创建的骨架零警告通过 `validate --strict` |
| **M4 · 质量保障与 CI 升级** | **`011-quality-gates-and-ci`** | AUD-02, AUD-03, AUD-04, AUD-09, AUD-10 (`--strict`), AUD-13, AUD-14, AUD-17 | ① 校验器升级：全文本文件扫描、孤儿目录检测、内部软链拦截、全目录脚本安全扫描、禁外部运行时 `dependencies`、`--strict` 模式、跨宿主语法漂移警告；② `ci.yml` 增加依赖审计、文档相对链接与 Spec Kit 清单校验；③ `skill-artifact-verify.yml` 增加 `paths` 自动 PR 触发与通用 Tier 2 发现契约；④ 建立 Tier 3 评估协议与报告模板 | `010` | 正/反例夹具覆盖全部新增规则（含 `.conf`/`.ts`/`.vue` 密钥与绝对路径拦截）；`pnpm verify` 含 `--strict` 全绿 |
| **M5 · 版本与分发闭环** | **`012-versioning-and-distribution`** | AUD-06 | ① 清理 `.changeset/` 中已手工发版的 3 份 `frontend-init` 历史 changeset（不触碰 WIP `docker-log-stack`）；② 新增 `src/lifecycle/version-sync.ts` 与 `pnpm skills:version-sync`，串联 `changeset:version`；③ 补全版本升级/回滚/独立分发适配指南 | `011` | 在临时隔离仓测试 `changeset:version` + `version-sync` 同步 `package.json`、`SKILL.md`、`evals.json` 无误且零重复 CHANGELOG |
| **M6 · 存量迁移与新 Skill 就绪** | **`013-frontend-init-compat-and-readiness`** | AUD-16, AUD-17 | ① `frontend-init` 最小化兼容迁移（明确相对 Skill 根目录执行脚本、泛化 `@oryxjs/*` 说明、清理 `.gitkeep`、同步描述），不扩业务范围；② 执行四级跨宿主验证并记录 `frontend-init` 在 Codex / Claude Code / Antigravity 三端实测结果与 Tier 3 评估报告；③ 输出新 Skill 标准开发模板、质量核对表与后续 `logging` Skill 启动准备（不进入 `logging` 正式开发） | `011`, `012` | `frontend-init` 全部原有测试 + Tier 2 三适配器回归通过；`validate --strict` 0 错误 0 警告；三端实测与未验证项如实记录 |

---

## 3. 数据与配置迁移策略 & 回滚方案

### 3.1 迁移策略（零破坏原则）

1. **未提交 WIP 分支处理（`codex/007-docker-log-stack`）**：
   - 在启动 M1（`008`）前，建议用户先决定将 `codex/007-docker-log-stack` 的变更提交并保留在独立分支（或 stash），然后从干净的 `main` 切出 `feat/008-repo-governance-and-docs`，彻底隔离业务 Skill 与基础设施重构。
2. **遗留 Changesets 清理（M5）**：
   - `frontend-init-create-005.md`、`006.md`、`007.md` 所描述的变更均已写入 `skills/frontend-init/CHANGELOG.md`（`0.2.0`/`0.3.0`/`0.4.0`），直接随 `012` 删除该 3 个已生效文件即可，无版本回退风险。
3. **本地全局 Skill 环境迁移**：
   - 所有 CLI 改动严格保持现有 `codex`（`~/.codex/skills/`）、`claude`（`~/.claude/skills/`）、`agents`（`~/.agents/skills/`）路径与无状态归属判定兼容；
   - 开发者已有软链零改动、零重装；如需启用 Antigravity，在 M2/M6 验收后由用户主动执行 `pnpm skills:install frontend-init --target antigravity --dry-run` 确认后再实际安装。
4. **文档迁移**：
   - M1 完成后，将 `docs/v2-upgrade/02-multi-host-compatibility.md` 精炼转正为长期文档 `docs/host-compatibility.md`，更新 `docs/architecture.md`、`docs/roadmap.md`、`docs/Contributing.md`、`AGENTS.md`、`README.md`；保留 `docs/adr/0001–0004` 原文不动，将 `0005–0006` 状态由“拟议”改为“已采纳”。

### 3.2 分级回滚方案

| 变更层面 | 回滚触发条件 | 回滚步骤 | 副作用评估 |
| --- | --- | --- | --- |
| **单个 Feature 代码/CI** | PR 门禁失败、回归测试不通过或引入意外破坏 | 每个 Feature 独立分支与独立 PR 合入 `main`；直接 `git revert <merge-commit>` 并重跑 `pnpm verify` | 零外部状态副作用 |
| **Antigravity 安装方式回退** | 真实 Antigravity 更新后软链失效或 `skills.json` 异常 | 执行 `pnpm skills:uninstall --all --target antigravity`（仅移除受管软链或受管 `inherits` 片段，绝不触碰用户原有 `~/.gemini/config/` 文件） | 无损恢复至安装前状态 |
| **宪章修订回滚** | 治理原则引起意外阻塞 | 独立 PR 回退 `.specify/memory/constitution.md` 至 `1.0.0` | 仅影响规格分析约束，不影响运行时代码 |
| **Spec Kit 升级回滚（若后续升级）** | 新版 `specify-cli` 破坏脚本或集成清单 | `git checkout` 恢复 `tools/spec-kit/requirements.txt`、`.specify/`、`.agents/skills/`、`.claude/skills/` 并重建 `.venv-speckit/` | 隔离虚拟环境可秒级重建 |

---

## 4. 后续各 Feature 可直接执行的 Spec Kit Prompt

> **使用规范**：每个 Feature 必须在干净的独立分支上执行完整 Spec Kit 流水线：  
> `speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement → 验证与总结`。  
> 在 Codex 中使用 `$speckit-*`，在 Claude Code / Antigravity 中使用 `/speckit-*`（或直接指明调用对应 Skill）。

### 4.0 M1 前置：宪章 MINOR 修订 Prompt（仅在确认修宪后执行一次）

```text
请执行 speckit-constitution，对 .specify/memory/constitution.md 进行一次受控的 MINOR 修订（1.0.0 → 1.1.0），不要重写或放宽任何原有核心原则：
1. 将兼容目标从“Codex 与 Claude Code”扩展为“Codex、Claude Code 与 Google Antigravity”，并明确 Antigravity 与 Gemini CLI 区分及全局受保护目录新增 `~/.gemini/config/skills/` 与 `~/.gemini/config/skills.json`。
2. 在原则 II 中明确 `skills/<name>/package.json` 禁止声明非空 `devDependencies` 与未内联的外部运行时 `dependencies`。
3. 在开发工作流中明确 Spec Kit 三端共存策略（`codex` + `claude` 双集成 + Antigravity 原生共享 `.agents/skills/`）及并行 Feature 使用 `SPECIFY_FEATURE_DIRECTORY` + `SPECIFY_FEATURE_NO_PERSIST=1`。
4. 同步更新版本号为 1.1.0、Last Amended 为当日日期，并输出变更摘要与影响分析。
```

---

### 4.1 Feature `008`（M1 · 项目治理、Spec Kit 三端规范与文档去漂移）

```text
请执行 speckit-specify 创建 Feature 008（目录命名建议 specs/008-repo-governance-and-docs），背景与设计依据见 docs/v2-upgrade/01-audit-report.md、02-multi-host-compatibility.md、03-target-architecture-and-standards.md 和 04-speckit-and-roadmap.md。

范围要求：
1. 消除全仓文档漂移：按单一事实来源矩阵更新 AGENTS.md、README.md、docs/architecture.md、docs/Contributing.md、docs/roadmap.md（保留历史 Phase 0-5C 归档并新增 v2 M1-M6 路线）。
2. 将 docs/v2-upgrade/02-multi-host-compatibility.md 转正为长期文档 docs/host-compatibility.md，并将已确认的 ADR-0005、ADR-0006 转为已采纳状态（不改写 ADR-0001..0004）。
3. 更新 tools/spec-kit/README.md，固化三端 Spec Kit 协作规范（codex + claude 双集成 + Antigravity 原生共享 .agents/skills/）及多 Feature 并行防冲突变量（SPECIFY_FEATURE_DIRECTORY、SPECIFY_FEATURE_NO_PERSIST=1）。

严格边界：
- 本 Feature 不修改 src/ 下业务代码、不修改 skills/ 内容、不升级 specify-cli 版本、不触碰未提交的 007-docker-log-stack 资产。
- 完成后请继续按 speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze 推进，并在 analyze 通过后再实施。
```

---

### 4.2 Feature `009`（M2 · 多宿主基础架构与 Antigravity 集成）

```text
请执行 speckit-specify 创建 Feature 009（specs/009-multi-host-architecture），依据 docs/host-compatibility.md、docs/adr/0005-multi-host-adapter-and-antigravity-support.md 与 docs/v2-upgrade/03-target-architecture-and-standards.md。

范围要求：
1. 在编码前包含 Antigravity 真实宿主验证任务（验证 ~/.gemini/config/skills/<name> 目录软链发现与 disable-model-invocation 行为；若目录软链受限则启用受管 skills.json inherits 片段模式）。
2. 建立轻量声明式宿主适配层 src/hosts/（HostAdapter 注册表：codex / claude / antigravity / agents）与统一发现模块 src/core/discovery.ts（消除 commands.ts 与 skill-validator.ts 的重复发现逻辑）。
3. 升级 CLI 目标与作用域解析：支持 --target antigravity、--all-targets、--scope global|project、--project <dir>，对解析到同一物理目录的多宿主目标自动去重（如项目级 codex + antigravity 均映射至 .agents/skills/）。
4. 严格保持默认安装目标与既有 CLI 契约向后兼容，所有测试在临时隔离 HOME 与临时项目目录执行，严禁修改真实全局目录。

完成后按 speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement 推进。
```

---

### 4.3 Feature `010`（M3 · 生命周期安全升级与统一 Skill 类型模板）

```text
请执行 speckit-specify 创建 Feature 010（specs/010-lifecycle-safety-and-templates），依据 docs/v2-upgrade/03-target-architecture-and-standards.md 第 2–4 节与审计项 AUD-05、AUD-10、AUD-11、AUD-12、AUD-15。

范围要求：
1. 将单体 src/cli/commands.ts 拆分为职责清晰的 src/lifecycle/（create / list / install / uninstall / doctor）与薄 src/cli/ 入口，保持既有导出与命令行接口向后兼容。
2. 升级安装安全机制：实现“安装前静态校验（可 --skip-validate）→ 全目标只读预检（默认遇冲突整组中止零写入）→ 事务写入（中途 I/O 失败自动回滚本批次已建链接）”，并在 Windows 平台路径分支使用 junction 类型。
3. 升级 skills:create：支持 4 类 Skill 类型（--kind guidance|audit|scaffold|automation），写入 metadata.kind，使用 yaml.stringify() 生成 agents/openai.yaml，不再生成冗余 .gitkeep 文件。
4. 升级 skills:doctor：增加 Antigravity 优先级遮蔽检测（~/.gemini/config/skills/ 与 ~/.agents/skills/ 同名冲突）与 --fail-on-issues 非零退出码选项。
5. 同步更新 docs/skill-authoring.md 固化 4 类 Skill 编写标准与五层渐进式上下文加载规范。

完成后按完整 Spec Kit 流程推进，并针对高危生命周期路径执行 speckit-checklist。
```

---

### 4.4 Feature `011`（M4 · 质量保障三层门禁与 CI 升级）

```text
请执行 speckit-specify 创建 Feature 011（specs/011-quality-gates-and-ci），依据 docs/v2-upgrade/03-target-architecture-and-standards.md 第 5 节与审计项 AUD-02、AUD-03、AUD-04、AUD-09、AUD-10、AUD-13、AUD-14、AUD-17。

范围要求：
1. 补强 Tier 1 静态校验器：
   - 改为扫描 Skill 内全部非二进制文本文件（消除 .ts/.tsx/.vue/.conf/.alloy/.env 等绝对路径与密钥扫描盲区）；
   - 检出 skills/ 下缺失 SKILL.md 的孤儿目录与 Skill 内越界/外部软链接；
   - 对 Skill 内任意位置的 .mjs/.js/.cjs/.ts 脚本执行自包含与禁 shell: true 检查；
   - 禁止 skills/<name>/package.json 声明未内联外部运行时 dependencies；
   - 实现 skills:validate --strict（warning 转失败）与跨宿主可移植性警告（检测 SKILL.md 正文误用 ${CLAUDE_SKILL_DIR} 或单宿主调用符、支持 Antigravity disable-slash-command 字段校验）。
2. 升级 CI/CD：
   - ci.yml 增加 pnpm audit、docs/ 相对链接检查与 Spec Kit 清单完整性检查；
   - skill-artifact-verify.yml 增加针对 skills/frontend-init/** 的 pull_request 路径自动触发，并建立可扩展的 Tier 2 契约以支持未来脚手架 Skill。
3. 建立 Tier 3 模型行为评估协议与报告模板（evals/ 规范，明确区分用例存在 / Schema 通过 / 三端实测通过）。
4. 补充完整正/反例夹具与 Vitest 单元测试。

完成后按完整 Spec Kit 流程推进。
```

---

### 4.5 Feature `012`（M5 · 版本管理、Changesets 同步与分发规范闭环）

```text
请执行 speckit-specify 创建 Feature 012（specs/012-versioning-and-distribution），依据审计项 AUD-06 与 docs/v2-upgrade/03-target-architecture-and-standards.md 第 5.3 节。

范围要求：
1. 清理 .changeset/ 中已手工发版至 v0.4.0 的 3 份历史遗留文件（frontend-init-create-005.md、frontend-init-enhance-006.md、frontend-init-polish-007.md），绝不改动未合入的 docker-log-stack 相关文件。
2. 实现 src/lifecycle/version-sync.ts 与 pnpm skills:version-sync 命令，将 skills/<name>/package.json 版本自动同步至 SKILL.md metadata.version，并校验/提示 evals/<name>/evals.json 版本一致性；将其串联入 pnpm changeset:version。
3. 在隔离临时仓库中验证完整 Changesets 升版 + 版本同步 + validate --strict 闭环（零重复 CHANGELOG、零版本失步）。
4. 完善 docs/Contributing.md 中的版本发布、回滚与独立分发（软链 / skills.sh / 离线目录）操作指南。

本 Feature 不直接向外部平台发布任何包。完成后按完整 Spec Kit 流程推进。
```

---

### 4.6 Feature `013`（M6 · `frontend-init` 最小兼容迁移、三端实测与新 Skill 准备）

```text
请执行 speckit-specify 创建 Feature 013（specs/013-frontend-init-compat-and-readiness），依据 docs/v2-upgrade/01-audit-report.md 第 5 节与审计项 AUD-16、AUD-17。

范围要求：
1. 对 skills/frontend-init/ 进行最小化兼容性迁移（严禁扩展其前端业务功能）：
   - 在 SKILL.md 中明确所有 scripts/*.mjs 路径相对本 Skill 目录解析；
   - 脱敏泛化 SKILL.md、references/baseline-v1.md 中的 @oryxjs/* 来源仓文本残留；
   - 清理非空目录中冗余的 references/.gitkeep、scripts/.gitkeep、assets/.gitkeep；
   - 对齐 package.json description、agents/openai.yaml short_description 与 SKILL.md description；
   - 在 metadata 中补齐 kind: scaffold。
2. 执行完整回归与四级跨宿主验收：Tier 1（含 --strict）、Tier 2（三套适配器）、以及 Codex / Claude Code / Antigravity 三端实测与 Tier 3 评估报告归档（未执行项严格标待验证）。
3. 输出“新增通用 Skill 标准脚手架操作手册 + 质量核对清单 + 后续 logging Skill 的 Spec Kit 启动 Prompt”（本 Feature 不进入 logging Skill 正式开发）。

完成后按完整 Spec Kit 流程推进。
```
