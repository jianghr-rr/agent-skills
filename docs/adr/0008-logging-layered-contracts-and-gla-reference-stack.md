# ADR-0008：日志核心规范与适配器解耦及 Grafana + Loki + Alloy 非强制参考架构

- **状态**：已采纳（2026-12-21 · 随 Feature `014-logging-core-foundation` 生效）
- **关联**：[ADR-0007](0007-logging-single-skill-and-progressive-architecture.md) · [日志工程核心标准](../logging/02-logging-standards.md) · [选型与适配器](../logging/04-selection-and-adapters.md) · [Grafana + Loki + Alloy 参考架构](../logging/05-reference-stack-gla.md)

## 背景

日志工程涉及多编程语言、多日志框架、多采集器、多存储引擎与多部署平台。若将通用规范与特定技术实现混写，会导致以下问题：

1. 将单一项目的日志库（如 Pino）或平台栈（如 Loki）错误固化为所有项目的强制依赖，违背“通用性”和“尊重已有工程”原则。
2. 行业工具生命周期持续演进（例如 Grafana Promtail 已于 2026-03-02 正式 EOL，Loki 3.x 已转向 TSDB v13 与 Structured Metadata，OpenTelemetry Logs 与 W3C Trace Context 已成开放事实标准），缺乏分层解耦会导致知识快速过期且难以增量维护。
3. 一次性实现全部语言与存储适配器会导致首版范围失控、未经验证的模板泛滥，违背 YAGNI 与基于证据原则。

## 决策

1. **核心规范层与四维适配器层彻底解耦**：
   - `references/` 仅承载技术栈无关的“七纵两横”通用标准（L1–L7 + 安全隐私/证据验收横切支柱）、M0–M5 成熟度模型、LG01–LG15 质量门禁与选型矩阵；
   - `adapters/` 通过声明式 `adapters/registry.json` 管理 **语言（languages）、采集器（collectors）、存储（storage）、平台（platforms）** 四维适配器，显式标记 `verified-contract` 或 `planned` 状态，不创建空目录。
2. **以开放标准为跨栈公共语言**：
   - 字段与上下文模型与 **OpenTelemetry Logs Data Model / Semantic Conventions** 及 **W3C Trace Context（`traceparent`）** 保持语义对齐，同时尊重存量项目既有字段命名（如 Pino `time`/`traceId`），不做无意义的破坏性重命名；
   - 明确区分普通应用日志与合规审计日志，以及日志指标与专用 Metrics 系统的边界。
3. **确立 Grafana + Loki + Alloy 为首套完整非强制参考实现，正式禁用 Promtail 作为新项目默认项**：
   - 首版闭环（Feature `014`–`015`）优先交付 P0 适配器（Node.js/TS + Grafana Alloy + Local/Loki 3.x TSDB v13 + Docker Compose 与可选 Nginx/Caddy/宝塔反代）及配套离线校验脚本；
   - 明确要求通过选型决策树按项目规模与现状选栈（已有 ES/云日志则尊重现状，小型项目优先 M1/M2 本地轮转 + `jq`，绝不默认强推 GLA 栈）；
   - 新项目禁止默认选用已 EOL 的 Promtail，仅在存量迁移时提供 `alloy convert` 指引。

## 理由

- 核心规范稳定演进，技术实现按优先级分批扩展（P0 → P1 Python/Go/Java/Fluent Bit/OTel/K8s → P2 ES/ClickHouse/Cloud/.NET/PHP/Rust/前端），避免首版过度设计与未经核验的“纸面模板”。
- 对齐 OTel 与 W3C Trace Context 让项目在 M2 阶段即可低成本获得规范关联能力，未来按需接入完整分布式追踪时零破坏平滑升级。
- 明确标注 Docker Socket Proxy 的最小权限边界（仅适用于可信主机，非多租户隔离）与 Loki 保留期异步特性，避免将单机方案误用于不可信多租户生产环境。

## 影响与约束

- 后续新增任何语言、采集器、存储或平台适配器必须满足 `04-selection-and-adapters.md` 定义的适配器必含契约条款并更新 `adapters/registry.json`。
- 涉及 `assets/gla-stack/` 的每次配置变更须通过 `scripts/validate-stack-config.mjs`（Tier 1）与隔离模板验证（Tier 2）。
