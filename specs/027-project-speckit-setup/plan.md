# Implementation Plan: 业务项目 Spec Kit 状态检查与一键配置（027-project-speckit-setup）

**Branch**: `027-project-speckit-setup` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

## Summary

新增项目级 Spec Kit 服务（`packages/engine/src/external/project-speckit-service.ts`），提供只读状态检测、带 `planDigest` 的命令预览计划生成与受控安全执行，通过 3 个新 IPC 通道（`project:inspectSpecKit`、`project:planSpecKitSetup`、`project:executeSpecKitSetup`）接入桌面端「应用工具 → 常用业务项目列表」，支持一键为任意已登记业务项目初始化 `.specify/`、`codex`（Codex + Antigravity 共享）与可选 `claude` 集成。

## Constitution Check

- **原则 I（工具隔离）**：✅ 严格在目标项目目录内操作，不写入全局技能目录或个人技能库。
- **原则 III（三端共存）**：✅ 使用 `codex`（共享 `.agents/skills/speckit-*`）+ 可选 `claude` 集成，严禁 `integration install agy --force`。
- **原则 IV（显式确认 & 命令安全）**：✅ 先 `plan` 展示完整命令并校验 `planDigest`，再通过 `execFileSafe` 参数数组（`shell: false`）执行；禁止作用于 `HOME`、`/` 或技能库目录。

## Source Files

```text
packages/shared/src/
├── ipc-channels.ts                          # 新增 project:inspectSpecKit / planSpecKitSetup / executeSpecKitSetup
└── schemas/ipc-and-cli.ts                   # 新增对应 Zod 请求校验 Schema

packages/engine/src/
├── external/project-speckit-service.ts      # 新增只读检测、预览计划与受控执行服务
└── index.ts                                 # 导出新服务

apps/desktop/src/
├── main/ipc/us2-source-enable-handlers.ts   # 注册 3 个 project Spec Kit IPC 处理器
└── renderer/views/AgentsView.tsx            # 项目列表状态徽章 + 「配置 Spec Kit...」预览确认弹窗

tests/studio-engine/
└── project-speckit-setup.test.ts            # 隔离沙箱单元测试（状态检测、边界拦截、计划与受控执行）
```
