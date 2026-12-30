# agent-skills & Skill Studio

本地优先的个人 Agent Skill 资产管理平台 **Skill Studio**（macOS 独立桌面应用 + macOS/Linux 命令行 `skill-studio` + 共享 Node.js 核心管理引擎），以及过渡期同仓物理隔离共存的 5 个跨项目通用 [Agent Skills](https://agentskills.io)，统一兼容 **OpenAI Codex**、**Claude Code** 和 **Google Antigravity**。

每个通用 Skill 都能脱离管理端单独使用。[Skill Studio 平台概览](#skill-studio-个人资产管理平台) · [快速开始](#快速开始) · [选择 Skill](#选择-skill) · [调用示例](#调用示例) · [安装选项](#安装选项) · [更新与卸载](#更新与卸载) · [常见问题](#常见问题)

## Skill Studio 个人资产管理平台

**Skill Studio** 将个人 Skill 管理软件与用户个人资产库物理分离（无需云端账户、不强制绑定 Git、首期不接入任何 AI/Embedding 服务），桌面端主进程与 `skill-studio` CLI 在进程内共享同一套领域管理引擎 `@skill-studio/engine`：

- **独立资产身份与四层存储**：基于 `ast_<ulid>` 支持多个同名资产（不同来源、本地改编、开发源码与稳定快照）在资产库并存；用户资产库纯文本清单（L1，含随库保存的 `presets.json` 常用技能组合）、应用受管版本与正式版快照存储（L2）、`node:sqlite` 本地个人中文备注/标签/回顾/绑定数据（L3）与现场宿主软链核验及无凭据离线备份包（L4）物理分治。
- **全生命周期安全闭环与双轨三档体检**：来源关注订阅与按需勾选收藏、入库与保存正式版前的三档安全与质量体检（`fatal` 硬拦截、`security` 外部显式勾选风险只读隔离/自建硬拦截、`compat` 跨端兼容提醒）、详情页与工具矩阵原位一键智能开关（无冲突无连带即时生效，有共用目录或同名版本自动弹窗确认）、“常用技能组合（Preset）”增量套用与批量关闭、去隐私 `.zip` 分享包导出与 `.zip` / `skills-lock.json` 安全只入库导入。
- **结构化阅读、中文模板创作与配套“技能管家”**：深浅色双主题与主从分栏工作台、顶部通俗技能说明书概览卡与完整 GFM Markdown 排版阅读器、3 类中文起步模板与草稿文件树增删改名、两层有向无环图（DAG）组合工作流编排、七类只读健康检查（`Doctor`）、零凭据离线完整备份恢复、可选勾选文件 Git 同步助手，以及一键安装至技能库的对话窗配套自管理技能 `skill-studio-assistant`。
- **未核实外部能力诚实边界**：对宿主实际加载细节与真实调用统计等缺乏可靠实证的信息，界面、CLI 与文档统一诚实标记为 `unknown` / `尚未确认`，详见[多宿主兼容性矩阵](docs/host-compatibility.md)、[Skill Studio PRD](docs/skill-studio/PRD.md) 与[核心基础管理模块与通俗化升级 PRD](docs/skill-studio/foundations-v2-prd.md)。

```bash
pnpm studio:build                            # 构建共享契约、管理引擎、CLI 与 Electron 桌面端
pnpm studio:cli -- --help                    # 调用 skill-studio 统一命令行入口（含 audit / preset / share / assistant）
pnpm studio:desktop:dev                      # 启动 Skill Studio 桌面应用开发环境
pnpm test:e2e                                # 在隔离临时沙箱运行 Playwright Electron E2E-01~E2E-13
pnpm --filter @skill-studio/desktop run build:mac  # 打包 macOS 独立桌面应用产物 (.app)
```

> **过渡期共存与存量无损迁出说明**：当前仓库在 `packages/*`、`apps/desktop` 与存量 `skills/*` 间保持物理隔离共存；存量通用 Skill 向独立个人资产库的只读迁出预演与分步回滚流程见[存量迁出方案与回滚手册](docs/skill-studio/migration-plan.md)。

## 快速开始

以在 **Codex** 中使用 `brainstorming` 为例。以下命令在终端执行，需要 Git、Node.js 22.13 或更高版本，以及 [pnpm](https://pnpm.io/installation)（仓库指定 `11.5.2`）。

### 1. 获取仓库

选择一个可以长期保留的目录。CLI 通过软链接让 Agent 读取这里的 Skill，移动或删除仓库会使链接失效。

```bash
git clone https://github.com/jianghr-rr/agent-skills.git
cd agent-skills
pnpm install --frozen-lockfile
```

`pnpm install` 只安装管理工具的依赖。后续所有 `pnpm skills:*` 命令都在这个仓库的根目录执行。

### 2. 安装一个 Skill

下面是全局安装，当前用户的所有项目都能使用。如果只想在一个项目使用，请改用[项目级安装](#只安装到一个项目)。

```bash
# 预览将要创建的链接
pnpm skills:install brainstorming --target codex --dry-run

# 安装并查看状态
pnpm skills:install brainstorming --target codex
pnpm skills:list --target codex
```

找到 `brainstorming` 这一行，看到 `codex:linked-managed` 就表示链接已指向本仓库。使用 Claude Code 或 Google Antigravity 时，把上面三条命令的 `codex` 分别换成 `claude` 或 `antigravity`。

### 3. 在自己的项目中调用

用 Agent 打开你要处理的项目，新建会话，把对应示例发到**对话框**：

| 工具 | 输入示例 |
| --- | --- |
| Codex | `$brainstorming 我想让用户批量导出订单。先帮我厘清需求，再比较几种实现方案。` |
| Claude Code | `/brainstorming 我想让用户批量导出订单。先帮我厘清需求，再比较几种实现方案。` |
| Google Antigravity | `请使用 brainstorming 帮我梳理订单批量导出的需求，并比较几种实现方案。` |

接下来，Agent 会先了解导出量、等待时间等约束，再比较 2–3 种方案并给出建议。你可以在讨论中调整范围，确认方案后再进入实现。

## 选择 Skill

| 你想做什么 | Skill | 版本 | 调用方式 |
| --- | --- | --- | --- |
| 想法还不明确，需要比较方案和取舍 | [brainstorming](skills/brainstorming/SKILL.md) | 0.1.0 | 可自动触发 |
| 已有方案，想结合代码追问业务规则、权限和边界条件 | [grill-with-docs](skills/grill-with-docs/SKILL.md) | 0.1.0 | 显式调用 |
| 已有评审结论，需要整理为 9 节 Markdown 产品需求文档（PRD） | [to-prd](skills/to-prd/SKILL.md) | 0.1.0 | 显式调用 |
| 创建 React 或 Vue 项目、只读审计现有工程或逐步补齐配置 | [frontend-init](skills/frontend-init/SKILL.md) | 0.7.0 | 可自动触发 |
| 设计结构化日志、检查敏感信息脱敏、关联请求或排查采集问题 | [logging](skills/logging/SKILL.md) | 0.2.0 | 可自动触发 |

所有 Skill 都可以点名使用。标为“可自动触发”的 Skill 也可以直接描述任务，由 Agent 判断是否使用。实际触发行为取决于工具和版本，详见[多宿主兼容性](docs/host-compatibility.md)。

## 调用示例

以下示例使用 Codex。换用 Claude Code 或 Google Antigravity 时，先把安装命令中的 `--target codex` 改成 `--target claude` 或 `--target antigravity`，再把提示词中的 `$名称` 改成 `/名称`。Google Antigravity 也可以直接说“请使用 …”。

### 从一个想法到 PRD

接着快速开始的订单导出示例，先在终端补装两个 Skill：

```bash
pnpm skills:install grill-with-docs to-prd --target codex
```

**方案初步确定后**，在对话中让 Agent 对照现有实现追问。如果需要新建会话才能看到刚安装的 Skill，把上一轮的方案摘要一起发过去。

> $grill-with-docs 我们倾向于异步导出。请先查现有订单查询和权限代码，再逐个问我还没定的规则，尤其是导出范围、下载权限和文件过期时间。先不要改文件。

**规则确认后**，把结论整理成可评审的文档：

> $to-prd 根据刚才确认的订单导出方案起草 PRD。把未决问题单独列出，先在对话中预览。

如果已经有评审纪要，可以直接把纪要交给 `to-prd`，无需先运行另外两个 Skill。`grill-with-docs` 默认只读；`to-prd` 默认在对话中预览，写入本地文件时需指定路径，发布到线上工单系统需另行确认。

### 审计前端和日志

```bash
pnpm skills:install frontend-init logging --target codex
```

在目标项目中按需选用：

> $frontend-init 只读审计当前 React 项目的构建、类型检查和 CI 配置。按优先级列出问题，附上对应文件和改进建议。

> $logging 从订单导出接口追踪到后台任务，检查能否用同一个请求标识串起日志，并指出哪些字段可能泄露个人信息。

## 安装选项

### 选择工具和范围

`install`、`list` 和 `uninstall` 默认操作 **Codex 和 Claude Code 的全局目录**。可以用 `--target` 指定一个或多个目标，用 `--scope project` 限定到项目。

| `--target` | 用途 | 全局目录 | 项目根目录下的路径 |
| --- | --- | --- | --- |
| `codex` | OpenAI Codex | `~/.codex/skills/` | `.agents/skills/` |
| `claude` | Claude Code | `~/.claude/skills/` | `.claude/skills/` |
| `antigravity` | Google Antigravity | `~/.gemini/config/skills/` | `.agents/skills/` |
| `agents` | 跨工具共享目录 | `~/.agents/skills/` | `.agents/skills/` |

`--all` 选择全部通用 Skill；`--all-targets` 选择三个工具，不额外选择 `agents`。以下命令按需选一条：

```bash
# 给 Codex 和 Google Antigravity 安装两个 Skill
pnpm skills:install frontend-init logging --target codex,antigravity

# 给 Claude Code 安装全部通用 Skill
pnpm skills:install --all --target claude

# 预览把全部通用 Skill 安装到三个工具的操作
pnpm skills:install --all --all-targets --dry-run
```

### 只安装到一个项目

下面把快速开始中的 `brainstorming` 安装到一个项目，供三个工具共用。只用 Codex 时，将两条命令中的 `--all-targets` 换成 `--target codex`。

把 `../my-app` 换成已存在的项目目录。路径相对于本仓库根目录解析，不能指向本仓库或其子目录。

```bash
pnpm skills:install brainstorming --scope project --project ../my-app --all-targets
pnpm skills:list --scope project --project ../my-app --all-targets
```

Codex 和 Google Antigravity 在项目中共用 `.agents/skills/`，CLI 只创建一份链接。移除这份链接会同时影响两个工具。

### 手动复制单个 Skill

如果希望项目保留一份独立副本，可以把整个 `skills/<名称>/` 目录复制到上表对应位置。例如，复制后应能在目标项目中找到 `.agents/skills/logging/SKILL.md`。

保留同目录下的脚本、参考资料和模板。副本不依赖本仓库的 `node_modules`，运行随附的 `.mjs` 脚本需要 Node.js 22.13 或更高版本。手动复制的目录需要自行更新和删除。

## 更新与卸载

**更新**：在本仓库根目录拉取最新代码。已有链接会指向更新后的内容，无需逐个重装。重新打开 Agent 会话即可加载新版本。

```bash
git pull --ff-only
pnpm install --frozen-lockfile
pnpm skills:list --all-targets
```

**卸载**：沿用安装时的目标和范围。CLI 只移除指向本仓库的受管链接，保留源码、普通目录和外部链接。准备移动仓库时，先卸载，移动后再安装。

```bash
# 卸载快速开始中安装的全局 Skill
pnpm skills:uninstall brainstorming --target codex

# 卸载项目级示例中的 Skill
pnpm skills:uninstall brainstorming --scope project --project ../my-app --all-targets
```

## 常见问题

**安装时显示 `conflict` 或 `aborted`？** 目标目录已有同名文件、目录或其他链接时，CLI 默认中止整批安装。先查看输出中的冲突路径。若要保留冲突项并继续安装其他项，在安装命令后加 `--partial`。

**安装后找不到 Skill？** 用与安装时相同的 `--target` 和作用域运行 `pnpm skills:list`。`missing` 表示该位置没有安装；`linked-managed` 表示链接正常。再确认 Agent 打开的是目标项目，并新建会话。仍找不到时，用以下命令只读检查失效链接、同名冲突和目录优先级：

```bash
pnpm skills:doctor
pnpm skills:doctor --scope project --project ../my-app
```

**为什么列表里没有 `speckit-*`？** CLI 只管理 [skills/](skills/) 下的通用 Skill。`.agents/skills/` 和 `.claude/skills/` 中的 Spec Kit 工具用于开发本仓库，详见 [Spec Kit 使用说明](tools/spec-kit/README.md)。

## 开发与贡献

新增 Skill 前请阅读[新增 Skill 手册](docs/new-skill-playbook.md)和[编写规范](docs/skill-authoring.md)。

| 目录 | 内容 |
| --- | --- |
| [packages/shared/](packages/shared/) | `@skill-studio/shared`：跨端 ULID、错误码与 Zod 运行时契约 |
| [packages/engine/](packages/engine/) | `@skill-studio/engine`：桌面与 CLI 共享的纯 Node.js 四层存储与领域管理引擎 |
| [packages/cli/](packages/cli/) | `@skill-studio/cli`：`skill-studio` 命令行入口与统一 JSON/表格输出 |
| [apps/desktop/](apps/desktop/) | `@skill-studio/desktop`：Electron + React 19 本地优先桌面应用（macOS 首发） |
| [skills/](skills/) | 过渡期共存通用 Skill（`frontend-init`、`logging`、`brainstorming`、`grill-with-docs`、`to-prd`） |
| [evals/](evals/) | 模型行为评估用例和报告 |
| [src/](src/) | 过渡期存量单仓校验与维护命令 |
| [tests/](tests/) | 引擎单测、CLI 跨入口一致性、导出独立性与 Playwright Electron 沙箱 E2E 测试 |
| [docs/](docs/) · [specs/](specs/) | 设计文档、ADR、PRD、存量迁出手册与功能规格记录 |

```bash
pnpm skills:create my-skill --kind guidance  # 创建 Skill 和评估骨架
pnpm skills:validate my-skill --strict       # 严格校验单个 Skill
pnpm skills:version-sync --check             # 检查版本是否一致
pnpm verify                                 # 代码检查、类型检查、测试、构建、严格校验与仓库完整性检查
```

- [开发与发布](docs/Contributing.md) · [协作指令](AGENTS.md) · [项目宪章](.specify/memory/constitution.md)
- [架构设计](docs/architecture.md) · [架构决策](docs/adr/) · [实施路线](docs/roadmap.md)
- [需求探索与 PRD 设计](docs/upstream-req-skills-design.md) · [日志工程指南](docs/logging/README.md)

## License

[MIT](LICENSE)
