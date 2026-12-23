# Feature Specification: `frontend-init` 存量审计深度升级与 Next.js App Router 全链路支持

**Feature Branch**: `feat/015-frontend-init-audit-nextjs`

**Created**: 2026-12-21

**Status**: Completed (2026-12-21)

**Input**: 基于总体优化设计文档 `docs/frontend-init/v0.5-optimization-design.md` 的 Phase 1 范围，升级 `skills/frontend-init` 至 `0.5.0`：1) 修复存量只读审计对 Next.js 与传统/现代工具链（`.eslintrc.cjs`、`.prettierrc.js`、Oxlint、Oxfmt、Ultracite、Knip、Git Hooks）的误判，新增 5 类真实工程反例只读诊断（构建忽略类型/Lint、子包 `packageManager` 漂移、`"latest"`/`"*"` 浮动依赖、占位失败测试脚本、服务端环境变量模板缺失与公开前缀敏感键风险）；2) 全面支持 Next.js App Router 的创建（新增 `react-nextjs` 适配器与显式 `--adapter` 选择，保持既有 `react + web` 默认 `react-start` 向后兼容）、审计与按运行时适配的增量补齐；3) 同步参考规范、三端评估用例、版本号与全量隔离验证。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 存量多应用与现代/传统工具链精准只读审计与反例识别 (Priority: P1)

当维护者对单应用或多应用仓库（含 Next.js、TanStack Start、React Vite、Vue Vite 或 Nuxt 应用）执行只读审计时，工具能够准确区分服务端应用与静态单页、准确识别根继承或应用级的传统与现代代码质量工具链，并在不写入任何文件、不执行目标代码的前提下，精准检出 5 类高频工程反例（构建旁路类型或 Lint 检查、子包与根包管理器版本漂移、浮动不可复现依赖、占位失败测试脚本、公开环境变量前缀包含敏感键名或缺少环境样例清单）。

**Why this priority**: 消除当前审计在真实多应用仓库中的高误报（如 Next.js 误判为静态单页、传统或新一代 Lint/Format 配置误报缺失）和漏报（构建门禁被绕过却未报警），是立即惠及存量项目的最高价值能力。

**Independent Test**: 在隔离临时目录构造包含 Next.js App Router、TanStack Start、Vue SPA、传统与现代工具链配置以及全部 5 类反例的仓库快照，执行只读审计并验证：所有文件字节哈希零变化、框架/形态/运行时分类 100% 准确、工具链识别零误报、全部 5 类反例均产出明确结构化诊断与对应 W/G 状态判定。

**Acceptance Scenarios**:

1. **Given** 一个多应用工作区同时包含 Next.js App Router 应用（根使用 `.eslintrc.cjs` 与 `.prettierrc.js`）与 Vue SPA 应用，**When** 执行只读审计，**Then** Next.js 应用被准确判定为服务端 Web 形态而非静态单页，两个应用均正确继承根级格式与 Lint 配置（不再误报规范工具缺失），且工作区文件零改动。
2. **Given** 一个使用现代 Rust 工具链（如 Oxlint + Oxfmt 或 Ultracite）及死代码检查工具（Knip）和 Git Hooks（Lefthook）的前端应用，**When** 执行只读审计，**Then** 审计报告识别对应格式化、Lint、死代码与钩子能力，且规范领域不误报缺失。
3. **Given** 一个 Next.js 应用在其构建配置中开启忽略类型错误或忽略 Lint 错误开关，**When** 执行只读审计，**Then** 审计在不执行配置文件代码的前提下检出构建门禁旁路反例，并将规范/静态质量门禁标为冲突。
4. **Given** 一个多应用仓库存在子包 `packageManager` 与根不一致、应用依赖包含 `"latest"` 或 `"*"`、测试脚本为固定失败占位符，或环境样例中公开前缀变量包含敏感关键词，**When** 执行只读审计，**Then** 审计逐项输出脱敏的结构化诊断条目（绝不输出真实密钥值），并将对应工程/测试/安全门禁标为冲突或缺失。

---

### User Story 2 - 新增 Next.js App Router 工程创建与显式适配器选择 (Priority: P1)

当开发者希望按跨框架工程标准新建一个 Next.js App Router 服务端应用时，能够通过显式指定 Next.js 适配器在授权目录内先预览计划再安全创建项目，生成项目自带独立可执行的架构边界检查、Next.js 客户端产物预算检查、发布回滚演练脚本、渲染错误恢复与 404 入口、以及标准服务端契约与存活端点；同时既有 React/Vue 单页与 TanStack Start 创建调用保持 100% 向后兼容。

**Why this priority**: 补齐 React 生态最主流的全栈 Web 形态，使创建、审计与增量治理在 Next.js App Router 场景下形成完整闭环。

**Independent Test**: 在隔离临时目录分别执行计划预览、离线创建、幂等重跑、修改后冲突拒写、冲突参数拦截（如 Vue 配 Next.js 适配器），并在脱离 Skill 的生成目录内独立运行边界检查与产物预算检查脚本，验证全部通过且零跨框架或私有信息残留。

**Acceptance Scenarios**:

1. **Given** 开发者指定 Next.js 适配器与合法项目名及授权根目录，**When** 先运行计划再运行创建，**Then** 计划自动确认 React + 服务端 Web 形态与非交互锁定版本的上游脚手架参数，创建交付包含标准 API 契约端点、健康检查、错误恢复页、404 页、服务端环境边界与独立门禁脚本的项目，并记录生成清单以支持幂等重跑与修改冲突拒写。
2. **Given** 开发者传入与适配器矛盾的参数（例如指定 Vue 框架却选择 Next.js 适配器，或指定静态单页却选择 Next.js 适配器），**When** 运行计划或创建，**Then** 立即返回参数不匹配错误并保持目标目录零写入。
3. **Given** 开发者沿用既有参数仅指定 React + 服务端 Web 形态而未显式指定适配器，**When** 运行计划，**Then** 默认继续选择既有 TanStack Start 适配器以保持向后兼容，同时在计划结果中列出可选替代适配器（Next.js）。
4. **Given** 开发者在新建的 Next.js 生成项目内脱离 Skill 独立运行架构边界检查与产物预算检查（模拟 `.next/static` 产物），**When** 执行两项门禁脚本，**Then** 均返回通过，且若引入客户端反向引用服务端目录或公开 `.map` 文件则稳定阻断。

---

### User Story 3 - 按应用运行时精准执行受控增量补齐 (Priority: P2)

当维护者对存量 Next.js、TanStack Start 或静态单页应用执行受控增量补齐时，工具根据审计识别的应用运行时自动写入匹配该运行时的产物检查命令（Next.js 指向其静态客户端产物目录并启用服务端客户端模式，TanStack Start 指向其客户端产物目录并启用服务端客户端模式，静态单页保持默认静态产物目录），且继续严格保持多应用必选单目标、冲突整组中止、幂等重跑与诚实状态报告。

**Why this priority**: 避免对存量 Next.js 或 TanStack Start 项目增量补齐后写入无法执行的静态单页产物命令，确保增量治理在真实服务端项目开箱可用。

**Independent Test**: 在隔离临时目录分别对存量 Next.js、TanStack Start 与静态 SPA 执行预览与增量补齐，验证写入的产物检查命令与各运行时精准匹配，验证二次重跑无变化、已有自定义脚本冲突时整组零写入，且相邻应用与根配置零改动。

**Acceptance Scenarios**:

1. **Given** 一个存量 Next.js 应用尚未配置工程门禁脚本，**When** 先预览再执行增量补齐，**Then** 仅在该应用内新增缺失策略与门禁脚本，其产物检查命令精准适配 Next.js 静态客户端目录与服务端客户端模式，返回状态诚实标注“配置已补，运行待核实”与“强制合并检查未核实”。
2. **Given** 一个存量 TanStack Start 应用尚未配置工程门禁脚本，**When** 执行增量补齐，**Then** 产物检查命令精准适配其客户端产物目录与服务端客户端模式，且不触碰相邻应用或根工作区配置。
3. **Given** 目标应用已存在自定义的同名产物检查命令，**When** 执行增量补齐，**Then** 整组操作中止且零文件写入。

---

### User Story 4 - 工程标准文档、行为评估用例与版本三端同步 (Priority: P2)

当开发者或 AI 宿主（Codex、Claude Code、Google Antigravity）加载该 Skill 时，入口说明、工程基线与门禁参考文档准确反映 Next.js 支持、现代工具链等价性及新增工程反例，配套行为评估用例覆盖新增场景，且版本、变更记录与跨宿主兼容性通过仓库全量严格校验。

**Why this priority**: 保证文档、评估、版本号与实现保持单一事实来源，通过仓库 Tier 1 全部严格质量门禁。

**Independent Test**: 运行仓库全量静态校验、版本同步检查、仓级完整性检查与全量自动化测试套件，验证全部以零错误零警告通过。

**Acceptance Scenarios**:

1. **Given** Skill 文档、参考标准、评估用例与版本号全部更新至新次版本，**When** 执行严格静态校验、版本同步核查与仓级完整性检查，**Then** 全部零错误零警告通过，无失效相对链接、无私有信息残留、无单宿主硬编码语法。

---

### Edge Cases

- **注释中的误报防护**：若 `next.config.*` 中仅在注释里出现 `ignoreBuildErrors: true` 或 `ignoreDuringBuilds: true`，只读静态分析须先剥离注释，不得将其误报为有效开启的门禁旁路。
- **符号链接与越界防护**：目标仓库中的 `next.config.*`、`.env.example` 或子应用目录若为指向仓库外部的符号链接，只读审计与增量补齐必须拒绝跟随或写入。
- **Vue 服务端形态诚实拒写**：即使审计层能够只读识别 Nuxt 为 Vue 服务端形态，在创建流程中选择 Vue + 服务端 Web 形态时仍必须明确报错拒写，严禁自动切换为 React 或退回静态单页。
- **脱敏安全底线**：审计检测到 `.env.example` / `.env.schema` 中的公开前缀敏感键名时，报告中只允许输出变量键名与相对路径，严禁输出等号后的任何值。
- **既有调用向后兼容**：既有未传 `--adapter` 的 `react + spa`、`vue + spa`、`react + web` 创建调用与既有审计输出结构字段须保持完全兼容，确保既有测试 100% 通过。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 只读审计必须识别 Next.js（`next` 依赖或 `next.config.{js,mjs,ts,cjs}`）为 React 服务端 Web 形态（`runtime: "nextjs"`），识别 TanStack Start 为 React 服务端 Web 形态（`runtime: "tanstack-start"`），识别 Nuxt 为 Vue 服务端 Web 形态（`runtime: "nuxt"`），并准确识别静态单页运行时，彻底消除将 Next.js 误判为静态单页的问题。
- **FR-002**: 只读审计必须支持识别根继承与应用级的传统及现代工具链配置：Formatter（Biome、Prettier 含 `.prettierrc.js`/`.cjs`/`.mjs`/`prettier.config.*`、Oxfmt、Ultracite）、Linter（Biome、ESLint Flat/Legacy 含 `.eslintrc.cjs`/`.js`/`.json` 与 `eslint.config.ts`、Oxlint、Ultracite）、死代码/依赖治理工具（Knip、Sherif、Syncpack）及 Git Hooks（Lefthook、Husky、`.githooks`、`simple-git-hooks`），并在不破坏既有输出字段的前提下返回工具链明细。
- **FR-003**: 只读审计必须在严格不执行目标代码、不写文件的前提下，检出 5 类真实工程反例并归入结构化 `diagnostics` 列表及对应 W/G 状态：
  1. `NEXT_IGNORE_BUILD_ERRORS` / `NEXT_IGNORE_ESLINT_DURING_BUILDS`（忽略注释后命中 `next.config.*` 门禁旁路开关 → W06/G03 标为 `conflict`）；
  2. `SUBPACKAGE_PACKAGE_MANAGER_DRIFT`（工作区子包声明与根冲突的 `packageManager` → W01/G01 标为 `conflict`）；
  3. `FLOATING_LATEST_DEPENDENCY`（应用依赖声明 `"latest"` 或 `"*"` → W01/G01 标为 `conflict`）；
  4. `PLACEHOLDER_TEST_SCRIPT`（固定失败占位测试脚本如 `no test specified` + `exit 1` 或 `passWithNoTests` → W07/G04 标为 `missing`）；
  5. `ENV_HYGIENE_RISK`（服务端应用缺 `.env.example`/`.env.schema` 记警告诊断；公开客户端前缀变量包含敏感键名特征时 → W07/G05 标为 `conflict`，且仅报告键名与路径、绝不输出值）。
- **FR-004**: 计划与创建流程必须支持新增 `react-nextjs`（Next.js App Router）适配器与显式 `--adapter=<id>` 参数：显式指定 `--adapter` 时自动补齐匹配的框架与形态，若与用户同时传入的 `--framework` 或 `--preset` 冲突则返回 `ADAPTER_MISMATCH` 且零写入；未传 `--adapter` 时保持既有 `react + web → react-start` 默认行为并提示可选替代适配器；`vue + web` 保持显式拒写。
- **FR-005**: `react-nextjs` 适配器必须交付完全中性、零私有知识、零数据库/登录硬依赖且脱离 Skill 可独立校验的 Next.js App Router 模板，包含共享纯契约校验、`/api/v1/ping`、`/api/health`、`/api/info`、渲染异常恢复入口、404 返回首页、服务端环境读取隔离示例，以及面向 `.next/static --ssr-client` 的产物检查与架构边界检查脚本接入。
- **FR-006**: 受控增量补齐必须依据目标应用的实际运行时生成匹配的产物检查命令（`nextjs` 对应 `.next/static --ssr-client`、`tanstack-start` 对应 `dist/client --ssr-client`、静态单页对应默认 `dist`），同时保持多应用必选单目标、锁文件冲突拒写、自定义脚本冲突整组中止、幂等重跑与相邻应用零波及。
- **FR-007**: 更新 Skill 入口文档、跨框架基线与门禁参考文档、行为评估用例（覆盖 Next.js 审计反例、现代工具链等价性与 Next.js 创建边界）以及三处版本元数据（升级至 `0.5.0` 并更新变更记录），确保所有脚本自包含无外部运行时依赖、无单宿主硬编码语法、无私有信息与 `.gitkeep` 残留。

### Key Entities

- **AuditAppReport**：单个被审计应用的只读评估对象，包含应用相对路径、框架、形态、运行时标识（`runtime`）、路由风格（可选）、证据列表、继承与检测到的工具链摘要、结构化诊断条目（`diagnostics`）、W01–W08 发现及 G01–G10 状态。
- **AuditDiagnostic**：只读审计检出的单项工程反例或卫生风险记录，包含唯一规则码（`code`）、严重级别（`error | warning`）、关联领域与门禁（`area`、`gate`）、相对文件路径或键名及脱敏说明。
- **AdapterContract**：适配器注册表与元信息契约，定义唯一 `id`、`framework`、`preset`、`runtime`、锁定版本的上游脚手架参数数组、模板文件清单、禁用特征模式与默认注入脚本。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 对包含 Next.js App Router、TanStack Start、Vue SPA 及传统/现代工具链的多应用隔离测试夹具执行只读审计，框架/形态/运行时分类准确率为 100%，目标目录文件变更数为 0，且 5 类工程反例全部被准确检出（含注释防误报验证）。
- **SC-002**: 通过显式适配器创建的隔离 Next.js App Router 工程在脱离 Skill 后，能够直接通过自带架构边界检查与 `.next/static --ssr-client` 产物预算检查，幂等重跑零改动、用户修改后冲突拒写、非法参数组合零写入。
- **SC-003**: 存量 Next.js、TanStack Start 与静态 SPA 执行受控增量补齐后，产物检查命令与目标运行时匹配率为 100%，相邻应用及根工作区文件变更数为 0。
- **SC-004**: 仓库全量验证流水线（格式与静态检查、严格类型检查、全量单元与隔离集成测试、构建、Skill 严格校验、版本同步检查、仓级完整性检查）全部以退出码 `0` 通过，零错误零警告。

## Assumptions

- 本 Feature 聚焦 Phase 1（审计深度升级 + Next.js App Router 全链路支持），G02 `#/*` 路径别名/反 barrel 扩展、G06 逐叶子路由棘轮以及 Monorepo 子应用初始化模式留待设计文档规划的 Phase 2/3 独立 Feature 推进，避免单次变更爆炸半径过大。
- 自动化测试在离线沙箱环境通过 `--skip-upstream` 确定性验证 `react-nextjs` 模板叠加、清单摘要、边界与产物检查；真实网络环境下调用 `create-next-app` 的 Tier 2 验证与真实 IDE 宿主模型触发的 Tier 3 验证须在验收报告中诚实区分已实测项与待验证项。
- 本次新增了可观察的新功能与新适配器，按语义化版本规范将 `frontend-init` 由 `0.4.0` 升级至 `0.5.0`，并通过仓库统一版本同步机制确保 `package.json`、`SKILL.md`、`evals.json`、`CHANGELOG.md` 与兼容性测试完全一致。
