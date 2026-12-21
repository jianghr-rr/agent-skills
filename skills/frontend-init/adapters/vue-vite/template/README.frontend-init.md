# __APP_NAME__（Vue + Vite SPA）

本项目由 `frontend-init`（`vue-vite` 适配器）按跨框架工程基线（W01–W08 / G01–G10）生成，使用 `vue-tsc` 进行 `.vue` 模板类型检查，移除 Skill 后仍可独立运行。

## 常用命令

- `pnpm install --frozen-lockfile`：按锁文件干净安装
- `pnpm dev`：本地开发服务器
- `pnpm check:boundaries`：运行 G02 架构边界与循环依赖检查（覆盖 `.vue` `<script>` 块）
- `pnpm build && pnpm check:dist`：生产构建并校验 G06 首屏预算与 SHA-256 制品清单
- `pnpm release:rehearse --artifact-a=<dirA> --artifact-b=<dirB> --active=<symlink>`：本地 A → B → A 回滚演练
