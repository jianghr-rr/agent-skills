# Research & Architectural Decisions: Feature `014-logging-core-foundation`

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md) | **Phase 0 Design Package**: [docs/logging/README.md](../../docs/logging/README.md)

所有技术选型与架构问题已在 Phase 0 调研并经用户显式确认，本文件记录进入 Feature `014` 实施所需的关键技术决策与约束校验结论。

---

## Decision 1: 骨架生成与 `metadata.kind: guidance`

- **Decision**: 使用 `guidance` 类型（`metadata.kind: guidance`），保持 `model-invoked`（不设 `disable-model-invocation: true` 与 `allow_implicit_invocation: false`），并在 `SKILL.md` 顶部以三层权限护栏约束变更与运维模式。
- **Rationale**: `logging` 需要覆盖 20 类高频自然语言诉求（“怎么查日志”“帮我审计日志”“2C4G 怎么部署”等）；若设为 `user-invoked` 会丧失自动触发体验。同时 `docs/skill-authoring.md` 已将 `logging` 作为 `guidance` 的标准代表，后续 Feature `015` 增加只读校验 `.mjs` 脚本亦无需更改调用模式。
- **Alternatives considered**: 拆分为 `logging`（guidance）+ `logging-platform`（automation/user-invoked），因 `skill-validator.ts` 禁止跨 Skill 引用文件会导致核心规范重复漂移且破坏跨层排障触发而否决（详见 ADR-0007）。

## Decision 2: `SKILL.md` 篇幅与五层渐进式防断链边界

- **Decision**: `skills/logging/SKILL.md` 正文严格控制在 `≤ 260` 行；仅引用 Feature `014` 内真实交付的 6 份 `references/*.md` 与 `adapters/registry.json` / `adapters/languages/nodejs-typescript.md`，绝不提前写入指向 Feature `015` 文件（`assets/gla-stack/`、`scripts/*.mjs`、`references/analytics-alerting.md`）的 Markdown 相对链接。
- **Rationale**: `src/validators/skill-validator.ts` 的 `link-exists` 规则会对 `SKILL.md` 与所有 `references/*.md` 中剥离代码块后的本地相对链接执行严格存在性校验。在 `014` 中通过 `adapters/registry.json` 将 `grafana-alloy`、`grafana-loki`、`docker-compose` 等诚实标记为 `planned`（并给出核心通用指导），既保证 `014` 独立可校验通过，又确保 `015` 升级时平滑切换为 `verified-contract`。
- **Alternatives considered**: 创建空占位文件或空目录；违背仓库禁 `.gitkeep` 与零占位原则而否决。

## Decision 3: 密钥扫描器与脱敏文档示例兼容性

- **Decision**: 在 `security-privacy.md`、`nodejs-typescript.md` 与 `evals.json` 中描述凭据脱敏模式时，采用抽象正则或短占位形式（如 `sk-<redacted>`、`ghp_<redacted>`、`AKIA<16chars>`、避免完整 `-----BEGIN ... PRIVATE KEY-----` 字面头），绝不写入触发 `SECRET_PATTERNS` 的长字面串。
- **Rationale**: `skill-validator.ts` 与 `check-repo-integrity.mjs` 对全部非二进制文本文件扫描私钥块、`AKIA[0-9A-Z]{16}`、`gh[pousr]_[A-Za-z0-9_]{36,}`、`sk-[A-Za-z0-9_-]{20,}`，违规将直接阻断 CI。
- **Alternatives considered**: 修改校验器加白名单；属于削弱安全门禁，严格禁止。

## Decision 4: 官方标准与版本基线锁定（2026-12-21）

- **Decision**:
  - OpenTelemetry Logs Data Model & Semantic Conventions（`service.name`、`deployment.environment.name`、`service.version`、`trace_id`、`span_id`）+ W3C Trace Context（`traceparent`）作为跨栈语义锚点；
  - 明确 **Grafana Promtail 已于 2026-03-02 正式 EOL**，禁止作为新项目默认采集器，推荐 **Grafana Alloy v1.x** 及 `alloy convert` 迁移；
  - Loki 3.x 明确以 **TSDB + Schema v13 + `index.period: 24h`** 为基线，明确 Compactor 异步保留与 Structured Metadata 启用前提；
  - Node.js / TypeScript 适配器以 **Pino + `node:async_hooks` `AsyncLocalStorage`** 为新项目默认首选，同时提供 **Winston** 存量兼容策略，落实“尊重已有工程、不强行换库”。
- **Alternatives considered**: 强制所有项目统一改写为 OTel SDK 或强制从 Winston 迁移至 Pino；违背“渐进式采用与尊重已有工程”原则而否决。
