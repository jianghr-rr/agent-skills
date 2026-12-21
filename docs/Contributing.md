# 协作与开发规范

本规范面向所有在 `agent-skills` 仓库参与研发与维护的贡献者与 AI Agent，配套最高治理原则见 [.specify/memory/constitution.md](../.specify/memory/constitution.md)（v1.1.0）。

## 分支与提交策略

- 推荐从干净的 `main` 切出主题分支（如 `feat/009-multi-host-architecture`、`fix/<name>`、`docs/<name>`、`chore/<name>`），通过 Pull Request 合入。
- 提交说明与 PR 标题遵循 **Conventional Commits**：`<type>[(<scope>)]: <description>`。
- 允许类型：`feat`、`fix`、`docs`、`chore`、`refactor`、`test`、`ci`、`build`、`style`、`perf`。
- 禁止向 `main` 强推或直推（本地 `pre-push` 钩子已强制拦截）；首次初始化空远端 `main` 仅在显式需要时使用 `ALLOW_MAIN_PUSH=1 git push -u origin main`。

## Spec-First 三端研发流程

所有基础设施演进、CLI 改造与新通用 Skill 研发必须按 Spec Kit 工作流推进：

1. **需求调研与设计文档**：先在 `docs/` 明确问题边界、兼容性影响与设计取舍。
2. **Spec Kit 流水线**：依次执行 `speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement`。
   - 仅在需要修订最高工程原则时单独走 `speckit-constitution`，不在每个 Feature 重复修宪。
   - 涉及高危安全路径（如生命周期防误删、多宿主迁移）时按需使用 `speckit-checklist`；仅在核对历史差量时按需使用 `speckit-converge`。
3. **三端调用与并行隔离**：仓库锁定 `specify-cli==1.2.5` 并维护 `codex` + `claude` 双集成，Google Antigravity 原生共享 `.agents/skills/speckit-*`；多 Agent 并行开发不同 Feature 时必须传入 `SPECIFY_FEATURE_DIRECTORY` 与 `SPECIFY_FEATURE_NO_PERSIST=1`，详见 [Spec Kit 使用说明](../tools/spec-kit/README.md)。
4. **阶段验收与诚实报告**：验收结果必须分别列出 Tier 1、Tier 2、Tier 3 与跨宿主实测状态，未执行项严禁标为通过。

## 本地 Git Hooks

提供两套启用方式（二选一）：

### 方式一：Git 内置 `core.hooksPath`（零依赖，推荐）

```bash
chmod +x .githooks/pre-commit .githooks/commit-msg .githooks/pre-push
git config core.hooksPath .githooks
```

### 方式二：Lefthook

```bash
brew install lefthook
lefthook install
```

可选增强：安装 `gitleaks`（`brew install gitleaks`）以启用完整密钥扫描；未安装时 `pre-commit` 会自动降级为内置正则检查并输出警告。

## 日常质量门禁

```bash
pnpm check                       # Biome 格式、Lint 与 import 排序（只读）
pnpm typecheck                   # TypeScript 严格类型检查
pnpm test                        # Vitest 单元测试与隔离环境集成测试
pnpm build                       # 编译管理 CLI 到 dist/
pnpm skills:validate -- --strict # Tier 1 严格静态校验（警告亦阻断）
pnpm check:repo                  # 仓级完整性检查（文档断链、Spec Kit 清单 SHA-256、仓级密钥扫描）
pnpm verify                      # 依次执行 check -> typecheck -> test -> build -> validate --strict -> check:repo
pnpm audit                       # 检查依赖高危安全漏洞（--audit-level=high）
```

> 自动化测试严禁读写用户真实的 `~/.codex/skills/`、`~/.claude/skills/`、`~/.agents/skills/`、`~/.gemini/config/skills/` 或 `~/.gemini/config/skills.json`，必须在临时隔离目录中执行。

## 版本管理、回滚与独立分发（Changesets）

- 每个对外 Skill 位于 `skills/<name>/`，由 `pnpm-workspace.yaml`（`packages: ["skills/*"]`）配合 Changesets 独立管理语义化版本与 `CHANGELOG.md`，以 `skills/<name>/package.json` 的 `version` 为唯一权威版本源。
- **标准升版闭环**：
  1. 变更 Skill 行为时运行 `pnpm changeset` 生成变更单；
  2. 发版时运行 `pnpm changeset:version`：自动消费 `.changeset/*.md`、更新 `package.json` 与 `CHANGELOG.md`，并自动串联执行 `pnpm skills:version-sync` 同步 `SKILL.md` `metadata.version` 与 `evals/<name>/evals.json` 版本；
  3. 运行 `pnpm verify` 确认严格校验与仓级完整性全通过。
  - **严禁手工修改 `package.json` 版本号而将未消费的 `.changeset/*.md` 遗留在仓库中**；日常核查可运行 `pnpm skills:version-sync -- --check`。
- **版本回滚策略**：
  - 软链接安装无隐式数据库或缓存状态，本地回滚只需 `git checkout <commit-or-tag>` 或 `git revert <release-commit>` 后重跑 `pnpm verify` 与 `pnpm skills:doctor` 即可无损恢复。
- **独立分发适配原则（当前不直接对外发布）**：
  - **本地软链接**：`pnpm skills:install <name> --all-targets`（或按需 `--scope project`），`git pull` 即实时同步；
  - **`skills.sh`（`npx skills add`）**：依托扁平自包含 `skills/<name>/` 目录天然兼容；
  - **离线目录 / Release 归档**：直接分发纯净的 `skills/<name>/` 目录（不含仓库根 `evals/` 与管理仓 `node_modules`），脱离本仓库即可独立运行。

## 编写新 Skill 必读

新增或演进通用 Skill 前，请阅读 [Skill 编写规范与质量标准](skill-authoring.md) 与 [多宿主兼容性矩阵](host-compatibility.md)。
