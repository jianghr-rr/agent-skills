# 多宿主兼容性矩阵与三端适配规范

> **状态**：正式生效（2026-12-21）  
> **目标宿主**：OpenAI Codex · Anthropic Claude Code · Google Antigravity  
> **关联文档**：[总体架构与技术设计](architecture.md) · [ADR-0003](adr/0003-safe-symlink-lifecycle-and-targets.md) · [ADR-0005](adr/0005-multi-host-adapter-and-antigravity-support.md) · [Phase 0 详细调研档案](v2-upgrade/02-multi-host-compatibility.md)

---

## 1. 官方规范调研基准

| 目标规范 / 宿主 | 官方参考来源 | 调研日期 | 适用版本 / 说明 |
| --- | --- | --- | --- |
| **Agent Skills 开放规范** | `https://agentskills.io` | 2026-12-21 | 现行开放规范（`SKILL.md` + `scripts/` + `references/` + `assets/`） |
| **OpenAI Codex** | `https://developers.openai.com`（Codex Skills 文档） | 2026-12-21 | Codex CLI / IDE 扩展（支持 `~/.codex/skills/`、`~/.agents/skills/`、`.agents/skills/`） |
| **Anthropic Claude Code** | `https://code.claude.com/docs/en/skills` | 2026-12-21 | Claude Code 现行版本（`~/.claude/skills/`、`.claude/skills/`、`disable-model-invocation`、`user-invocable`、`allowed-tools`、`${CLAUDE_SKILL_DIR}`） |
| **Google Antigravity** | `https://antigravity.google/docs/skills.md`、`rules.md`、`plugins.md`、`permissions.md`、`sandbox.md` + 内置一手文档 `agy-customizations` | 2026-12-21 | Antigravity CLI v1.0.0+ / IDE & App v2.0.0+（含本机运行实证） |
| **GitHub Spec Kit** | `https://github.com/github/spec-kit` + 本仓 `.venv-speckit` (`specify-cli==1.2.5`) | 2026-12-21 | 本仓锁定 `1.2.5`（上游最新 `v1.5.1`） |

---

## 2. 必须遵守的概念区分

1. **Google Antigravity ≠ Gemini CLI**：
   - Antigravity 使用独立的 Customization System，官方主全局配置根为 **`~/.gemini/config/`**，全局 Skill 目录为 **`~/.gemini/config/skills/<name>/SKILL.md`**，并支持声明式清单 **`~/.gemini/config/skills.json`**。
   - 不得混淆为 Gemini CLI（`~/.gemini/extensions/`），也不得采信过时 Beta 博客中的 `~/.gemini/antigravity/skills/` 或 `global_skills/` 路径。
2. **现有 `--target agents`（`~/.agents/skills/`）≠ 完整的 Antigravity 支持**：
   - Antigravity 虽扫描跨工具目录 `~/.agents/skills/`，但优先级低于 `~/.gemini/config/skills/`；若两处存在同名 Skill，后者将静默遮蔽前者。
   - 因此 `antigravity`（`~/.gemini/config/skills/`）必须作为一等安装目标独立管理，并纳入 `doctor` 遮蔽诊断（计划于 M2 / Feature `009` 落地）。
3. **OpenAI Codex 全局目录向后兼容**：
   - `codex` 目标继续解析至 `~/.codex/skills/` 以兼容本机既有资产与 ADR-0003；`agents` 目标继续指向 `~/.agents/skills/`。

---

## 3. 三端宿主兼容性矩阵

> **状态图例（严禁混用官方文档支持与本仓真实宿主实测通过）**：
> - `官方支持`：官方文档明确声明支持，尚未在本仓真实宿主会话跑通端到端实测。
> - `实际验证通过`：官方支持且已在本仓库隔离测试或真实宿主会话取得直接运行证据。
> - `需要适配`：存在宿主实现差异，需通过路径映射、元数据或规范约定适配。
> - `不支持`：官方文档明确不支持或平台无此机制。
> - `尚未确认`：官方文档未明确说明或存在版本差异，须经真实宿主实测后定案。

| 能力 | OpenAI Codex | Anthropic Claude Code | Google Antigravity | 备注与适配约束 |
| --- | --- | --- | --- | --- |
| **Agent Skills 开放规范** | 官方支持 | 官方支持 | 实际验证通过 | 三端均以 `agentskills.io` 为最小公共契约 |
| **`SKILL.md`** | 官方支持 | 官方支持 | 实际验证通过 | 单一权威入口文件 |
| **YAML Frontmatter** | 官方支持 | 官方支持 | 实际验证通过 | 公共必填字段：`name`、`description` |
| **`name`** | 官方支持 | 官方支持 | 实际验证通过 | 1–64 位 `a-z0-9-`，强制与目录名一致 |
| **`description`** | 官方支持 | 官方支持 | 实际验证通过 | ≤ 1024 字符，决定发现与隐式触发精度 |
| **`metadata`** | 官方支持 | 官方支持 | 官方支持 | 用于记录 `version`、`kind`、`category`、`status` |
| **自动发现** | 官方支持 | 官方支持 | 实际验证通过 | 扫描全局与项目约定目录（Antigravity 另支持 `skills.json`） |
| **隐式触发** | 官方支持（`agents/openai.yaml`） | 官方支持（`disable-model-invocation`） | 实际验证通过（`disable-model-invocation` 强制语义**尚未确认**） | `user-invoked` Skill 须双端同步并在正文保留人工确认护栏 |
| **显式调用** | 需要适配（`$skill-name` / `/skills`） | 需要适配（`/skill-name`） | 需要适配（`/skill-name` 或直接点名） | 可移植 `SKILL.md` 正文严禁硬编码单宿主调用符 |
| **项目级安装** | 官方支持（`.agents/skills/`、`.codex/skills/`） | 官方支持（`.claude/skills/`） | 实际验证通过（`.agents/skills/`、`.agents/skills.json`） | CLI 项目级作用域 `--scope project` 规划于 Feature `009` |
| **全局安装** | 实际验证通过（`~/.codex/skills/`） | 实际验证通过（`~/.claude/skills/`） | **需要适配**（`~/.gemini/config/skills/`，CLI 接入规划于 Feature `009`） | 当前 CLI 已支持 `codex`、`claude`、`agents` |
| **相对路径** | 官方支持 | 官方支持（另支持 `${CLAUDE_SKILL_DIR}`） | 官方支持 | 统一按相对本 Skill 目录编写，禁止依赖 `${CLAUDE_SKILL_DIR}` |
| **软链接** | 实际验证通过（本地目录） | 实际验证通过（本地目录） | **尚未确认**（社区报告部分版本可能跳过目录软链；官方提供 `skills.json` 替代） | Feature `009` 编码前必做真实 Antigravity 实测 |
| **References** | 官方支持 | 官方支持 | 实际验证通过 | 按需渐进加载 |
| **Assets** | 官方支持 | 官方支持 | 官方支持 | 通过相对路径引用，三端一致 |
| **Scripts** | 官方支持 | 官方支持 | 官方支持（受 Terminal Sandbox 约束） | 自包含 ESM `.mjs`（Node `>= 22.13`），零外部运行时依赖 |
| **权限控制** | 需要适配（沙箱审批） | 需要适配（`allowed-tools` 预批准） | 需要适配（`Deny > Ask > Allow` + Sandbox） | 危险操作统一采用 dry-run 与显式确认 |
| **渐进式加载** | 官方支持 | 官方支持 | 实际验证通过 | `SKILL.md` 正文建议 ≤ 500 行 |
| **Spec Kit 集成** | 实际验证通过（`codex` 集成） | 实际验证通过（`claude` 集成） | 需要适配（原生共享 `.agents/skills/speckit-*`，已实证可用） | 见 [ADR-0006](adr/0006-speckit-three-host-coexistence-and-parallel-features.md) 与 [Spec Kit 说明](../tools/spec-kit/README.md) |

---

## 4. 四目标目录规划表

| 目标标识 | 全局目录（`--scope global`） | 项目级目录（`--scope project`，M2 规划） | 当前 CLI 状态 |
| --- | --- | --- | --- |
| `codex` | `~/.codex/skills` | `<project>/.agents/skills` | 已支持（默认目标） |
| `claude` | `~/.claude/skills` | `<project>/.claude/skills` | 已支持（默认目标） |
| `antigravity` | `~/.gemini/config/skills`（备选 `skills.json` 受管片段） | `<project>/.agents/skills` | 规划中（M2 / Feature `009`，待前置实测） |
| `agents` | `~/.agents/skills` | `<project>/.agents/skills` | 已支持（显式可选目标） |

---

## 5. Antigravity 接入前置实测清单（Feature `009` 编码前执行）

在向 CLI 落地 `antigravity` 目标前，须在用户授权下完成以下 3 项真实宿主验证并回填上表状态：

1. **目录软链接发现实测**：验证 `~/.gemini/config/skills/<name>` 指向本仓 `skills/<name>` 时，Antigravity 是否稳定发现 `SKILL.md`、读取 `references/` 并执行 `scripts/`。
2. **备选清单方案实测（如软链受限）**：验证 `~/.gemini/config/skills.json` 通过 `inherits` 引用独立受管文件 `~/.gemini/config/agent-skills.managed.json`（使用 `include_only`）能否实现零拷贝、零覆写用户配置的精准启停。
3. **`disable-model-invocation: true` 行为实测**：确认 Antigravity 是否强制阻止隐式触发，以校准 `user-invoked` 校验提示。
