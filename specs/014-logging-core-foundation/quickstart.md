# Quickstart Validation Guide: Feature `014-logging-core-foundation`

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

完成 Feature `014` 实施后，按以下顺序执行全部确定性验收检查（严禁触碰开发者真实全局目录）：

---

## 1. 静态校验、版本同步与仓级完整性

```bash
# 1. 格式与 Lint 检查
npx biome check .

# 2. TypeScript 严格类型检查与管理 CLI 构建
npx tsc --noEmit
npx tsc -p tsconfig.build.json

# 3. 严格静态校验（0 错误 0 警告）与版本一致性核查
node dist/cli/main.js list
node dist/cli/main.js validate --strict
node dist/cli/main.js version-sync --check

# 4. 仓级文档断链、Spec Kit 清单 SHA-256 与密钥扫描
node scripts/check-repo-integrity.mjs

# 5. Spec Kit 受管集成核验
./specifyw integration status
```

## 2. 隔离单元测试与三端兼容回归

```bash
# 运行全量 Vitest（含新增 tests/logging-skill-compat.test.ts）
npx vitest run
```

验证 `tests/logging-skill-compat.test.ts` 覆盖：
- `skills:list` 返回 `logging`（`version: "0.1.0"`、`kind: "guidance"`、`invocation: "model-invoked"`）；
- `skills/logging/SKILL.md` 正文 `<= 260` 行；
- `skills/logging/` 内零 `.gitkeep`、零空目录、零外部依赖声明；
- `skills/logging/adapters/registry.json` 结构合法，所有 `verified-contract` 文档存在，所有 `planned` 项标注清晰；
- `evals/logging/evals.json` 包含 `>= 8` 正例、`>= 4` 反例、`>= 4` 边界用例且版本为 `0.1.0`；
- 在临时隔离 `HOME` 与临时项目目录中执行 `--all-targets` 全局安装/卸载与 `--scope project --all-targets` 项目级去重安装/卸载全部成功且无损。

## 3. 诚实质量状态核对

- **Tier 1**：以上命令全部退出码 `0` 后标为通过。
- **Tier 2**：本 Feature 为 `guidance` 纯规范+适配器文档包（无生成物脚本），如实标注“不适用（留待 Feature 015 引入 GLA 模板与 `.mjs` 脚本后接入）”。
- **Tier 3**：`evals/logging/evals.json` 标为 `cases-defined` + `schema-valid`；Codex / Claude Code / Google Antigravity 真实交互触发实测在未实机执行前统一标为 `host-evaluated: 待验证`。
