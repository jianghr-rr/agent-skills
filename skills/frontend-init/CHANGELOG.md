# Changelog

## 0.7.0

### Minor Changes

- 新增 Monorepo 子应用初始化模式（`plan.mjs` / `create.mjs` `--workspace` 与可选 `--port=<n>`）：自动定位工作区根、扫描同仓已有应用端口并分配无冲突 `dev` 端口、清理子目录独立锁文件与嵌套 `.git`、移除子包冲突 `packageManager`、检测浮动 `"latest"` 依赖并输出工作区根级 `nextSteps`。
- 升级受控增量补齐 `scripts/enhance.mjs` 支持模块化按需补齐（`--modules=core,agents,ci,hooks,env`，默认 `core` 向后兼容）：新增 `assets/shared/modules/` 模板，严格保持单应用隔离、非法模块拒写、冲突中止与幂等重跑。
- 新增 2026 现代工程实战参考文档 `references/modern-patterns-v1.md`（真值上移、SSR 暗色防 FOUC、有意分叉、测试分层、容器多阶段构建与健康检查不耦合 DB、AI-Native 协作就绪度）。

## 0.6.0

### Minor Changes

- 升级 G02 独立架构边界检查脚本 `assets/shared/scripts/check-boundaries.mjs`：合并解析 `package.json#imports`（如 `#/*`）与 `tsconfig.json#paths`；支持可选反 barrel 模式（`boundaries.entryMode: "direct"` 保护 tree-shaking 且继续强制禁止跨 feature 导入）；支持无 `src/` 根目录布局、`boundaries.layerAliases` 与 `boundaries.serverEntryPatterns`（允许 `app/api/` 服务端路由处理器合法调用 `server/*`）。
- 升级 G06 独立产物预算脚本 `assets/shared/scripts/check-dist.mjs`：新增 `--route-manifest=<path>` 按祖先链 `preloads` 并集逐叶子路由计算首屏 JS/CSS gzip 与最大单 chunk 体积；新增 `--write-baseline`、`--ratchet` 与 `--baseline=<path>` 体积防劣化棘轮，拦截超容差膨胀、最大 chunk 回退与未登记新叶子路由。
- 同步扩展默认策略模板 `assets/shared/engineering/policy.json`、门禁参考规范、评估用例与隔离测试套件。

## 0.5.0

### Minor Changes

- 新增 Next.js App Router 适配器 `adapters/react-nextjs/` 及显式 `--adapter=<id>` 选择参数（`plan.mjs` / `create.mjs`），保持既定 `react + web → react-start` 默认向后兼容并输出 `alternativeAdapters`；交付中性 API 契约、`/api/health`、`/api/info`、`/api/v1/ping`、渲染异常恢复、404 与 `src/server/env.ts` 安全边界。
- 深度升级只读审计脚本 `scripts/audit.mjs`：准确识别 Next.js（`runtime: "nextjs"`, `preset: "web"`）与 Nuxt，不再将 Next.js 误判为静态 SPA；全面探测传统与现代工具链（`.eslintrc.cjs`、`.prettierrc.js`、`eslint.config.ts`、Oxlint、Oxfmt、Ultracite、Knip、Lefthook、Husky、`.githooks`、`simple-git-hooks`）；零执行检出 5 类工程反例（Next.js 构建忽略类型/Lint、子包 `packageManager` 漂移、`"latest"`/`"*"` 浮动依赖、占位失败测试脚本、服务端 `.env.example` 缺失与公开前缀敏感键名脱敏告警）。
- 升级增量补齐脚本 `scripts/enhance.mjs`：按目标应用 `runtime` 精准写入对应 `check:dist` 命令（Next.js 指向 `.next/static --ssr-client`，TanStack Start 指向 `dist/client --ssr-client`，静态 SPA 保持默认 `dist`）。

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
