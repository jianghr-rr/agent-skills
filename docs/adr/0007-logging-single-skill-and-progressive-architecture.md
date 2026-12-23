# ADR-0007：采用单一综合 `logging` Skill、`guidance` 分级与五层渐进式架构

- **状态**：已采纳（2026-12-21 · 随 Feature `014-logging-core-foundation` 生效）
- **关联**：[ADR-0001](0001-flat-skills-layout.md) · [ADR-0002](0002-per-skill-versioning-and-runtime-decoupling.md) · [ADR-0004](0004-evals-separation-and-three-tier-qa.md) · [总体架构设计](../logging/01-architecture-and-skill-design.md)

## 背景

在 `agent-skills` 仓库规划跨项目通用的日志工程能力时，需要解决四个核心架构抉择：

1. **命名与历史原型关系**：仓库存在早期实验分支 `codex/007-docker-log-stack`（绑定单机 Docker + Grafana/Loki/Alloy），而新目标是跨语言、跨采集/存储/平台、覆盖从应用基础到平台运维的全生命周期日志工程能力。
2. **单 Skill 还是多 Skill 拆分**：是否将日志工程拆分为 `logging`（应用规范）、`logging-platform`（平台部署）与 `logging-diagnosis`（日志查询与排障）三个独立 Skill。
3. **Skill 类型分级（`metadata.kind`）与调用模式**：在 `guidance` / `audit` / `scaffold` / `automation` 中如何选定类型，以及设为 `model-invoked` 还是 `user-invoked`。
4. **上下文成本控制**：日志工程跨度大（L1–L7），若全部规则堆入 `SKILL.md` 会严重膨胀上下文并降低模型遵循度。

## 决策

1. **正式命名为 `logging`，取代窄域原型 `docker-log-stack`**：
   - 存放于扁平目录 `skills/logging/`，对齐本仓规划命名体系（`logging` / `database` / `deployment` / `observability`）；
   - 将原 `docker-log-stack` 的有效工程经验去业务化吸收进参考架构与资产模板，避免重叠 Skill 竞争触发。
2. **采用单一综合 `logging` Skill，不拆分为多个日志子 Skill**：
   - 通过单一权威源码维护全部跨层共享标准（字段、脱敏、基数、计数口径），满足本仓静态校验器 `portability-escape` 禁止跨 Skill 文件引用的硬约束；
   - 未来仅在扩展完整 Metrics/Traces/Profiles 平台时独立设立 `observability` Skill，而非肢解日志工程本身。
3. **定级为 `metadata.kind: guidance` + `model-invoked`，以模式级权限护栏兜底安全**：
   - 保留 `model-invoked` 使 20 类自然语言场景（盘点、审计、选型、排障、改造、部署）在 Codex / Claude Code / Antigravity 均可自动精准触发；
   - 将工作模式收敛为 **9 个模式、3 层权限分级**（Tier A 严格只读 / Tier B 预览确认改码 / Tier C 隔离演练与显式授权运维），并配套 3 个只读自包含 ESM `.mjs` 校验脚本（v0.2 交付）。
4. **强制五层渐进式上下文加载**：
   - `SKILL.md` 正文严格控制在 `≤ 260` 行，仅作意图路由、权限护栏与按需导航；
   - 详细规范按主题拆入 `references/`，技术栈实现按需拆入 `adapters/`，静态模板放 `assets/`，评估用例隔离于仓库根 `evals/logging/`。

## 理由

- 真实排障与生产审计天然跨越 L1–L7（如“Docker 有日志但 Grafana 看不到”），单一 Skill 路由唯一且零知识拷贝漂移。
- L1 常驻上下文仅增加 1 份 Metadata，单次激活按需加载 1–2 个参考文件与 1 个适配器，整体 Token 消耗显著低于多 Skill 并行激活。
- 通过 `description` 显式声明排除项（登录认证 `login`、通用主机指标监控、普通站点反代、通用前端脚手架）可在保持高召回的同时严控误触发。

## 影响与约束

- `skills/logging/` 严禁包含任何空目录、`.gitkeep`、未编译 `.ts` 脚本、外部 npm 运行时依赖或跨目录软链。
- Tier 3 评估（`evals/logging/evals.json`）必须覆盖跨层排障、只读拒写、`login` 等负例以及不可豁免红线拦截用例。
