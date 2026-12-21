# Research & Technical Decisions: Feature `016-logging-gla-stack-and-scripts`

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

---

## Decision 1: 零外部依赖的确定性配置与代码解析策略（3 个 `.mjs` 脚本）

- **Decision**: 3 个 `.mjs` 脚本（`audit-project.mjs`、`validate-log-sample.mjs`、`validate-stack-config.mjs`）100% 仅使用 Node.js 内置模块（`node:fs`、`node:path`、`node:url`、`node:process`、`node:readline`），通过结构化缩进区块解析（针对 Compose/Loki YAML）+ 词法/行扫描（针对 Alloy HCL、源码与 NDJSON）完成精确校验，不引入第三方 npm 包。
- **Rationale**: 本仓宪章 II 与 `src/validators/skill-validator.ts` 强制禁止 `skills/<name>/scripts/` 引用任何未内联的外部 npm 包。采用轻量、确定性的原生解析器既能 100% 脱离 `node_modules` 独立运行，又易于在 Vitest 中覆盖全部边界（注释行忽略、服务区块归属识别、端口与卷区块精准定位）。
- **Alternatives considered**: 构建期打包 `yaml` npm 依赖进 `.mjs`；增加构建流水线复杂度且不利于用户直接审阅脚本源码，不符合 KISS。

## Decision 2: 独立 Tier 2 CI 工作流（`.github/workflows/logging-artifact-verify.yml`）

- **Decision**: 新建独立的 `.github/workflows/logging-artifact-verify.yml`（`permissions: contents: read`），仅监听 `skills/logging/**` 与工作流自身路径（另支持 `workflow_dispatch`），不合并到现有 `skill-artifact-verify.yml` 的 `on.pull_request.paths` 中。
- **Rationale**: `skill-artifact-verify.yml` 当前的 `verify-adapter` 矩阵执行 3 套 `frontend-init` 上游安装与构建；若把 `skills/logging/**` 加进同一文件的 `paths`，每次改 `logging` 都会无谓触发 3 份前端构建。独立工作流职责清晰、执行快且零相互干扰。
- **Alternatives considered**: 在 `skill-artifact-verify.yml` 引入 `dorny/paths-filter` 第三方 Action；引入额外第三方 Action 供应链依赖，违背最小权限与克制原则。

## Decision 3: `validate-log-sample.mjs` 的零原文回显安全设计

- **Decision**: 当 `validate-log-sample.mjs` 检测到疑似敏感信息（敏感键名、URL 内嵌凭据、Bearer/Basic、密钥前缀、控制字符）时，违规条目仅记录 `{ line, rule, field, reason }`，**严禁将命中的原始字段值或整行日志文本写入输出 JSON**。
- **Rationale**: 防止校验脚本输出本身成为敏感信息的二次泄露载体（尤其当输出被粘贴进 CI 日志、工单或 AI 对话上下文时）。
- **Alternatives considered**: 截断显示前 8 个字符；仍可能暴露令牌前缀或密码局部信息，安全起见彻底禁止回显。

## Decision 4: `assets/gla-stack/` 中性化与多架构镜像摘要锁定

- **Decision**: 所有模板统一使用中性命名（项目名 `${COMPOSE_PROJECT_NAME:-app-logs}`、目标服务 `${SERVICE_NAME:-app-web}`、数据源 UID `app-loki`、反代域名占位 `logs.example.com`），镜像固定 2026-12-21 已核验的多架构（`linux/amd64` + `linux/arm64`）官方版本与 SHA-256 摘要，并配套说明如何用 `docker buildx imagetools inspect` 在升级时刷新摘要。
- **Rationale**: 满足 `LG14` 供应链路可复现性，杜绝 `:latest` 漂移与特定业务名残留。
- **Alternatives considered**: 仅写镜像 tag 不写 digest；易受 tag 重推导致环境不一致。
