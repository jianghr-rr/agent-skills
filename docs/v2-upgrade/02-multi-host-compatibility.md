# 三端官方规范调研、宿主兼容性矩阵与 Antigravity 集成方案

> **文档状态**：Phase 0 正式调研与架构设计档案（核心兼容性矩阵与长期规范已转正至 [docs/host-compatibility.md](../host-compatibility.md)，后续更新请以长期文档为准）  
> **调研日期**：2026-12-21  
> **目标宿主**：OpenAI Codex · Anthropic Claude Code · Google Antigravity  
> **关联决策**：[ADR-0005：轻量级多宿主适配器与 Google Antigravity 集成策略](../adr/0005-multi-host-adapter-and-antigravity-support.md)

---

## 1. 官方规范调研记录

本次调研严格以**官方规范、官方一手文档与本地运行时实证**为依据，不采信未经证实的第三方二手博客。

### 1.1 官方资料来源与适用版本

| 目标规范 / 宿主 | 官方参考来源 | 调研日期 | 适用版本 / 备注 |
| --- | --- | --- | --- |
| **Agent Skills 开放规范** | `https://agentskills.io`（Specification） | 2026-12-21 | 现行开放规范（`SKILL.md` + `scripts/` + `references/` + `assets/`） |
| **OpenAI Codex** | `https://developers.openai.com`（Codex Skills 文档） & `openai/skills` 约定 | 2026-12-21 | Codex CLI / IDE 扩展现行版本（支持 `.agents/skills/`、`~/.agents/skills/` 与既有 `~/.codex/skills/`） |
| **Anthropic Claude Code** | `https://code.claude.com/docs/en/skills` | 2026-12-21 | Claude Code 现行版本（支持 `~/.claude/skills/`、`.claude/skills/`、`disable-model-invocation`、`user-invocable`、`allowed-tools`、`${CLAUDE_SKILL_DIR}`） |
| **Google Antigravity** | `https://antigravity.google/docs/skills.md`、`rules.md`、`plugins.md`、`permissions.md`、`sandbox.md` + 内置一手文档 `agy-customizations` (`SKILL.md`, `docs/skills.md`, `docs/rules.md`, `docs/json_configs.md`, `docs/plugins.md`) | 2026-12-21 | Antigravity CLI v1.0.0+ / IDE & App v2.0.0+（含本机当前运行实例实证） |
| **GitHub Spec Kit** | `https://github.com/github/spec-kit` + 本仓 `.venv-speckit` 源码（`specify_cli 1.2.5`） | 2026-12-21 | 本仓锁定 `specify-cli==1.2.5`；上游最新 release `v1.5.1` |

---

### 1.2 关键澄清：避免常见概念混淆

#### 澄清一：Google Antigravity ≠ Gemini CLI
- **严禁将 Antigravity 与 Gemini CLI 混为一谈**：
  - Gemini CLI 使用独立的扩展/配置体系（如 `gemini-extension.json`、`~/.gemini/extensions/` 与 TOML 命令模板）；
  - Google Antigravity 拥有独立的 **Antigravity Customization System**，其官方全局配置根为 **`~/.gemini/config/`**，全局 Skill 目录为 **`~/.gemini/config/skills/<name>/SKILL.md`**，并支持显式清单 **`~/.gemini/config/skills.json`** 与插件体系 `~/.gemini/config/plugins/`。
- **严禁依赖过时 Beta 博客路径**：部分早期社区文章提及 `~/.gemini/antigravity/skills/` 或 `~/.gemini/antigravity/global_skills/`，现行官方文档与本机运行实例已明确采用 `~/.gemini/config/skills/` 为官方主全局目录（本机实证：当前 Antigravity 会话直接加载了 `~/.gemini/config/skills/open-code-review/SKILL.md` 与 `open-code-review-delegate/SKILL.md`）。

#### 澄清二：现有的 `--target agents`（`~/.agents/skills/`）≠ 完整的 Antigravity 支持
- **已核实事实**：
  1. 本机 Antigravity 运行实例确实扫描了 `~/.agents/skills/`（本机实证：加载了 `~/.agents/skills/skill-recommender/SKILL.md`），作为跨工具开放约定目录；
  2. 但按 Antigravity 官方加载优先级：**工作区 `.agents/skills/` > 工作区 `skills.json` > 全局 `~/.gemini/config/skills/` > 内置 Skills > 全局 `skills.json` / 跨工具路径**。若用户在 `~/.gemini/config/skills/` 中存在同名 Skill，会直接覆盖 `~/.agents/skills/`；
  3. Antigravity 还提供专有的 `~/.gemini/config/skills.json` 声明式加载机制，以及独立的项目级 `.agents/skills.json`、Rules（`AGENTS.md`/`GEMINI.md`）与 Permissions/Sandbox 模型；
  4. 因此，`agents`（`~/.agents/skills/`）只能作为**跨工具共享目录选项**，绝不能等同于正式的 `antigravity`（`~/.gemini/config/skills/`）宿主适配！

#### 澄清三：OpenAI Codex 全局目录演进（`~/.codex/skills/` 与 `~/.agents/skills/`）
- 新版 Codex CLI 文档同时支持跨工具标准 `~/.agents/skills/` 与历史全局目录 `~/.codex/skills/`；项目级支持 `.agents/skills/`（自 CWD 向上遍历至仓库根）及 `.codex/skills/`。
- 鉴于开发者本机 `~/.codex/skills/` 已有存量配置且本仓 ADR-0003 已将 `codex` 绑定为 `~/.codex/skills/`，**为严格保持向后兼容**，`codex` 目标继续解析至 `~/.codex/skills/`，同时保留 `agents` 目标指向 `~/.agents/skills/`，并在 `doctor` 中纳入四目标跨目录重名/形态巡检。

---

### 1.3 三端核心差异与潜在风险汇总

| 差异维度 | OpenAI Codex | Anthropic Claude Code | Google Antigravity | 潜在风险与应对 |
| --- | --- | --- | --- | --- |
| **全局 Skill 目录** | `~/.codex/skills/`（兼支持 `~/.agents/skills/`） | `~/.claude/skills/` | `~/.gemini/config/skills/`（主）+ `~/.gemini/config/skills.json`（清单）+ `~/.agents/skills/`（低优先兼容） | 若只装 `agents` 会被 `~/.gemini/config/skills/` 遮蔽；须提供一等 `antigravity` 目标 |
| **项目级 Skill 目录** | `.agents/skills/`（主）、`.codex/skills/` | `.claude/skills/` | `.agents/skills/`（主，兼容 `.agent/`）+ `.agents/skills.json` | 项目级安装需按宿主映射到正确目录（Codex/Antigravity 共用 `.agents/skills/`） |
| **显式调用语法** | `$skill-name` 或 `/skills` | `/skill-name` | `/skill-name` 或自然语言提及 | **禁止在可移植 `SKILL.md` 正文写死 `$name` 或 `/name`**；宿主专属提示仅放 `agents/openai.yaml` 等适配文件 |
| **禁止模型自动触发** (`user-invoked`) | `agents/openai.yaml` → `policy.allow_implicit_invocation: false` | `SKILL.md` → `disable-model-invocation: true` | **尚未在官方一手文档中确认是否强制执行 `disable-model-invocation: true`**（官方已文档化的是反向开关 `disable-slash-command: true`） | 必须在兼容性矩阵标“尚未确认”；对于 `user-invoked` Skill，同时在 `SKILL.md` 顶部写入清晰的人工确认护栏文案作为兜底，并在真实 Antigravity 中实测 |
| **脚本/资源路径解析** | 相对 `SKILL.md` 所在目录 | 支持 `${CLAUDE_SKILL_DIR}` 变量与相对路径 | 相对 `SKILL.md` 所在目录链接（`[script](./scripts/...)`） | **禁止在 `SKILL.md` 依赖 `${CLAUDE_SKILL_DIR}`**；统一写“相对本 Skill 目录（`SKILL.md` 所在路径）执行 `scripts/...`” |
| **目录软链接支持** | 本地支持（插件缓存会丢弃软链） | 支持 | **存在版本/扫描器跳过目录软链的社区风险报告**；官方提供 `skills.json` 作为无软链声明式方案 | **必须在 M2 实施前在真实 Antigravity 中实测 `~/.gemini/config/skills/<name>` 目录软链接**；设计好 `symlink` 主模式 + `skills.json` / `managed-copy` 备选策略 |
| **Workflows / Rules** | `AGENTS.md` | `CLAUDE.md`（软链至 `AGENTS.md`） | `AGENTS.md` / `GEMINI.md`（已本机实证生效）；传统 Workflows 已弃用并收敛至 Skills | `AGENTS.md` 天然成为三端规则单一事实来源（`CLAUDE.md -> AGENTS.md`） |
| **权限与沙箱模型** | CLI 沙箱 + 审批策略 | `allowed-tools` 预批准列表（非硬拒绝边界）+ 交互权限 | 统一 `Deny > Ask > Allow` 权限引擎 + Terminal Sandbox（默认断网、工作区读写） | Skill 脚本必须纯本地离线可运行（除明确需要网络的脚手架上游下载外），绝不依赖绕过沙箱 |

---

## 2. 三端宿主兼容性矩阵

> **状态图例（严格区分，严禁混用）**：
> - `官方支持`：已在官方文档或一手规范中明确声明支持，但尚未在本仓库真实宿主环境中跑通端到端实测。
> - `实际验证通过`：不仅官方支持，且已在本仓库当前环境或真实宿主会话中取得直接运行证据。
> - `需要适配`：底层机制存在宿主差异，需要通过元数据、路径映射、规范约定或安装层适配才能一致工作。
> - `不支持`：官方文档明确不支持或平台无此机制。
> - `尚未确认`：官方文档未明确说明或存在版本差异，必须经过真实宿主实测后定案。

| 能力 | OpenAI Codex | Anthropic Claude Code | Google Antigravity | 适配与验证备注 |
| --- | --- | --- | --- | --- |
| **Agent Skills 开放规范** | 官方支持（已对齐） | 官方支持（已对齐） | 实际验证通过（本会话实证加载 `.agents/skills/` 与 `~/.gemini/config/skills/`） | 三端均以 `agentskills.io` 为最小公共契约 |
| **`SKILL.md`** | 官方支持 | 官方支持 | 实际验证通过 | 核心入口文件，三端完全一致 |
| **YAML Frontmatter** | 官方支持 | 官方支持 | 实际验证通过 | 公共必填仅 `name` + `description` |
| **`name`** | 官方支持（1-64 `a-z0-9-`） | 官方支持 | 实际验证通过 | 统一强制与目录名一致 |
| **`description`** | 官方支持（≤1024 字符） | 官方支持 | 实际验证通过 | 决定渐进式发现与隐式触发精度 |
| **`metadata`** | 官方支持（键值对） | 官方支持（透传） | 官方支持（透传，不报错） | 本仓用于存 `version`、`status`、`category`、`kind` |
| **自动发现** | 官方支持 | 官方支持 | 实际验证通过 | 扫描全局与工作区约定目录（单层扫描；Antigravity 另支持 `skills.json`） |
| **隐式触发** | 官方支持（`policy.allow_implicit_invocation` 控制） | 官方支持（`disable-model-invocation` 控制） | 实际验证通过（模型按 `description` 触发；`disable-model-invocation` 生效性**尚未确认**） | `user-invoked` Skill 在三端须同步配置并在正文写明人工确认红线 |
| **显式调用** | 需要适配（`$skill-name` / `/skills`） | 需要适配（`/skill-name`） | 需要适配（`/skill-name` 或直接点名） | `SKILL.md` 正文保持调用符中立 |
| **项目级安装** | 官方支持（`.agents/skills/`、`.codex/skills/`） | 官方支持（`.claude/skills/`） | 实际验证通过（`.agents/skills/`、`.agents/skills.json`） | Codex 与 Antigravity 共享项目级 `.agents/skills/` |
| **全局安装** | 实际验证通过（本仓 CLI 隔离测试 + 本机 `~/.codex/skills/`） | 实际验证通过（本仓 CLI 隔离测试 + 本机 `~/.claude/skills/`） | **需要适配**（官方目录 `~/.gemini/config/skills/`，本仓 CLI 尚未接入） | 纳入 M2（Feature `009`）核心交付 |
| **相对路径** | 官方支持（相对 Skill 目录） | 官方支持（相对 Skill 目录 + `${CLAUDE_SKILL_DIR}`） | 官方支持（相对 Skill 目录） | 统一使用相对路径，禁止硬编码 `${CLAUDE_SKILL_DIR}` |
| **软链接** | 实际验证通过（本地目录；插件缓存不支持） | 实际验证通过（本地目录） | **尚未确认**（社区报告部分版本目录扫描可能跳过目录软链；官方提供 `skills.json` 替代） | **M2 首要实测项**：在真实 Antigravity 验证目录软链，并设计 `skills.json` / 受控复制备选 |
| **References** | 官方支持（`references/`） | 官方支持（`references/`） | 实际验证通过（`references/`，见内置 `antigravity-guide`） | 渐进式按需读取 |
| **Assets** | 官方支持（`assets/`） | 官方支持（`assets/`） | 官方支持（开放规范 `assets/`，Antigravity 文档亦提 `resources/`） | 通过 `SKILL.md` 相对路径引用，三端无差异 |
| **Scripts** | 官方支持（`scripts/`） | 官方支持（`scripts/`） | 官方支持（`scripts/`，受 Terminal Sandbox 约束） | 统一自包含 ESM `.mjs`（Node >= 22.13），零外部运行时依赖 |
| **权限控制** | 需要适配（Codex 沙箱审批 + `openai.yaml` 策略） | 需要适配（`allowed-tools` 预批准 + 会话权限） | 需要适配（`Deny > Ask > Allow` + Terminal Sandbox） | 公共 Skill 不依赖单端权限豁免，危险操作前必须显式 dry-run 与确认 |
| **渐进式加载** | 官方支持 | 官方支持 | 实际验证通过（启动仅注入 `name` + `description`） | 保持 `SKILL.md` 正文 ≤ 500 行 |
| **Spec Kit 集成** | 实际验证通过（`specify-cli 1.2.5` `codex` 集成） | 实际验证通过（`specify-cli 1.2.5` `claude` 集成） | **需要适配**（`specify-cli 1.2.5` 内置 `agy`，但与 `codex` 同占 `.agents/skills/` 致 `multi_install_safe=false`；本会话已实证 Antigravity 可直接复用 `codex` 生成的 `.agents/skills/speckit-*`） | 详见 [Spec Kit 三端研发方案](04-speckit-and-roadmap.md) |

---

## 3. 单一权威源码与多宿主适配架构

### 3.1 核心原则：最小公共契约 + 按需薄适配

所有对外通用 Skill 保持**唯一权威源码 `skills/<name>/`**，严禁按宿主复制三套内容：

```mermaid
flowchart TB
  SRC["单一权威源码\nskills/<skill-name>/\nSKILL.md + package.json + references/ + scripts/ + assets/"]
  SPEC["公共开放规范契约 (agentskills.io)\nname + description + metadata + 相对路径 + 自包含 ESM"]
  SRC --> SPEC

  subgraph Adapters["薄宿主适配层 (src/hosts/)"]
    A_CODEX["CodexAdapter\n全局: ~/.codex/skills/\n项目: .agents/skills/\n元数据: agents/openai.yaml"]
    A_CLAUDE["ClaudeAdapter\n全局: ~/.claude/skills/\n项目: .claude/skills/\nFrontmatter: disable-model-invocation"]
    A_AGY["AntigravityAdapter\n全局: ~/.gemini/config/skills/\n(备选清单: ~/.gemini/config/skills.json)\n项目: .agents/skills/"]
    A_AGENTS["AgentsAdapter (兼容目标)\n全局: ~/.agents/skills/\n项目: .agents/skills/"]
  end

  SPEC --> A_CODEX
  SPEC --> A_CLAUDE
  SPEC --> A_AGY
  SPEC --> A_AGENTS
```

### 3.2 宿主差异解决手段评估

| 手段 | 适用场景 | 优点 | 缺点与风险 | 本仓建议 |
| --- | --- | --- | --- | --- |
| **安装路径适配**（Symlink / Junction） | Codex、Claude Code（及实测通过时的 Antigravity） | 单一源码零拷贝、`git pull` 即同步、无状态 `lstat/readlink` 归属判定最安全 | Windows 无开发者模式需用 Junction；Antigravity 目录软链需实测确认 | **首选方式**（Codex/Claude 已验证；Antigravity 实测通过即首选） |
| **Antigravity `skills.json` 清单注册** | Antigravity 目录软链不可用或用户选择无软链模式 | Antigravity **一等官方特性**，原生支持 `include_only`/`exclude`，零文件复制、零软链兼容问题 | 需读写 `~/.gemini/config/skills.json`（JSON 合并需极谨慎，避免破坏用户已有条目）；无法靠纯 `lstat` 判定归属 | **Antigravity 一等备选方案**（仅修改受管 entry 或独立 `inherits` 文件，绝不覆写用户配置） |
| **受控复制（Managed Copy）** | 独立分发、导出给不支持软链的环境或 Windows 特殊环境 | 100% 摆脱软链依赖，目标目录完全自包含 | 会产生副本漂移，卸载/升级必须借助哈希清单（`.agent-skills-managed.json`）确认归属，防止误删用户手动修改 | **暂不作为默认本地开发安装方式**；仅在 Antigravity 软链与 `skills.json` 均受限或后续 `skills:export` 分发时按需引入 |
| **宿主元数据文件**（`agents/openai.yaml`） | Codex UI 展示与 `allow_implicit_invocation` | 放在 Skill 内部 `agents/` 子目录，Claude 与 Antigravity 自动忽略 | 须与 `SKILL.md` `disable-model-invocation` 保持强同步 | **保留**（由静态校验器强制双端同步） |
| **Frontmatter 公共 + 渐进扩展** | `disable-model-invocation`、`disable-slash-command` 等 | 单一 `SKILL.md` 文件即可表达 | 未识别字段依赖宿主安全透传；不同宿主对语义支持程度不一 | **谨慎使用**：仅使用有明确需求的字段，并在校验器中建立白名单与兼容性警告 |
| **安装时动态改写 `SKILL.md`** | 为不同宿主生成不同正文 | 看似能适配 `$name` vs `/name` | **直接破坏单一权威源码与软链接直连能力**，引入构建产物与同步复杂度 | **明确禁止**（违反 KISS 与 Single Source of Truth） |

---

## 4. 轻量级 `HostAdapter` 设计（拒绝过度抽象）

本仓库仅需适配 3 个一等宿主（`codex`、`claude`、`antigravity`）+ 1 个跨工具兼容目标（`agents`）。**禁止引入动态插件加载器、DI 容器或复杂生命周期钩子框架**。一个纯 TypeScript 声明式注册表 + 最小接口即可完全满足需求：

```ts
export type HostId = "codex" | "claude" | "antigravity" | "agents";
export type InstallScope = "global" | "project";
export type InstallMethod = "symlink" | "skills-json"; // 按实测结果决定 antigravity 默认值

export interface HostCapabilities {
  openSpec: true;
  supportsSymlink: boolean | "unverified";
  supportsProjectScope: boolean;
  supportsDisableModelInvocation: boolean | "unverified";
  supportsOpenAiYaml: boolean;
  supportsSkillsJsonManifest: boolean;
  invocationPrefix: "$" | "/" | "neutral";
}

export interface HostAdapter {
  readonly id: HostId;
  readonly displayName: string;
  readonly isDefaultTarget: boolean;
  readonly capabilities: HostCapabilities;
  resolveSkillsDir(ctx: { homeDir: string; projectDir?: string; scope: InstallScope }): string;
  resolveConfigRoot?(ctx: { homeDir: string; projectDir?: string; scope: InstallScope }): string;
}
```

### 4.1 四目标路径映射表

| `HostId` | 全局目录（`--scope global`） | 项目级目录（`--scope project`） | 默认安装目标（待确认） | 说明 |
| --- | --- | --- | --- | --- |
| `codex` | `~/.codex/skills` | `<project>/.agents/skills` | 是（兼容现有默认） | 保持与 ADR-0003 完全向后兼容 |
| `claude` | `~/.claude/skills` | `<project>/.claude/skills` | 是（兼容现有默认） | 保持与 ADR-0003 完全向后兼容 |
| `antigravity` | `~/.gemini/config/skills` | `<project>/.agents/skills` | **建议暂为显式可选（待实测通过后可升为默认）** | 避免在未实测前静默改动用户 `~/.gemini/config/` |
| `agents` | `~/.agents/skills` | `<project>/.agents/skills` | 否（显式可选） | 跨工具共享标准目录 |

> **关键细节（项目级去重）**：当对同一项目同时执行 `--scope project --target codex,antigravity` 时，两者均解析为 `<project>/.agents/skills`。生命周期引擎必须按**解析后的物理目录路径去重**，避免对同一路径执行两次冲突检查或二次软链！

---

## 5. Google Antigravity 专项集成方案

### 5.1 集成前必做实测（M2 前置验证，不改仓库代码）

由于社区存在“Antigravity 目录扫描可能跳过目录软链接”的反馈，且官方文档对 `disable-model-invocation: true` 的行为未明确承诺，**在进入 Feature `009` 编码前（或作为 `009` 调研任务第一步）**，必须在用户授权下完成 3 项最小化真实宿主实测：

1. **目录软链接发现实测**：在 `~/.gemini/config/skills/` 下创建指向某个测试 Skill 的软链接，重启/刷新 Antigravity 会话，验证是否出现在 `<skills>` 列表且可正常 `read_file` 读取其 `references/` 与执行 `scripts/`。
2. **`skills.json` 清单发现实测**：若软链接受限，验证 `~/.gemini/config/skills.json` 使用 `inherits` 指向一个本仓受管片段文件（例如 `~/.gemini/config/agent-skills.managed.json`，内含 `entries: [{ path: "<repoRoot>/skills", include_only: ["frontend-init"] }]`）能否稳定被 Antigravity 发现。
   - **为什么推荐 `inherits` 片段模式而非直接覆盖 `skills.json`**：把本仓管理范围隔离到受管 JSON 文件中，只向用户 `skills.json` 追加一条受管 `inherits` 引用（卸载时精准移除该引用并清理受管文件），彻底避免破坏用户手写的其他 `entries`！
3. **`disable-model-invocation: true` 行为实测**：测试设置 `disable-model-invocation: true` 后，Antigravity 是否禁止模型隐式激活该 Skill，并更新兼容性矩阵。

### 5.2 Antigravity 集成决策分支

```mermaid
flowchart TD
  START["实测 ~/.gemini/config/skills/<name> 目录软链"] --> OK{"Antigravity 能否稳定发现\n并读取软链 Skill 及子目录?"}
  OK -- 是 --> SYM["方案 A (首选): 与 Codex/Claude 统一的直连软链\n~/.gemini/config/skills/<name> -> repo/skills/<name>\n无状态 lstat/readlink 归属判定"]
  OK -- 否 --> JSON["方案 B (官方备选): skills.json 受管 inherits 清单\n~/.gemini/config/agent-skills.managed.json\ninclude_only 精准控制已装 Skill，零复制无软链"]
  SYM --> DOC["统一纳入 doctor 巡检\n检测与 ~/.agents/skills/ 的重名遮蔽风险"]
  JSON --> DOC
```

### 5.3 Antigravity 专属诊断项（纳入 `skills:doctor`）

即使采用软链模式，`skills:doctor` 针对 Antigravity 也应额外检测两项真实风险：
1. **全局遮蔽预警（`shadowed-by-higher-precedence`）**：若同一 Skill 同时存在于 `~/.gemini/config/skills/` 与 `~/.agents/skills/`，提示前者优先级更高、后者将被遮蔽。
2. **软链可读性检查**：校验软链目标 `SKILL.md` 可正常解析，且不存在指向本仓 `.agents/skills/speckit-*` 的误链。
