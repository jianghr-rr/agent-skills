# Phase 0 Research: Skill Studio 核心基础管理模块完善与通俗化体验升级

**Feature**: `023-studio-foundations-v2` · **Date**: 2026-12-30

---

## R-01 · 双轨三档安全与质量体检引擎（融合旧仓规则与社区生态兼容）

- **Decision**: 在 `@skill-studio/engine` 内新建纯 Node.js 模块 `packages/engine/src/diagnostics/skill-audit-service.ts`，统一暴露 `auditSkillDirectory(skillDir, options)` 与 `auditLibraryAsset(ctx, assetId)`，将检出项严格归为 `fatal`、`security`、`compat` 三档，按“第三方只读资产（`external`）vs 个人可写/导出资产（`native` / `adapted` / `composite`）”双轨执行门禁（见 [ADR-0012](../../docs/adr/0012-dual-track-skill-audit-and-portable-presets.md)）。
- **Rationale**:
  - 旧单仓 `src/validators/skill-validator.ts` 要求存在 `package.json` 且禁止 `${CLAUDE_SKILL_DIR}` 等单宿主语法，直接用于社区 GitHub 原生 `SKILL.md` 会误拦绝大多数合法第三方包；
  - 新引擎 `validateManagedSkillDirectory` 此前仅检查 `SKILL.md` 存在性与基础名称，缺少越界软链、硬编码密钥、危险远程管道执行（如 `curl ... | sh`）与相对链接断链检测；
  - 双轨三档机制既保证任何 `fatal`（缺 `SKILL.md`、Frontmatter 损坏、越界软链/路径穿越）零容忍阻断、自研包 `security` 与规范错误零泄漏，又允许第三方 `compat` 差异温和挂标入库、`security` 风险默认拦截且仅在用户显式勾选风险知情确认（`acknowledgeSecurityRisks: true`）后作为只读资产挂红标入库。
- **Alternatives considered**:
  - *直接从 `packages/engine` import 旧 `src/validators/skill-validator.ts`*：会违反 `@skill-studio/engine` 独立子包构建边界，且旧校验器耦合了仓库根 `skills/` 与 `evals/` 目录布局。

---

## R-02 · 便携式“常用组合（Presets）”存储层与增量套用语义

- **Decision**: 在 `@skill-studio/shared` 新增 `prs_<ulid>` ID 前缀与 `PresetsFileSchema`，将常用组合清单保存在 **L1 用户资产库** `<library-root>/presets.json`（缺省自动视为空列表，并在 `backup-restore-service.ts` 完整离线备份/恢复中自动纳管）；引擎新增 `packages/engine/src/lifecycle/preset-service.ts`，套用时默认执行**增量合并启用（Additive Apply）**，另提供独立的按组合批量停用计划。
- **Rationale**:
  - 放 L1 纯文本清单可随个人技能库文件夹或 Git 同步跨电脑无缝迁移；
  - 同一 Preset 内校验禁止重复 `assetId` 或两个相同 `skillName` 的不同变体（因同一宿主物理目录同名唯一）；
  - 当 Preset 中引用的某个 `assetId` 已被移除时，计划预览显式返回 `missingItems` 警告并允许对剩余有效项继续执行，避免单点删包导致整套预设瘫痪。
- **Alternatives considered**:
  - *存入 L3 `personal.sqlite`*：换机或 Git 克隆技能库后组合全部丢失；
  - *套用时独占清空非预设项*：极易误关业务项目单独开启的专属技能。

---

## R-03 · 原位智能分级开关与本机宿主非侵入探测

- **Decision**:
  1. 在 `enablement-service.ts` 的 `EnablementPlan` 中新增确定性判定字段 `requiresConfirmation: boolean` 与通俗中文 `confirmationReasons: string[]`。仅当满足**零阻断冲突、零同名受管替换、零共享物理目录跨宿主联动（`linkedOtherHosts.length === 0`）、零组合子依赖展开、无需首次自动生成正式版快照、且目标资产无 `security` 风险标记**六项条件时，`requiresConfirmation = false`，前端点击原位开关自动串联 `plan -> execute` 单次点击即刻生效；任一条件不满足则自动弹出确认框。
  2. 在 `host-registry.ts` / `host-scanner.ts` 中基于 `ctx.homeDir` 下各主工具配置根目录（`~/.codex`、`~/.claude`、`~/.gemini`）存在性进行纯只读宿主探测（`detected: boolean`），未检测到时仅温和展示“暂未检测到此工具（仍可提前配置）”，不禁用开关，同时保证隔离沙箱测试 100% 确定性、不泄漏宿主机全局 `PATH`。
  3. 在 `host-scanner.ts` 遍历宿主 `skills` 目录时，忽略顶层**非符号链接的普通单文件**（如 `~/.codex/skills/ROUTING.md`），避免误报为未纳管外部技能目录；同时在 `enablement-service.ts` 写入预检中直接通过 `fs.lstatSync(installPath)` 检测目标同名普通文件占用并阻断覆盖。
- **Rationale**: 在不削弱两阶段 `planDigest` 安全校验的前提下将日常高频单点开关降至 1 次点击，并修复真实用户目录顶层说明文件被误扫为技能的噪音问题。
- **Alternatives considered**:
  - *前端自行猜测是否跳过弹窗*：会导致桌面端与引擎安全规则分叉，违背 ADR-0011。

---

## R-04 · 零外部依赖标准 `.zip` 打包/安全解压与 `skills-lock.json` 导入

- **Decision**:
  - 在 `packages/engine/src/lib/zip-archive.ts` 基于 Node.js `>= 22.13` 原生 `node:zlib`（`deflateRawSync` / `inflateRawSync`）与标准 PKZIP Central Directory + UTF-8 文件名标志（`0x0800`）+ CRC-32 实现纯自包含 `.zip` 读写器；读取时强制校验：拒绝 `..` 与绝对路径（防 Zip Slip）、拒绝 Unix 符号链接条目（外部属性 `0o120000`）、限制最大文件数（`<= 2000`）与解压总字节数（`<= 50 MiB`）。
  - 在 `packages/engine/src/sharing/share-import-service.ts` 实现：
    - `exportShareArchive`：仅打包目标技能（单技能、多技能或某 Preset 内有效技能）的干净技能文件树（剔除 `.DS_Store`、绝不混入 L3 私人备注/标签、L1 库清单、L4 本机路径或凭据）；
    - `planImportArchiveOrLock` / `executeImportArchiveOrLock`：支持从本地 `.zip` 或社区标准 `skills-lock.json`（兼容 v1/v2 `skills` 映射及本平台锁条目）解析技能，逐项执行三档安全体检，仅入库为只读受管资产，保持所有宿主与项目目录 **0 自动启用**。
- **Rationale**: 纯 Node `node:zlib` ZIP 实现彻底消除了跨平台外部 `zip`/`unzip` 命令差异与第三方 npm 二进制依赖，且在内存/流边界内可直接拦截压缩包路径穿越与解压炸弹。
- **Alternatives considered**:
  - *调用系统 `/usr/bin/zip` 与 `/usr/bin/unzip`*：Linux 最小容器常缺失 `zip` 二进制，且命令行通配符与编码跨平台一致性较差。

---

## R-05 · 结构化说明书概览、完整 Markdown 渲染、中文模板与草稿文件树 CRUD

- **Decision**:
  - 引擎新增 `getAssetOverview`（并随 `asset:getDetail` 返回结构化概览），解析 `SKILL.md` Frontmatter、调用方式（`disable-model-invocation`）、`references/`、`scripts/`、`assets/` 清单与实时体检摘要；
  - `createNativeAsset` 扩展 `templateId?: "guidance" | "scaffold" | "automation"` 三套零警告中文起手模板；
  - `editor-service.ts` 新增 `createAssetDraftEntry`、`renameAssetDraftEntry`、`deleteAssetDraftEntry`，严格限定在可写资产（`native` / `adapted` / `composite`）L1 草稿根目录内操作纯文本文件与子目录（保护根 `SKILL.md` 不可删除或移走，保护 L2 已生效正式版零漂移）；
  - 桌面端新增零外部运行时依赖的 `MarkdownRenderer.tsx`，完整支持 GFM 表格、围栏代码块（带语言头与复制按钮）、引用块、有序/无序列表、行内样式及可点击定位的章节大纲（TOC）。
- **Rationale**: 保持离线 CSP（`default-src 'self'`）与零重型富文本依赖，同时彻底解决此前仅做简单标题/无序列表替换的阅读短板。
- **Alternatives considered**:
  - *引入重型在线 Monaco / WebView IDE 终端*：显著增大桌面包体积并超出“一眼看懂 + 轻量改文档”边界（复杂脚本调试统一走一键唤起外部编辑器）。

---

## R-06 · 配套“技能管家（`skill-studio-assistant`）”内置分发与全界面通俗化兼容策略

- **Decision**:
  - 将配套自管理技能 `skill-studio-assistant` 内聚于 `@skill-studio/engine`（`packages/engine/src/assistant/assistant-skill-service.ts`），提供一键同步/安装到当前个人技能库的能力（IPC `assistant:installToLibrary` 与 CLI `skill-studio assistant install`），同时在仓库 `evals/skill-studio-assistant/evals.json` 建立完整正例、负例与安全红线评估基线，不改动冻结待迁出的存量 5 个 `skills/*` 目录；
  - 桌面端与命令行人类可读文案全面替换为通俗中文，并提取统一的可折叠组件 `TechnicalDetailsDisclosure.tsx`（“查看技术详情”）收纳路径、哈希与 ULID；保留全部 ARIA 地标名、`data-testid` 及 CLI `--json` 字段结构不变，同步更新现有桌面 E2E 用例中针对旧技术术语的可见文案断言。
- **Rationale**: 既让独立分发的 Skill Studio 桌面端与 CLI 开箱自带“技能管家”，又严守宪章第一条与 Phase 11 存量 `skills/*` 迁出前零扰动承诺。
- **Alternatives considered**:
  - *直接塞进仓库根 `skills/skill-studio-assistant/`*：会破坏 `cutover-plan` 存量 5 技能基线，且独立安装桌面 `.app` 的用户无法脱离源码仓获取该技能。
