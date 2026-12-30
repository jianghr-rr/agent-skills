# ADR-0011：Electron 桌面应用与 CLI 共享 Node.js 核心管理引擎架构

- **状态**：已采纳（2026-12-30）
- **关联**：[总体架构](../architecture.md) · [Skill Studio PRD](../skill-studio/PRD.md) · [ADR-0009](0009-library-separation-and-four-layer-storage.md)

## 背景

Skill Studio 需要同时交付面向日常零命令交互的原生桌面应用（macOS 首发 `.app` / `.dmg`）与面向脚本自动化的 CLI（macOS / Linux），并要求两端在相同初始状态下的归属、冲突、依赖与恢复判断 100% 一致、一端变更后另一端即时可见，且退出应用后不留任何后台常驻守护进程。

## 决策

1. **单向依赖拓扑与进程内共享引擎**：
   - 建立 `@skill-studio/shared`（零副作用 ULID、错误码与 Zod 契约）← `@skill-studio/engine`（纯 Node.js `>= 22.13` 领域引擎，零 UI 耦合）← `{ @skill-studio/cli, @skill-studio/desktop }` 单向拓扑；
   - CLI 与 Electron 主进程均在各自 Node.js 进程内直接调用 `@skill-studio/engine`，配合 SQLite WAL 模式与跨进程写互斥文件锁实现双端零分叉与即时状态同步。
2. **安全 Electron 进程隔离与两阶段 IPC 确认契约**：
   - Electron `BrowserWindow` 强制开启 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；
   - 渲染进程（React 19）不直接访问文件系统、数据库或网络，仅通过 `preload` 暴露的 `window.skillStudio` 发送请求，由主进程经 `@skill-studio/shared` Zod Schema 校验后分发至引擎；
   - 所有高影响变更操作统一采用 `plan*`（零副作用预览，产出 `planDigest`）与 `execute*`（核验 `planDigest` 未漂移后执行）两步确认协议；运行期异步检查调度器随应用窗口退出立即销毁，零后台驻留。
3. **外部可观察行为验收边界**：
   - Tier 1 采用 Vitest 在隔离沙箱验证引擎规则与 CLI/IPC 跨入口一致性；
   - 桌面端到端验收采用 Playwright Electron（`_electron.launch`）在注入 `SKILL_STUDIO_HOME_DIR`、`SKILL_STUDIO_APPDATA_DIR` 与 `SKILL_STUDIO_KEYCHAIN_PROVIDER="memory"` 的临时目录中断言用户可观察界面状态与真实文件系统结果，不耦合私有实现细节且对开发者真实个人目录保持零触碰。

## 理由

- 避免 Rust/Tauri 重写双套规则或维护 Node Sidecar 二进制跨进程同步的额外复杂度，最大化复用现有 TypeScript 多宿主与静态校验资产。
- 利用 Node 22+ 原生 `node:sqlite` 免除 `electron-rebuild` 原生 C++ 模块 ABI 重编译负担。
