# Phase 0 Research: 前置需求探索、方案比选与 PRD 成文通用指导技能集 (`019-upstream-req-skills`)

**Date**: 2026-12-23  
**Design Baseline**: [docs/upstream-req-skills-design.md](../../docs/upstream-req-skills-design.md)（已确认）

---

## Decision 1: 技能引入范围与访谈入口合并策略

- **Decision**: 本特性仅交付 `brainstorming`（`model-invoked`）、`grill-with-docs`（`user-invoked`）、`to-prd`（`user-invoked`）三个扁平 `guidance` 类型技能；不分发 `grill-me`，亦不引入 `grilling` / `domain-modeling` 作为独立底层依赖包。
- **Rationale**:
  1. Google Antigravity 已内置原生 `/grill-me` 命令，分发同名 `grill-me` 存在命令遮蔽与行为不确定风险。
  2. 上游 `mattpocock/skills@6634aff3416b6cd9cc6ac825ab68349096ff35eb` 中，`grill-me` 与 `grill-with-docs` 均为仅 1 行正文的薄封装（`Call the Skill tool...`），其自身文档已记录跨宿主最常见故障为“子技能未加载导致退化为无结构乱问或丢掉词典更新”，且破坏单包复制可移植性（宪章原则 II）。
  3. 将 `grilling` 决策树访谈方法论与 `domain-modeling` 领域词典/ADR 规范完整内聚进 `skills/grill-with-docs/`，并将默认模式设为**纯只读访谈、按需授权同步文档**，即可用单一自包含包同时覆盖“纯讨论压测”与“边访谈边沉淀领域模型”两类场景。
- **Alternatives considered**:
  - 同时分发 `grill-me` 与 `grill-with-docs`：两份完整规则易漂移，且与 Antigravity `/grill-me` 冲突。
  - 连带分发 `grilling` 与 `domain-modeling` 共 4 个包：增加全局自动发现噪音，且单包复制将失效。

---

## Decision 2: 上游固定提交基线与核心方法论取舍

- **Decision**: 严格锁定两处 MIT 上游源码快照，保留并强化其核心认知与引导方法，剥离宿主耦合、自动提交、外部后台进程与自动线上发单副作用：
  1. **`obra/superpowers`**（`v7.1.0`，commit `522986dabe61efd8bee711a6ffe30df679cf6195`，`Copyright (c) 2025 Jesse Vincent`）：
     - 吸收 `skills/brainstorming/SKILL.md`（先查上下文、动机先行开放单问、首轮复述校准、方案比选、分节回述、工作定级、实施硬门禁、抛弃式 Spike 边界与红旗自省表）、`skills/brainstorming/builder-check-prompt.md`（实施者视角盲点检查与三类问题分流）以及 `RELEASE-NOTES.md` `v5.0.6`（四项内联规格自检：Placeholder、歧义、范围膨胀、内部矛盾）。
     - 强化比选门禁：克服上游部分路径“直接给出单一路径”的倾向，强制要求独立列出 **2–3 个实质不同方案**及取舍与推荐；仅当硬约束客观锁死唯一路径时才允许列出被排除的真实方向并停下确认约束。
     - 剥离耦合：移除 `visual-companion.md` 对应的本地 HTTP/WebSocket 服务器与 `.sh`/`.cjs` 脚本（改用纯文本界面草图或对比表）、移除硬编码 `docs/superpowers/specs/...` 路径与自动 `git commit`、移除强制子代理派发依赖（支持当前助手以实施者视角内联复读）、移除 `<HARD-GATE>` 末尾排他调用 `superpowers:writing-plans` 的限制（改为开放式下游衔接）。
  2. **`mattpocock/skills`**（commit `6634aff3416b6cd9cc6ac825ab68349096ff35eb`，及历史 `to-prd` 快照 `c5a4a8c2e966e28628f56d1bfef07f401d399df0`、`CONTEXT`→`GLOSSARY` 改名提交 `d80fa0f4ebe0c5714af0adf8670336065233ecc6`，`Copyright (c) 2026 Matt Pocock`）：
     - `grill-with-docs` 吸收 `grilling/SKILL.md`（设计决策树、前沿 Frontier 计算、编号问题 `❓` + 推荐答案 `➡️`、事实查证归助手而决策归用户、前沿清空后须经用户确认共识）与 `domain-modeling/{SKILL.md,GLOSSARY-FORMAT.md,ADR-FORMAT.md}`（词典冲突质询、模糊词收紧、具体边界场景压测、代码交叉核对、纯领域词典禁混实现细节、ADR 三重门槛）。
     - 安全改造：默认只读（文档写入须显式授权目标与范围）；兼容项目已有 `CONTEXT.md`/`CONTEXT-MAP.md` 与 `GLOSSARY.md`/`GLOSSARY-MAP.md` 及自定义路径（绝不强制迁移重命名）；ADR 需独立于词典的单独授权，且**严禁删除既有或被替代的历史 ADR**（改为保留旧记录并在新 ADR 中注明替代关系）。
     - `to-prd` 保留本地名称 `to-prd`（与本仓 Spec Kit `speckit-specify` 工程规格清晰区分），综合当前 `to-spec/SKILL.md` 与历史 `to-prd/SKILL.md`（不重做访谈、复用词典与 ADR、先行确认最高外部测试边界 Seams、用户视角问题与方案、详尽用户故事、实施约束与原型关键契约例外、外部行为测试决策、范围外说明），扩充为完整的 **9 大结构化章节**（补齐文档评审状态、范围内/范围外对照、可观察验收标准、未决阻塞项与“待决草稿”标记），并彻底移除 `/setup-matt-pocock-skills` 前置要求、默认 `ready-for-agent` 标签与写完自动 `gh issue create` 发单行为（改为四要素显式确认后单次受控可选发布）。
- **Rationale**: 既最大化保留上游经过大量真实会话打磨的高信噪比提示词工程精髓，又严格满足宪章原则 II（可移植自包含）、III（三端中立）与 IV（无损安全底线）。
- **Alternatives considered**:
  - 随 `to-spec` 改名：易与仓库内 `speckit-specify` 的 `spec.md` 混淆，不利于表达“Spec Kit 前置产品需求文档”定位。
  - 保留 `brainstorming` 可视化服务器脚本：引入后台常驻进程、端口绑定与多平台 Shell 差异，违背 YAGNI 与沙箱兼容原则。

---

## Decision 3: 五层渐进式上下文加载与无脚本纯 `guidance` 结构

- **Decision**: 三个技能均采用 `metadata.kind: guidance`，不创建 `scripts/`、`assets/` 或 `adapters/` 目录；每个技能包固定由 `package.json`、`CHANGELOG.md`、`LICENSE`、`SKILL.md`、`agents/openai.yaml` 及 `references/` 下的 3 份精炼参考文档组成（其中 2 份为方法论/模板细则，1 份为 `upstream-attribution.md`）。
- **Rationale**:
  1. `SKILL.md` 控制在 150–230 行，确保三端会话激活时上下文开销极小，同时保留完整的判断分支、执行步骤与安全红线。
  2. 将详细提问话术、方案比选表、四项自检 + Builder Check 提示词、词典/ADR 正反例格式、9 节 PRD 模板及线上发布四要素核对表放入 `references/`，按阶段精确按需加载。
  3. 三个技能的核心价值均为认知引导、苏格拉底式消歧与结构化综合成文，无需确定性 Node.js 脚本，避免过度工程化（宪章原则 VI）。
- **Alternatives considered**:
  - 将全部细则塞入单个 `SKILL.md`：单文件将超过 400–600 行，在长会话压缩（如 Claude Code 20KB 截断）与日常触发时浪费上下文。
  - 编写 Markdown 模板生成脚本：增加无必要的脚本维护负担，且交互式成文由模型按参考模板直接撰写更自然。

---

## Decision 4: 三端调用模式同步与人工确认兜底

- **Decision**:
  - `brainstorming`：Frontmatter 省略 `disable-model-invocation`；`agents/openai.yaml` 省略 `policy.allow_implicit_invocation`（`model-invoked`）。
  - `grill-with-docs` 与 `to-prd`：Frontmatter 显式设置 `disable-model-invocation: true`；`agents/openai.yaml` 显式设置 `policy.allow_implicit_invocation: false`（`user-invoked`），并在 `SKILL.md` 正文首段放置醒目的“人工显式触发与权限边界”引用块。
- **Rationale**: 完全符合 `src/validators/skill-validator.ts` 的 `invocation-sync` 强制规则与 `docs/host-compatibility.md` §3（因 Google Antigravity 对 `disable-model-invocation` 的强制拦截尚未在官方层面定案，正文首段人工护栏可提供跨端一致兜底）。
- **Alternatives considered**: 三个技能全部设为 `model-invoked`——会导致普通编码任务被 `grill-with-docs` 深度追问打断，或在讨论尚未收敛时被 `to-prd` 抢先成文。

---

## Decision 5: Changesets 版本初始化与三处同步策略

- **Decision**: 使用 `pnpm skills:create` 创建 `0.1.0` 骨架后，将三包的 `package.json` 临时置为 `0.0.0`，编写 1 份涵盖三包初始 `minor` 发布的 `.changeset/019-upstream-req-skills.md`，执行 `pnpm changeset:version`（自动调用 `changeset version && pnpm skills:version-sync`），使三包的 `package.json`、`SKILL.md`（`metadata.version`）、`evals/<name>/evals.json`（`version`）统一落定在 **`0.1.0`** 并自动生成标准 `CHANGELOG.md`，同时保持 `.changeset/` 目录无残留未消费变更单（满足 `tests/version-sync.test.ts` 回归断言）。
- **Rationale**: 100% 走通仓库原生 Changesets + `skills:version-sync` 自动化链路，既严格满足“初始版本 `0.1.0`”与“三处版本严格一致”，又确保现有全量测试零回归。
- **Alternatives considered**: 手写 `CHANGELOG.md` 而不运行 `pnpm changeset:version`——虽结果相似，但不如真实跑通 `changeset:version` 流水线验证彻底。
