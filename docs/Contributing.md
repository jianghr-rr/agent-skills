# 协作与开发规范

## 分支与提交策略

- 推荐从 `main` 切出主题分支（如 `feat/<name>`、`fix/<name>`、`docs/<name>`、`chore/<name>`），通过 Pull Request 合入。
- 提交说明与 PR 标题遵循 **Conventional Commits**：`<type>[(<scope>)]: <description>`。
- 允许类型：`feat`、`fix`、`docs`、`chore`、`refactor`、`test`、`ci`、`build`、`style`、`perf`。
- 禁止向 `main` 强推；首次初始化空远端 `main` 可使用 `ALLOW_MAIN_PUSH=1 git push -u origin main`。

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
pnpm check       # Biome 格式、Lint 与 import 排序（只读）
pnpm typecheck   # TypeScript 严格类型检查
pnpm test        # Vitest 单元测试与隔离集成测试
pnpm verify      # 依次执行 check -> typecheck -> test
```

Phase 2/3 完成后，`pnpm skills:validate` 与 GitHub Actions CI 将纳入完整门禁。

## 版本管理（Changesets）

- 每个对外 Skill 位于 `skills/<name>/`，由 `pnpm-workspace.yaml` 独立管理版本。
- 变更 Skill 行为时运行 `pnpm changeset` 记录语义化版本变更，发布前运行 `pnpm changeset:version`。
- Phase 3 将补充 `SKILL.md` 的 `metadata.version` 与 `package.json` 版本同步检查。
