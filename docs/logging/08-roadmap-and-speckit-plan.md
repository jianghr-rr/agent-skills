# 08 · 实施路线、版本规划与 Spec Kit Feature 划分

> **关联文档**：[设计包总览](README.md) · [仓库实施路线](../roadmap.md) · [新增 Skill 手册](../new-skill-playbook.md) · [Spec Kit 使用说明](../../tools/spec-kit/README.md)

---

## 1. 与历史分支及仓库编号的衔接

1. **Feature 编号策略**：仓库 `specs/` 已完成至 `013-frontend-init-compat-and-readiness`（并保留 `007` 给历史原型分支 `codex/007-docker-log-stack`）。本 `logging` Skill 的正式 Feature 编号自 **`014`** 起顺延。
   > **实施期编号顺延注记（2026-12-21）**：因并行工作区占用了 `015-frontend-init-audit-nextjs`，下文中原规划的 `015`（GLA 参考栈 + 脚本）、`016`（多语言 + K8s）、`017`（异构存储）在实际实施中依次顺延为 **`016`**、**`017`**、**`018`**（以 [docs/roadmap.md](../roadmap.md) 为最新状态单一来源）。
2. **对历史分支 `codex/007-docker-log-stack` 的处置建议**：
   - 该分支是 v2 架构升级前的早期窄域原型，硬绑定单机 Docker + Grafana/Loki/Alloy + 宝塔反代，缺少多语言规范、成熟度模型、选型矩阵、质量门禁与只读校验脚本。
   - 建议将其经实践验证的优质模板细节（如 `socket-proxy` 白名单、`keepequal` 容器匹配、Loki v13 Compactor、反代注意事项）吸收并去业务化合入本 `logging` Skill 的 `assets/gla-stack/` 与 `assets/proxy/`，待 `015` 落地后即可归档或清理 `codex/007-docker-log-stack`，避免两个高度重叠的日志 Skill 并存造成触发竞争。

---

## 2. 分阶段实施路线（MVP → v0.5）

严禁一次性实施全部能力。遵循 **Spec-First（`speckit-specify → clarify → plan → tasks → analyze → implement`）** 分 4 个独立 Feature 渐进交付，每个版本均独立可安装、可校验、可使用：

```mermaid
flowchart LR
    P0["Phase 0（当前）<br/>调研 + 8 份设计文档 + 2 份 ADR<br/>待用户确认"]
    F14["Feature 014 · v0.1.0（MVP 核心）<br/>SKILL.md + 核心规范/安全/门禁/选型<br/>+ 9 大模式剧本 + Node.js/TS 适配器<br/>+ evals.json 基线"]
    F15["Feature 015 · v0.2.0（GLA 参考栈 + 确定性脚本）<br/>GLA 完整模板 + 反代模板 + 查询库<br/>+ Alloy/Loki/Compose 适配器<br/>+ 3 个只读校验 .mjs + Tier 2 验证"]
    F16["Feature 016 · v0.3.0（多语言 + K8s）<br/>Python / Go / Java 适配器<br/>+ Fluent Bit / OTel Collector<br/>+ Kubernetes & 多主机采集"]
    F17["Feature 017 · v0.4.0+（全生态与规模化）<br/>ES/OpenSearch / ClickHouse / 云日志<br/>+ .NET / PHP / Rust / 浏览器受控上报<br/>+ systemd/journald"]

    P0 --> F14 --> F15 --> F16 --> F17
```

### 各 Feature 交付范围与验收标准

| Feature & 目标版本 | 核心交付物 | 前置依赖 | 可核验验收标准 |
| --- | --- | --- | --- |
| **Feature `014-logging-core-foundation`**<br/>（`v0.1.0` · MVP 核心） | - 通过 `pnpm skills:create logging --kind guidance` 初始化骨架<br/>- `skills/logging/SKILL.md`（≤ 260 行，9 模式路由 + 三层权限护栏）<br/>- `references/core-standards.md`、`security-privacy.md`、`maturity-and-gates.md`、`selection-matrix.md`、`workflows-readonly.md`、`workflows-delivery.md`<br/>- `adapters/registry.json` + P0 语言适配器 `adapters/languages/nodejs-typescript.md`<br/>- `evals/logging/evals.json`（覆盖核心正/反/边界用例） | Phase 0 设计确认 | - `pnpm verify`（含 `validate --strict`、`check:repo`）全绿<br/>- `pnpm skills:version-sync -- --check` 通过<br/>- 零空目录、零 `.gitkeep`、零业务私有信息、零单宿主语法<br/>- 能独立完成只读 `inspect`、`audit`、`design`、`diagnose` 及 Node.js/TS `init`/`enhance` 指导 |
| **Feature `015-logging-gla-stack-and-scripts`**<br/>（`v0.2.0` · 参考栈与确定性验证） | - `references/analytics-alerting.md`<br/>- P0 平台/采集/存储适配器：`adapters/collectors/grafana-alloy.md`、`storage/local-and-loki.md`、`platforms/docker-compose-and-proxy.md`<br/>- `assets/gla-stack/`（Compose、`.env.example`、Alloy、Loki、Grafana Provisioning & 看板）、`assets/proxy/`（Nginx/Caddy/宝塔可选）、`assets/queries/`（jq/LogQL）<br/>- 3 个自包含只读校验脚本：`scripts/audit-project.mjs`、`validate-log-sample.mjs`、`validate-stack-config.mjs` + Vitest 隔离单测<br/>- Tier 2 隔离验证接入 `.github/workflows/skill-artifact-verify.yml`（针对 `skills/logging/**` 路径） | Feature `014` | - Vitest 覆盖 3 个 `.mjs` 脚本正/反/边界用例全绿<br/>- 离线 + 隔离环境验证 `assets/gla-stack/` 满足 `LG09`–`LG15` 静态契约（有 Docker 时附加 `compose config`、`alloy validate`、`loki -verify-config` 实测）<br/>- 脱离本仓 `node_modules` 可独立运行 3 个脚本<br/>- 在至少一个真实宿主完成 Tier 3 首轮评估并归档报告（其余宿主标“待验证”） |
| **Feature `016-logging-polyglot-and-k8s`**<br/>（`v0.3.0` · 多语言与 K8s） | - P1 语言适配器：`python.md`、`go.md`、`java-spring.md`<br/>- P1 采集与平台适配器：`fluent-bit-and-otel.md`、`kubernetes-and-multihost.md`<br/>- `audit-project.mjs` 扩展识别 Python/Go/Java 日志库与 K8s DaemonSet 清单<br/>- 补充对应 `evals/logging/evals.json` 用例 | Feature `015` | - `registry.json` 状态同步升级为 `verified-contract`<br/>- `audit-project.mjs` 新增多语言夹具单测全绿<br/>- `pnpm verify` 全绿 |
| **Feature `017-logging-enterprise-backends`**<br/>（`v0.4.0` · 异构存储与全栈扩展） | - P2 存储适配器：`es-clickhouse-cloud.md`（ES/OpenSearch、ClickHouse、云托管日志）<br/>- P2 语言与平台适配器：`.NET`、`PHP`、`Rust`、`browser-frontend`、`linux-systemd`<br/>- 规模化采样/限流/多租户与合规审计分离专项手册 | Feature `016` | - 所有已交付适配器通过契约审查、零业务私有残留、`pnpm verify` 全绿<br/>- 更新三端 Tier 3 评估报告 |

---

## 3. Spec Kit 执行与治理约定

1. **宪章核对（无需修宪）**：本设计完全符合 [.specify/memory/constitution.md](../../.specify/memory/constitution.md)（v1.1.0）全部六大原则，Phase 1 进入 `014` 时仅核对宪章一致性，无需修订宪章版本。
2. **并行安全**：如有多 Feature 并行，调用 `.specify/scripts/bash/*.sh` 必须显式传入 `SPECIFY_FEATURE_DIRECTORY=specs/<NNN>-<name>` 与 `SPECIFY_FEATURE_NO_PERSIST=1`。
3. **版本发布闭环**：每个 Feature 交付通过 Changesets（`pnpm changeset` → `pnpm changeset:version` 自动触发 `skills:version-sync`）升级 `skills/logging/package.json`、`SKILL.md` 与 `evals/logging/evals.json`；安装与诊断遵循 `--dry-run` 先行原则且不擅自修改开发者全局目录。
4. **诚实验收报告**：每个 Feature 收尾必须按 Tier 1 / Tier 2 / Tier 3 / 真实宿主四栏独立汇报，严禁把 Tier 1 静态校验绿灯写成真实三端宿主实测通过。
