# Quickstart Validation Guide: Feature `015-frontend-init-audit-nextjs`

**Feature**: `015-frontend-init-audit-nextjs` | **Target Skill Version**: `0.5.0`

## 1. 前置条件

- Node.js `>= 22.13`
- `pnpm`（按根 `package.json` 锁定版本）
- 所有验证均在临时隔离目录（`os.tmpdir()`）执行，绝不修改真实全局 Skill 目录或仓外业务项目。

## 2. 端到端验证命令

```bash
# 1. 运行 frontend-init 专项测试（创建、Next.js 适配器、只读审计、反例检测、差异化增量补齐、三端兼容）
pnpm vitest run tests/frontend-init.test.ts tests/frontend-init-enhance.test.ts tests/frontend-init-compat.test.ts

# 2. 运行仓库全量验证门禁（Biome -> tsc -> 全量 Vitest -> build -> validate --strict -> check:repo）
pnpm verify

# 3. 核验三处版本号同步（package.json / SKILL.md / evals.json == 0.5.0）
pnpm skills:version-sync -- --check

# 4. 核验 Spec Kit 受管集成完整性
./specifyw integration status
```

## 3. 预期结果

1. 全部 Vitest 用例通过，零跳过、零失败，且覆盖：
   - Next.js App Router、TanStack Start、Vue SPA、Nuxt 的准确 `framework` / `preset` / `runtime` 分类；
   - `.eslintrc.cjs`、`.prettierrc.js`、Oxlint/Oxfmt/Ultracite、Knip、Lefthook/Husky 识别无误报；
   - 5 类反例诊断全命中 + 注释内 `ignoreBuildErrors` 防误报 + 环境变量值严格脱敏；
   - `--adapter=react-nextjs` 计划/离线创建/幂等重跑/冲突拒写/脱离 Skill 运行 G02 与 G06（`.next/static --ssr-client`）；
   - `enhance.mjs` 对 Next.js 与 TanStack Start 写入各自正确的 `check:dist` 命令且相邻应用零变更。
2. `pnpm verify`、`pnpm skills:version-sync -- --check`、`./specifyw integration status` 全部退出码 `0`。
3. Tier 2（真实联网调用 `create-next-app`）与 Tier 3（真实三端宿主触发）在 `evals/frontend-init/reports/0.5.0-readiness.md` 中诚实标注待验证状态。
