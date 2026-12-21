# Changelog

## 0.4.0

### Minor Changes

- `react-vite` 与 `vue-vite` 生成项目直连根入口（`src/App.tsx` / `src/App.vue`）：开箱包含项目名、明暗主题切换（含存储不可用回退）、`/` 首页本地示例（加载/异常/重试/竞态保护）、未知路径 404 返回首页与渲染异常恢复（React `ErrorBoundary` / Vue `onErrorCaptured`）。
- 新增框架无关的本地隐私安全观测模块 `assets/shared/src/shared/observability.ts`（剥离查询串与动态 ID，仅记录脱敏事件与当次访问随机标识）。
- 增强 `check-dist.mjs` 支持 `--ssr-client` 模式，完整覆盖 `react-start` `dist/client/` 首屏预算、公开 `.map` 阻断、敏感哨兵扫描与 SHA-256 制品清单。

## 0.3.0

### Minor Changes

- 新增 `006` 只读审计脚本 `scripts/audit.mjs`（支持 React/Vue 直接依赖交叉识别、多应用继承探测、冲突锁文件诊断、以及按指纹区分 `new`/`legacy`/`fixed` 的基线对比）。
- 新增 `006` 受控增量脚本 `scripts/enhance.mjs`（仅在显式选定应用内补充缺失文件与缺失 `package.json` script 键，整组冲突保护、幂等重跑、相邻应用与根配置零波及）。
- 新增可选全栈扩展检查清单 `references/fullstack-checklist.md`（F01 认证会话保护 / F02 存储与显式迁移隔离）。
- 增强 `assets/shared/scripts/check-dist.mjs` 支持 `--dist-dir=<dir>` 兼容 SSR 客户端目录（如 `dist/client`）。

## 0.2.0

### Minor Changes

- 新增 `005` 双框架工程创建脚本（`scripts/plan.mjs`、`scripts/create.mjs`）及三套适配器契约（`react-vite`、`vue-vite`、`react-start`）。
- 新增可脱离 Skill 独立运行的工程门禁脚本：`assets/shared/scripts/check-boundaries.mjs`（G02）、`check-dist.mjs`（G06）与 `release-rehearse.mjs`（G08–G10）。
- 更新 `SKILL.md` 说明创建工作流并保持 `006` 存量审计/增量能力边界诚实标注。

## 0.1.0

### Minor Changes

- 定版 `004` 跨框架工程标准（W01–W08）、十大门禁（G01–G10）、证据规范与 24 项对照样例。
