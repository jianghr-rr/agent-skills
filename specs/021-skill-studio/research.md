# Phase 0 Technical Research: Skill Studio (`021-skill-studio`)

**Date**: 2026-12-30  
**Spec**: [spec.md](spec.md) · **PRD**: [docs/skill-studio/PRD.md](../../docs/skill-studio/PRD.md) · **Constitution**: `v2.0.0`

本文档汇总 `021-skill-studio` 规划阶段的全部技术选型、关键架构权衡与待决工程参数收敛结论，确保 `plan.md` 中不存在任何未决 `NEEDS CLARIFICATION`。

---

## R-01：桌面应用运行时与双入口共享引擎架构

- **Decision**: 采用 **Electron（Node.js `>= 22.13` 主进程 + `electron-vite` 构建 + `electron-builder` macOS `.app` / `.dmg` 打包）+ React 19 + TypeScript** 作为桌面端技术栈；将全部核心业务规则下沉至纯 Node.js ESM 包 `@skill-studio/engine`，由桌面主进程（Main Process）与命令行包 `@skill-studio/cli` 在进程内直接调用同一套引擎 API，渲染进程（Renderer）仅通过经 Zod 强校验的 `contextBridge` 类型化 IPC 通道与主进程通信。
- **Rationale**:
  1. **100% 跨入口引擎一致性（`AC-27` / 宪章原则 VI）**：当前仓库已具备成熟的 Node.js `>= 22.13` TypeScript 多宿主路径解析、软链接归属核验与静态校验基础（`src/hosts/`、`src/validators/`）；Electron 主进程与 CLI 同为 Node.js 运行时，直接共享 `@skill-studio/engine`，零跨语言逻辑重复、零 Sidecar 进程通信失步。
  2. **原生桌面能力与可测试性完备**：原生支持系统目录选择器、唤起外部编辑器、macOS Keychain 凭据保护（`safeStorage` / 系统 `security` 命令），且可通过 **Playwright Electron（`_electron.launch`）** 在完全隔离的临时目录（注入临时 `HOME` 与 `SKILL_STUDIO_APPDATA_DIR`）中自动化执行用户可见界面状态 + 文件系统断言的端到端验收（`E2E-01`～`E2E-11`）。
- **Alternatives considered**:
  - **Tauri v2（Rust 主进程 + WebView）**：若用 Rust 重写管理引擎将导致与现有 TypeScript 校验/宿主代码割裂或维护两套规则；若打包 Node.js Sidecar 二进制则引入双工具链（Rust/Cargo + Node）、跨进程启动竞态与额外签名复杂度，违反 KISS 原则。
  - **本地常驻 Web 服务 + 浏览器打开**：缺乏独立桌面软件生命周期与原生目录/外部编辑器交互体验，且容易遗留后台端口进程，不符合 `US-01` 与“退出后零后台驻留”（`FR-011`）要求。

---

## R-02：过渡期同仓物理隔离工作区布局与存量资产保护（解除 `B-02` / `FR-026`）

- **Decision**: 在 `pnpm-workspace.yaml` 中采用多包物理隔离结构：`packages/shared`、`packages/engine`、`packages/cli`、`apps/desktop` 与过渡期保留的 `skills/*` 并存；保留现有 `src/`、`tests/`、`evals/` 与 `pnpm verify` 链路在过渡期内继续守护 `frontend-init`、`logging`、`brainstorming`、`grill-with-docs`、`to-prd` 五个存量 Skill 零回归；待 `P1`、`P2` 完成后依据显式迁移清单将存量 `skills/*` 导出至独立个人资产库并收口旧管理脚本。
- **Rationale**:
  1. 严格满足宪章 `v2.0.0` 过渡期共存门禁：开发桌面端与新引擎期间不触碰任何存量 `skills/<name>/` 文件及开发者已生效的宿主软链接。
  2. 保持轻量原生 `pnpm -r` 脚本编排，不引入 Turborepo / Nx 等重型构建编排器。
- **Alternatives considered**:
  - **直接在现有 `src/` 内混写桌面端与新资产库引擎**：会破坏现有单仓 `skills:validate` / `skills:install` 契约，增加存量回归风险。
  - **立即新建外部仓库并强制迁出 `skills/*`**：在新平台的导入、接管与备份恢复能力尚未经过隔离验收前执行拆仓，违反 `B-02` 安全迁移前提。

---

## R-03：四层数据物理落盘、独立资产 ID 与同名资产物理组织（`FR-002`、`FR-003`、`FR-014`）

- **Decision**:
  1. **独立资产身份标识**：统一采用字典序可排序、URL/路径安全的 `ast_<ulid>`（如 `ast_01J...`）作为资产全局唯一 ID；稳定快照采用 `snap_<ulid>`，资产库采用 `lib_<ulid>`。
  2. **第一层 · 用户资产库（`<library-root>/`，纯文本 Git 友好文件）**：
     - `skill-studio.library.json`：资产库元信息（`schemaVersion`、`libraryId`、`name`）。
     - `sources.json`：已登记/关注的 GitHub 与本地目录来源声明（键序稳定排序，便于 Git Diff）。
     - `library-assets.json`：受管资产清单（记录 `assetId`、`skillName`、`kind`、相对源码路径或外部锁引用、更新策略、可移植工作流依赖槽位声明）。
     - `collections.lock.json`：已收藏第三方原版的精确上游来源、子路径、锁定提交 SHA、子目录树摘要（`treeSha256`）与锁定时间。
     - 自研/改编/组合源码目录：首个使用 `<skill-name>` 的源码资产默认存放于标准扁平路径 `<library-root>/skills/<skill-name>/SKILL.md`（保持脱离 Skill Studio 时的原生标准可发现性）；当资产库内存在第二个及以上同名自研/改编/组合变体时，存放于 `<library-root>/variants/<asset-id>/<skill-name>/SKILL.md`（叶子目录名始终等于 `<skill-name>`，确保软链或导出时满足 `agentskills.io` 目录名与 Frontmatter `name` 一致要求）。
  3. **第二层 · 应用受管存储（`$SKILL_STUDIO_APPDATA_DIR/managed-store/`，不入用户资产库 Git）**：
     - 第三方受管原版内容：`external/<asset-id>/revisions/<tree-sha256>/<skill-name>/`，配合原子生效软链指针 `external/<asset-id>/current/<skill-name>`。
     - 自研/改编稳定快照：`snapshots/<asset-id>/versions/<snapshot-id>/<skill-name>/`，配合原子生效软链指针 `snapshots/<asset-id>/current/<skill-name>`。当宿主按默认稳定模式启用自研/改编资产时，宿主软链接指向 `snapshots/<asset-id>/current/<skill-name>`（编辑开发目录 `<library-root>/skills/<skill-name>` 时稳定端内容漂移为 0%；发布新快照或回退旧快照时仅原子切换 `current` 指针，宿主无需重建链接即可生效）；仅当作者显式将“开发资产”启用至测试项目作用域时，才直接软链至开发源码目录。
     - 隔离暂存区：`staging/<operation-id>/`，用于上游下载解压、边界安全校验、接管前原件备份与备份包校验。
  4. **第三层 · 本地个人数据（`$SKILL_STUDIO_APPDATA_DIR/state/personal.sqlite`）**：
     - 采用 Node.js `>= 22.13`（及 Electron 内置 Node 22）原生内置模块 `node:sqlite`（`DatabaseSync`），开启 `PRAGMA journal_mode = WAL;` 与 `PRAGMA busy_timeout = 5000;`，配合写操作文件互斥锁，存储已登记资产库列表（唯一 `is_active = 1`）、登记项目目录、个人中文名称/分类/标签/备注/归档标记（支持中文检索且与上游升级彻底隔离）、回顾与已核实调用摘要、本机工作流依赖 `assetId` 绑定、候选更新/跳过记录、已知受管启用路径提示与操作审计日志。
  5. **第四层 · 现场文件系统与无凭据独立离线备份包（`.skillstudio-backup.tar.gz`）**：
     - 宿主启用状态始终通过现场 `lstat + readlink + realpath` 实时核验（支持区分“当前活动库受管”“本机其他已登记库受管”“未接管外部链接”“未接管外部实体目录”及失效链接）。
     - 离线备份包内含 `backup-manifest.json`（含全文件 SHA-256 清单）、资产库声明与源码、受管存储当前生效及历史快照文件、个人中文元数据与绑定导出 JSON，严格剥离一切认证凭据。
- **Rationale**: 将需要跨机 Git 协作的声明/源码（纯文本 JSON + Markdown）与本机高频检索状态（原生 `node:sqlite`，零 C++ 原生编译依赖）及不可变版本快照（内容寻址目录 + 原子指针）分层解耦，彻底满足 `FR-002`、`FR-003`、`FR-014`、`FR-020` 与 `AC-27`。
- **Alternatives considered**:
  - **把所有资产内容与配置全部塞入单一 SQLite 数据库**：破坏用户资产库的可读性、可移植性与 Git 协作能力，违背 `User Owned` 与 `Portable` 原则。
  - **引入 `better-sqlite3` 或 Prisma 原生二进制驱动**：需要针对宿主 Node 与 Electron ABI 分别重编译原生模块（`electron-rebuild`），增加构建脆弱性；Node 22+ 内置 `node:sqlite` 零外部二进制依赖即可满足单机个人资产库（百至千级 Skill）毫秒级读写。

---

## R-04：GitHub 来源单资产粒度更新检测与零落盘凭据链路（`FR-006`、`FR-010`）

- **Decision**:
  1. **单资产子路径摘要比对**：对 GitHub 来源（`https://github.com/<owner>/<repo>`，可选分支/Tag 与子路径），通过 Git Trees 接口或 `execFile("git", ...)` 稀疏元数据查询获取目标分支的目录树，仅计算被收藏 Skill 所在子目录树的内容摘要（`subtreeSha` / 规范化文件列表 SHA-256）。仅当该 Skill 子目录摘要与当前生效版本不一致时才生成候选更新，同仓其他 Skill 或无关文件的提交不会触发误报（`AC-13`）。
  2. **认证凭据优先级与零落盘保护**：
     - 优先级 1：从操作系统原生安全凭据库按需读取用户可选配置的 GitHub PAT（macOS 下主进程通过 Electron `safeStorage` / CLI 与引擎统一通过 `execFile("/usr/bin/security", ["find-generic-password", ...])` 访问系统钥匙串；Linux 下支持 `secret-tool` / Libsecret）；
     - 优先级 2：复用本机已登录的 `gh auth token`（若存在且可用）或通过 `execFile("git", ...)` 走用户本机 SSH Agent / Git Credential Helper；
     - 优先级 3：公开仓库匿名请求，若遇到 HTTP `403/429` 限流或网络断连，明确分类为 `CHECK_FAILED (RATE_LIMITED / UNREACHABLE)`，保留当前生效版本且绝不混淆为“已是最新”（`AC-13`）。
     - 任何令牌仅驻留内存用于当次请求头，严禁写入日志、SQLite、JSON 配置、资产库或离线备份包。
- **Rationale**: 兼顾多 Skill 大仓（如 `anthropics/skills`、`obra/superpowers`、`mattpocock/skills`）的精准单包变更识别与开发者本机零配置认证体验。
- **Alternatives considered**:
  - **每次检查更新完整 `git clone` 整个上游仓库**：网络与磁盘开销过大，且仅比较仓库级 `HEAD` commit SHA 会在多 Skill 仓库中频繁产生虚假更新提醒。

---

## R-05：外部安装溯源分级、无损导入（`Import`）与显式接管（`Adopt`）事务协议（`FR-008`、`FR-009`）

- **Decision**:
  1. **三档来源可信度分级**：
     - `verified`（已核实）：存在可验证的本地 Git 仓库远端 + 提交/目录树匹配，或存在带明确上游仓库 URL 与精确哈希的第三方锁文件证据；允许在用户授权后执行只读更新检查。
     - `probable`（线索推测）：存在部分元数据或指向本地非标准仓库软链，但缺少精确版本证据；提示用户人工确认来源后方可关联上游。
     - `unverified`（未核实）：仅有目录名或 `SKILL.md` 的 `name` 与某公开 Skill 相同；严格禁止标记为“来源已确认”（`AC-11`）。
  2. **接管黑名单与两阶段可回滚接管协议**：
     - **硬性拒接管集合**：本仓库及任意工作区内的研发工具技能（`speckit-*`）、宿主系统内置目录、只读系统路径、归属不明的悬空对象、或仍受其他无法安全解除的宿主声明式清单强绑定的条目。
     - **接管原子流程**：生成迁移计划预览 → 用户显式确认 → 将原宿主路径实体或软链完整备份至 `staging/adopt-rollback/<op-id>/` → 若与已核实上游原版存在本地文件差异则默认作为 `adapted`（本地改编资产）写入用户资产库并生成初始稳定快照（若完全一致则可作为 `external` 存入受管存储并写入锁清单）→ 原子切换原宿主路径为指向新受管源的软链接并核验 `realpath` → 任一步骤异常立即从 `adopt-rollback` 完整恢复原宿主现场（`AC-12`）。
- **Rationale**: 将宪章第四条的 `Adopt` 三项准入红线转化为确定性可测试的状态机与回滚协议。
- **Alternatives considered**:
  - **原地直接移动目录后若失败由用户手工恢复**：一旦跨卷移动或权限报错会导致宿主原有可用 Skill 丢失，违反 `Recoverable` 与 `Explicit Changes` 原则。

---

## R-06：两层组合工作流 DAG 编译与手写/可视化双模式冲突保护（`FR-016`、`FR-017`、`FR-018`）

- **Decision**:
  1. **双模式权威源码分离**：
     - **手写模式（`authoringMode: "handwritten"`）**：资产目录下的 `SKILL.md` 为唯一正文权威源，同目录可选 `skill-workflow.json` 仅声明可移植依赖槽位（`dependencies`），平台绝不自动重写 `SKILL.md` 正文。
     - **可视化模式（`authoringMode: "visual"`）**：同目录下的 `workflow.spec.json`（定义有序阶段列表、阶段目标、输入输出、停止条件、人工确认门禁、可移植依赖槽位及片段引用）为权威配置源，确定性编译生成无任何私有语法的标准 `SKILL.md`，并在 `workflow.spec.json` 中记录上次生成产物的 `generatedSkillMdSha256`。当用户在外部编辑器直接修改了 `SKILL.md` 导致当前文件摘要与 `generatedSkillMdSha256` 不一致时，可视化保存前强制暂停覆盖、展示双向差异，供用户选择“采纳外部修改并切换为手写模式”或“保留结构化配置重新生成”（`AC-23`）。
  2. **两层组合嵌套与 DAG 判定算法**：
     - 定义普通非组合资产 `compositeLayer = 0`；组合工作流 `W` 的层级 `compositeLayer(W) = 1 + max(0, ...deps.filter(isComposite).map(compositeLayer))`。
     - 保存绑定与启用预检时先执行有向图环检测（DFS 三色标记），发现环路立即拒绝并输出环路路径；再计算 `compositeLayer(W)`，凡 `compositeLayer(W) > 2`（即出现第三层组合嵌套）立即拒绝并输出超层引用链（`AC-20`）。
  3. **可移植依赖槽位与本机资产 ID 绑定分离**：
     - `workflow.spec.json` / `skill-workflow.json` 中仅声明可移植依赖槽位（如 `{ slotKey, skillName, preferredSourceHint? }`），随用户资产库跨环境移植；
     - 本机 `personal.sqlite` 的 `workflow_bindings` 表记录 `(workflowAssetId, slotKey) -> boundTargetAssetId`。当资产库中匹配 `skillName` 的候选资产 `>= 2` 个时，未完成人工显式绑定前状态为 `UNBOUND_AMBIGUOUS`，启用预检整批阻断，严禁自动猜测绑定（`AC-19`）。
- **Rationale**: 既满足工作流拖拽编排体验与严格两层 DAG 约束，又确保编译产物就是一个纯粹的标准 `SKILL.md` 目录，复制到任何没有安装 Skill Studio 的机器上都能直接被三大宿主读取使用。
- **Alternatives considered**:
  - **在 `SKILL.md` 内嵌入私有模板标记做双向 AST 往返解析**：Markdown 自由文本双向解析极易损坏用户手写提示词格式，分离 `handwritten` 与 `visual` 权威源并用 SHA-256 摘要保护外部编辑更稳健可靠。

---

## R-07：可配置运行参数初始工程默认值（回应 PRD §9.3）

- **Decision**: 所有周期与容量参数均集中定义于应用偏好配置（`Settings` 可随时修改，不在业务规则中硬编码不可改常量），首期采用保守、无打扰的初始工程默认值：
  - **应用运行期异步检查周期**：默认 `6 小时`（可选 `1 小时 / 6 小时 / 24 小时 / 仅手动`）；仅在桌面应用启动发现距上次检查超期、以及窗口保持打开期间按周期后台低优先级触发，退出应用后零驻留进程。
  - **稳定快照历史保留策略**：当前生效快照、被锁定或被回退引用的快照永久保留；未被引用的历史稳定快照默认每资产保留最近 `20` 个（用户可调或改为不限，清理前支持预览）。
  - **定期回顾提醒阈值**：默认将超过 `30 天` 未查看、未人工复核且无已核实调用/更新动作的未归档资产纳入回顾清单（阈值用户可调）。
  - **离线完整备份策略**：默认由用户在“备份与恢复”中按需一键导出（并在执行高危批量接管前提示建议备份），可选开启应用启动时的本地自动归档备份提示。
- **Rationale**: 既避免将未经用户授权的激进轮询或自动删快照策略写死，又为实现与自动化测试提供明确、可配置的初始工程契约。
- **Alternatives considered**:
  - **高频轮询（如每 5 分钟检查 GitHub）**：极易耗尽 GitHub 接口配额并造成无谓网络请求。

---

## R-08：配套架构决策记录（ADR）演进映射（回应宪章 v2.0.0 Governance）

- **Decision**: 严格遵守“历史 ADR 只追加不篡改原文”规则，在 Milestone 1（`P1`）工程初始化阶段于 `docs/adr/` 新增三份配套 ADR，明确对既有 ADR 的继承与局部替代关系：
  1. **`ADR-0009`（软件与资产库分离、独立资产 ID 及四层数据存储架构）**：继承 `ADR-0001`、`ADR-0002` 对对外导出标准 Skill 扁平自包含与零运行时依赖的要求；局部替代“全仓唯一 `skills/<name>` 名称主键”与“`pnpm-workspace.yaml` 仅限 `skills/*`”的历史限制。
  2. **`ADR-0010`（扩展受管来源、受管同名原子切换与显式外部接管安全协议）**：继承 `ADR-0003`、`ADR-0005` 的三端路径适配、同物理目录去重及现场 `lstat + readlink + realpath` 核验机制；扩展合法受管源至用户资产库、应用受管存储与稳定快照，并定义受管同名一步切换与外部 `Adopt` 可回滚准入协议。
  3. **`ADR-0011`（Electron 桌面应用与 CLI 共享 Node.js 核心管理引擎架构）**：锁定双入口同进程复用 `@skill-studio/engine`、类型化 IPC 桥接及 Playwright Electron + 隔离文件系统端到端测试边界。
- **Rationale**: 履行宪章 `v2.0.0` Governance 条款与 `FR-027`，保证仓库架构演进脉络完整可追溯。
- **Alternatives considered**:
  - **直接覆盖改写 `ADR-0001`～`ADR-0003`**：破坏历史架构决策审计轨迹，违反仓库 ADR 只追加原则与 `FR-011` 治理约定。
