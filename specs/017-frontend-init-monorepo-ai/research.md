# Research: Monorepo 子应用初始化与模块化增量治理

1. **Workspace 根发现与端口分配**：从 `allowedRoot` 向上最多查 4 层定位含 `pnpm-workspace.yaml` 或 `package.json#workspaces` 的工作区根，扫描 `apps/*` 与 `projects/*` 的 `package.json#scripts.dev` 解析端口（`--port N`/`--port=N`/`-p N` 及 `next dev` 默认 3000、`vite dev` 默认 5173），从 `3000` 起选首个未占用端口。
2. **单应用隔离优先于根写入**：`enhance.mjs` 在多应用 Monorepo 中严守“不碰根配置”铁律，因此 `--modules=ci` 在单应用仓库写入 `.github/workflows/frontend-quality.yml`，在多应用子应用中写入 `<app>/engineering/ci-workflow.yml` 供显式接入，避免越界污染相邻应用。
3. **零外依赖 Env 校验骨架**：`assets/shared/modules/env/src/shared/env.ts` 使用纯 TypeScript 实现公开变量（`NEXT_PUBLIC_*` / `VITE_*`）读取校验，并在浏览器端拒绝访问无公开前缀变量，无需强绑特定校验库即可立即工作。
