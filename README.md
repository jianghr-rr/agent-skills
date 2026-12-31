# Skill Studio & agent-skills

**Skill Studio** 是一款**本地优先（Local-First）**的个人 AI 技能管理平台（macOS 桌面应用 + 命令行工具 `skill-studio`），帮你把分散在不同仓库和电脑目录里的 [Agent Skills](https://agentskills.io) 收拢到一处，统一管理并一键开启到 **OpenAI Codex**、**Anthropic Claude Code** 和 **Google Antigravity**。

- **无需云端账号、不强制绑定 Git**：选一个普通本地文件夹就能建自己的技能库，数据 100% 留在你本机。
- **软件与个人资产分离**：换电脑或升级软件不会弄丢你的技能，随时可导出零凭据离线备份包。
- **安全可逆**：所有操作先体检或预览确认，绝不擅自覆写你原有的文件夹，也不会把来源仓库一股脑塞进工具目录。

> 仓库内同时保留了 5 个可脱离管理端独立使用的跨项目通用 Skill（`brainstorming`、`grill-with-docs`、`to-prd`、`frontend-init`、`logging`）。

[30 秒看懂工作方式](#30-秒看懂工作方式) · [5 分钟快速上手](#5-分钟快速上手) · [核心功能亮点](#核心功能亮点) · [内置通用 Skills](#内置通用-skills) · [常见问题](#常见问题) · [开发与目录结构](#开发与目录结构)

---

## 30 秒看懂工作方式

用 **“进货 → 入库 → 上架使用 → 跟踪更新”** 四步就能完全理解 Skill Studio：

```text
1. 来源（从哪进货）  ──▶  2. 技能库（私人仓库）  ──▶  3. 应用工具（一键开关）  ──▶  4. 更新中心（升级回滚）
```

1. **来源**：登记 GitHub 仓库或本地技能文件夹，点 **「添加并扫描」**，按需勾选 **「加入技能库」**。
   - 加入技能库前会自动做安全体检；**不会改动原目录**，也**不会自动安装到任何 AI 工具**。
2. **技能库**：你的私人技能仓库，集中阅读完整 Markdown 说明书、写中文名称/分类/标签/备注，或新建/编辑自己的技能。
   - **收藏原版（只读）**：用于干净地跟踪上游更新，避免改动冲突。
   - **我的修改版（可编辑）**：点击另存为修改版后，独立复制一份存在你的技能库文件夹（`<你的技能库>/skills/<技能名>`）里，随便改草稿，满意后再点 **「保存为正式版」**。
3. **应用工具**：把技能库里的技能按 **全局**（所有项目通用）或 **单个业务项目** 一键开启到 Codex、Claude Code、Google Antigravity；还可以把常用技能存成 **「常用技能组合」**，新项目一键配齐。
4. **更新中心**：来源有新版本时，可查看改动对比、一键升级或随时回滚，绝不覆盖你写的个人中文备注。

---

## 5 分钟快速上手

环境要求：**Node.js >= 22.13**、**Git**、**[pnpm](https://pnpm.io/installation) 11.5.2**。

### 1. 安装依赖并启动桌面端

```bash
git clone https://github.com/jianghr-rr/agent-skills.git
cd agent-skills
pnpm install --frozen-lockfile
pnpm studio:build
pnpm studio:desktop:dev
```

*(如需打包 macOS 独立 `.app` 应用，可运行 `pnpm --filter @skill-studio/desktop run build:mac`。)*

### 2. 创建你的个人技能库

首次打开桌面端，在 **「概览」** 页顶部：
1. 选择 **「创建全新资产库」**；
2. 点击 **「选择目录...」**，在本代码仓库**之外**选一个打算长期保留的普通文件夹（例如 `~/my-skill-library`）；
3. 填一个好记的名称（如 `主力技能库`，之后随时可重命名），点击 **「创建并激活资产库」**。

### 3. 导入技能并开启到 AI 工具

1. **添加来源并加入技能库**：打开左侧 **「来源」**，填入 GitHub 仓库地址或选一个本地技能文件夹 → 点 **「添加并扫描」** → 勾选需要的技能点 **「加入技能库」**。
   - 想导入本仓库自带的 5 个通用技能，直接把本仓库目录添加为本地来源勾选即可。
2. **一键开启到 AI 工具**：
   - 方式 A：在左侧 **「技能库」** 点开某个技能，直接在顶部「原地一键开关」里打开 **OpenAI Codex / Claude Code / Google Antigravity**；
   - 方式 B：在左侧 **「应用工具」** 矩阵里批量开关，或登记常用业务项目按项目开启。
3. **新开对话生效**：开启完成后，在对应的 AI 工具里**新建一个对话窗口**即可直接使用。

---

## 核心功能亮点

- **三端统一支持**：兼容 OpenAI Codex（`~/.codex/skills/`）、Claude Code（`~/.claude/skills/`）、Google Antigravity（`~/.gemini/config/skills/`）及共用目录（`~/.agents/skills/`），自动识别共用目录并弹窗提醒联动影响。
- **全生命周期安全体检**：入库与保存正式版前自动执行三档检测（致命结构错误硬拦截、高风险脚本/密钥线索需显式确认、跨端兼容提醒），全程零脚本执行。
- **环境健康检查与清理**：左侧 **「健康检查」** 默认只读排查 7 类环境问题；支持一键安全清理「原文件已丢失的失效连接」，以及对电脑原有外部技能执行「复制副本」「预览并接入管理」或带二次确认的外部清理。
- **对话窗配套「技能管家」**：在「概览」或「设置」一键添加内置 `skill-studio-assistant` 并开启后，可直接在新对话中输入 `/skill-studio-assistant` 用自然语言查库、做体检或预览开关常用组合（删除等高危动作一律引导回桌面端亲自确认）。
- **业务项目 Spec Kit 一键配置**：在「应用工具 → 常用业务项目列表」中一眼查看每个项目的 Spec Kit 就绪状态，支持预览命令后一键为新项目配置 `.specify/` 与三端共享的 `speckit-*`；对已有项目的 `speckit-*`，也支持在「健康检查」底部不改原文件、强制改名 **「另存为二改副本...」** 进个人技能库。
- **无凭据离线备份 & 可选 Git 同步**：在「设置」中支持导出/恢复零凭据离线完整备份包（自动剥离凭据并校验 SHA-256），也可按需使用 Git 同步助手勾选文件提交推送。
- **桌面端与命令行共享同一套核心引擎**：命令行入口 `pnpm studio:cli -- --help`（打包后为 `skill-studio`）与桌面端行为 100% 一致。

---

## 内置通用 Skills

本仓库 [skills/](skills/) 目录中附带了 5 个跨项目通用 Skill，既可以通过 Skill Studio 收藏管理，也可以直接用仓库命令行或手动复制单独使用：

| 你想做什么 | Skill | 版本 | 触发方式 |
| --- | --- | --- | --- |
| 想法还不明确，需要厘清需求、比较方案和取舍 | [brainstorming](skills/brainstorming/SKILL.md) | 0.1.0 | 可自动触发 |
| 已有方案，想结合代码追问业务规则、权限和边界条件 | [grill-with-docs](skills/grill-with-docs/SKILL.md) | 0.1.0 | 显式调用 |
| 已有评审结论，需要整理为标准 9 节产品需求文档（PRD） | [to-prd](skills/to-prd/SKILL.md) | 0.1.0 | 显式调用 |
| 创建 React/Vue 项目、只读审计现有前端工程或补齐配置 | [frontend-init](skills/frontend-init/SKILL.md) | 0.7.0 | 可自动触发 |
| 设计结构化日志、检查敏感脱敏、关联请求或排查采集问题 | [logging](skills/logging/SKILL.md) | 0.2.0 | 可自动触发 |

### 独立命令行安装示例（不启动桌面端时）

```bash
# 预览并全局安装 brainstorming 到 Codex（可换为 claude / antigravity）
pnpm skills:install brainstorming --target codex --dry-run
pnpm skills:install brainstorming --target codex

# 仅安装到指定业务项目（三端共享）
pnpm skills:install brainstorming --scope project --project ../my-app --all-targets

# 查看状态与健康检查
pnpm skills:list --all-targets
pnpm skills:doctor
```

在对应 AI 工具的新对话中调用方式：
- **Codex**：`$brainstorming 帮我梳理订单批量导出需求并比较方案`
- **Claude Code**：`/brainstorming 帮我梳理订单批量导出需求并比较方案`
- **Google Antigravity**：`/brainstorming ...` 或直接说 `请使用 brainstorming ...`

---

## 常见问题

**1. 刚开启了技能，为什么当前聊天窗口里搜不到？**  
大多数 AI 工具只在**新建会话**时重新读取技能目录。在 Skill Studio 里打开开关后，到对应工具里新开一个对话即可生效（在 Antigravity 里用 `/` 触发技能，而不是引用文件的 `@`）。

**2. 「我的修改版」文件存在哪里？会不会改坏原来的文件夹？**  
不会改坏原文件夹。「我的修改版」会独立复制一份到你的个人技能库目录（如 `~/my-skill-library/skills/<技能名>`），在技能详情页点右上角 **「打开所在目录」** 即可在访达里直接查看。

**3. 为什么拉取 GitHub 来源时提示认证失败？**  
可以在左侧 **「设置 → GitHub 访问认证」** 展开说明：
- 若使用 `gh-cli`，在终端执行 `gh auth login` 刷新登录态即可；
- 或生成一个细粒度 GitHub PAT（公开仓库选 `Public Repositories (read-only)`，私有仓库勾 `Contents: Read-only`），填入保存至系统钥匙串（绝不明文落盘或进备份包）。

**4. 为什么「工具识别状态」常显示为「未知」？**  
这是 Skill Studio 的**诚实边界设计**，并不是报错。磁盘上建好链接后，外部 AI 工具是否已在某个已开会话中实际加载无法 100% 探测，因此如实显示「未知」。

**5. 为什么不要直接挪走项目里的 `speckit-*`？**  
`speckit-*` 是依赖当前项目 `.specify/` 模板与脚本运行的**项目级研发工具**，由 Spec Kit 管理；如需拿它改造成个人通用技能，在「健康检查」底部点 **「另存为二改副本...」** 改个新名字即可，原项目零影响。

---

## 开发与目录结构

| 目录 | 说明 |
| --- | --- |
| [packages/shared/](packages/shared/) | `@skill-studio/shared`：共享类型、错误码、IPC 通道与 Zod 校验契约 |
| [packages/engine/](packages/engine/) | `@skill-studio/engine`：桌面端与 CLI 共享的纯 Node.js 核心管理引擎 |
| [packages/cli/](packages/cli/) | `@skill-studio/cli`：`skill-studio` 命令行入口 |
| [apps/desktop/](apps/desktop/) | `@skill-studio/desktop`：Electron + React 19 本地桌面应用 |
| [skills/](skills/) | 过渡期共存的 5 个通用 Agent Skills |
| [evals/](evals/) | 模型行为评估用例 |
| [tests/](tests/) | 引擎单测、CLI 一致性测试、导出独立性测试与 Electron 沙箱 E2E 测试 |
| [docs/](docs/) · [specs/](specs/) | 架构设计、ADR、PRD、存量迁出手册与 Spec Kit 功能规格 |

### 常用开发命令

```bash
pnpm studio:build                            # 构建全部子包与桌面端
pnpm studio:desktop:dev                      # 启动桌面端开发环境
pnpm studio:cli -- --help                    # 运行 skill-studio CLI
pnpm test:e2e                                # 在隔离临时沙箱运行 Electron E2E 测试
pnpm verify                                  # 全仓门禁：check -> typecheck -> test -> build -> validate
./specifyw integration status                # 检查本仓 Spec Kit 受管集成完整性
```

### 延伸文档

- [Skill Studio PRD](docs/skill-studio/PRD.md) · [基础管理模块升级 PRD](docs/skill-studio/foundations-v2-prd.md) · [存量迁出与回滚手册](docs/skill-studio/migration-plan.md)
- [总体架构](docs/architecture.md) · [多宿主兼容性矩阵](docs/host-compatibility.md) · [架构决策记录 (ADR)](docs/adr/)
- [Skill 编写规范](docs/skill-authoring.md) · [协作规范](docs/Contributing.md) · [Spec Kit 使用说明](tools/spec-kit/README.md) · [项目宪章](.specify/memory/constitution.md)

## License

[MIT](LICENSE)
