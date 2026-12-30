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
| **项目级安装** | 实际验证通过（CLI `--scope project` 隔离测试；`.agents/skills/`） | 实际验证通过（CLI `--scope project` 隔离测试；`.claude/skills/`） | 实际验证通过（工作区 `.agents/skills/` + CLI `--scope project` 隔离测试与同路径去重） | 项目级多宿主同路径自动去重已落地（Feature `009`） |
| **全局安装** | 实际验证通过（`~/.codex/skills/`） | 实际验证通过（`~/.claude/skills/`） | **实际验证通过**（CLI `--target antigravity` 隔离测试 + 本机 `~/.gemini/config/skills/` 实证加载） | 默认目标仍保持 `codex,claude` 向后兼容；`--all-targets` 展开为三一等宿主 |
| **相对路径** | 官方支持 | 官方支持（另支持 `${CLAUDE_SKILL_DIR}`） | 官方支持 | 统一按相对本 Skill 目录编写，禁止依赖 `${CLAUDE_SKILL_DIR}` |
| **软链接** | 实际验证通过（本地目录） | 实际验证通过（本地目录） | **实际验证通过**（2026-12-21 本机零触碰实证：`~/.gemini/config/skills/open-code-review` 目录软链已被当前 Antigravity 会话原生加载） | 采用 ADR-0005 方案 A 无状态软链接；保留 `skills.json` 作为未来兜底 |
| **References** | 官方支持 | 官方支持 | 实际验证通过 | 按需渐进加载 |
| **Assets** | 官方支持 | 官方支持 | 官方支持 | 通过相对路径引用，三端一致 |
| **Scripts** | 官方支持 | 官方支持 | 官方支持（受 Terminal Sandbox 约束） | 自包含 ESM `.mjs`（Node `>= 22.13`），零外部运行时依赖 |
| **权限控制** | 需要适配（沙箱审批） | 需要适配（`allowed-tools` 预批准） | 需要适配（`Deny > Ask > Allow` + Sandbox） | 危险操作统一采用 dry-run 与显式确认 |
| **渐进式加载** | 官方支持 | 官方支持 | 实际验证通过 | `SKILL.md` 正文建议 ≤ 500 行 |
| **Spec Kit 集成** | 实际验证通过（`codex` 集成） | 实际验证通过（`claude` 集成） | 需要适配（原生共享 `.agents/skills/speckit-*`，已实证可用） | 见 [ADR-0006](adr/0006-speckit-three-host-coexistence-and-parallel-features.md) 与 [Spec Kit 说明](../tools/spec-kit/README.md) |

---

## 4. 四目标目录规划表

| 目标标识 | 全局目录（`--scope global`） | 项目级目录（`--scope project`） | 当前 CLI 状态 |
| --- | --- | --- | --- |
| `codex` | `~/.codex/skills` | `<project>/.agents/skills` | 已支持（默认目标 + 一等宿主） |
| `claude` | `~/.claude/skills` | `<project>/.claude/skills` | 已支持（默认目标 + 一等宿主） |
| `antigravity` | `~/.gemini/config/skills` | `<project>/.agents/skills` | 已支持（显式 `--target antigravity` 或 `--all-targets`） |
| `agents` | `~/.agents/skills` | `<project>/.agents/skills` | 已支持（显式 `--target agents` 跨工具共享目录） |

---

## 5. Antigravity 实测结论与待办项

1. **目录软链接发现实测（已完成 · 2026-12-21）**：通过只读核查本机 `~/.gemini/config/skills/` 与当前 Antigravity 会话技能加载列表，实证 `open-code-review -> ../../../.agents/skills/open-code-review` 等目录软链接可被 Antigravity 原生发现加载，且优先级高于 `~/.agents/skills/`。据此 Feature `009` 正式采用 ADR-0005 方案 A（无状态直连软链接）。
2. **`skills.json` 备选清单方案（保留备选）**：仅当未来 Antigravity 版本改变目录软链扫描行为时按 ADR-0005 启用。
3. **`disable-model-invocation: true` 行为实测（待验证 · 留待真实宿主专项实测）**：尚未在真实 Antigravity 中对 `user-invoked` Skill（如 Feature `019` 引入的 `grill-with-docs` 与 `to-prd`）做隐式拒触发专项实测，兼容性矩阵继续诚实标注为“尚未确认”，并在所有 `user-invoked` Skill 正文首段保留显式人工确认与只读/拒发单护栏兜底。
4. **内置 Slash Command 同名避让（已落地 · Feature `019`）**：Antigravity 官方内置 `/grill-me` 命令，自定义同名 Skill 无法保证跨版本稳定覆盖或预期优先级，故本仓仅分发融合完整决策树与受控领域文档能力的 `grill-with-docs`，不分发同名 `grill-me`。

---

## 6. Skill Studio 平台宿主适配与未核实外部能力诚实边界（PRD `U-01`～`U-07` / `FR-024`）

对照 [Skill Studio PRD](skill-studio/PRD.md) 第 9.2 节与项目宪章第三、五原则，平台软件与本文档对以下 7 项依赖外部宿主或运行环境实证的能力严格执行诚实标注与保守防御策略，**绝不在缺乏真实会话证据时宣称“已全面支持”或以估算值冒充实测结果**：

| PRD 编号 | 外部能力事项 | 当前实证状态 | Skill Studio 引擎、界面与 CLI 的诚实处置边界 |
| --- | --- | --- | --- |
| **`U-01`** | 三个宿主的实际加载及完整优先级细则 | **部分已实证 / 其余尚未确认**（仅实证 Antigravity 全局 `~/.gemini/config/skills/` 优先于 `~/.agents/skills/`，三端跨项目/全局完整热重载与同名遮蔽全矩阵尚未逐一在真实会话实证） | 严格区分 `installState`、`enableState` 与 `hostLoadState`：仅对已实证的 Antigravity 全局遮蔽标记 `hostLoadState: "shadowed"`，其余缺乏宿主实时会话证据时固定输出 `hostLoadState: "unknown"`（界面显式展示“未知”） |
| **`U-02`** | 真实 Skill 调用记录的可获取性 | **尚未确认**（三端宿主目前均无统一、稳定公开的本地 Skill 调用计数协议） | `ReviewRecord.verifiedInvocationState` 默认固定为 `"unknown"` 且禁止写入伪造调用时间；定期回顾清单仅依据可核实的收藏、查看、版本更新与人工复核时间提示，绝不凭文件访问时间猜测调用频率 |
| **`U-03`** | 第三方工具遗留安装的来源信息 | **尚未确认 / 按证据分级**（外部手动复制或不同社区工具遗留目录缺乏统一元数据标准） | 外部溯源严格输出 `"verified" \| "probable" \| "unverified"` 三档可信度：仅当存在可核实 `.git` 远端/提交或可校验锁文件证据时才标为 `"verified"`；**仅凭目录同名一律固定为 `"unverified"`**，禁止当作已确认来源执行上游检查 |
| **`U-04`** | GitHub 指定版本获取与匿名限流/历史重写限制 | **需要适配**（受 GitHub API/Git 匿名速率限制、私有仓权限及上游强推删库影响） | 默认复用本机系统 Git/SSH/`gh` 与系统钥匙串（零明文落盘）；限流或断网时明确标记 `"check-failed"`（严格区分于 `"up-to-date"`）并完整保留本地当前可用版本；`backup restore --from-lock` 无法获取锁定版本时立即报错中止，严禁静默替换为上游最新版 |
| **`U-05`** | 两层组合工作流跨三端宿主的自动子调用执行可靠性 | **尚未确认**（Tier 2 导出包结构与 Tier 3 `evals` Schema 已通过校验，但不同宿主对嵌套子 Skill 的自动调度能力存在差异且待真实宿主会话逐端实测） | 严格区分管理层依赖编排与运行期模型执行：启用时将展开依赖去重安装至目标目录，并在编译生成的标准 `SKILL.md` 中强制写入阶段输入输出、人工确认门禁及**宿主不支持自动子调用时的停机回退护栏** |
| **`U-06`** | 桌面应用打包与跨系统兼容性 | **macOS 本机打包已验证 / 跨系统与公证分发待验证**（已在当前 macOS 开发环境验证 Electron `.app` 打包与沙箱冷启动；Apple Developer 公证签名、跨 macOS 大版本兼容及后续 Windows/Linux 桌面安装包尚未做多机实证） | 首期桌面端仅声明支持 macOS 本地构建与验收，核心引擎与 `skill-studio` CLI 兼容 macOS/Linux；Windows 桌面支持明确列为后续扩展计划 |
| **`U-07`** | Git 认证及跨环境同步可用性 | **需要适配**（依赖用户本机 SSH Agent、Git Credential Helper、GPG 签名或企业代理环境配置） | Git 同步定位为纯可选增强（非 Git 普通目录 100% 无感可用）；所有 `git` 子进程强制 `execFile` 参数数组（`shell: false`）与 `GIT_TERMINAL_PROMPT=0` 防挂起，剥离日志中的内嵌 URL 凭据，且遇到复杂合并冲突立即返回退出码 `4` 安全停机交由外部专业 Git 工具处理 |
