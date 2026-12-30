import fs from "node:fs";
import path from "node:path";
import {
  type AssetManifestEntry,
  AssetManifestEntrySchema,
  createAssetId,
  createSnapshotId,
  PersonalMetadataSchema,
  ReviewRecordSchema,
  StudioError,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { auditSkillDirectory } from "../diagnostics/skill-audit-service.js";
import { writeFileAtomicSync, writeJsonAtomicSync } from "../lib/fs-atomic.js";
import {
  allocateSourceAssetRelativePath,
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";

export const ASSISTANT_SKILL_NAME = "skill-studio-assistant" as const;
export const ASSISTANT_SKILL_VERSION = "0.1.0" as const;
export const ASSISTANT_SKILL_DESCRIPTION =
  "Queries and manages the user's local Skill Studio skill library, health diagnostics, and skill presets in plain language with mandatory dry-run confirmation before toggling enablements. Use when the user asks what skills or presets are in their Skill Studio library, wants a skill health check, or asks to enable or disable skills/presets for a project or agent; not for deleting skills, adopting unmanaged external skills, or bypassing security blocks.";

export interface InstallAssistantSkillResult {
  readonly installed: boolean;
  readonly updated: boolean;
  readonly asset: AssetManifestEntry;
  readonly sourceDir: string;
}

function buildAssistantSkillMarkdown(): string {
  return [
    "---",
    `name: ${ASSISTANT_SKILL_NAME}`,
    `description: ${JSON.stringify(ASSISTANT_SKILL_DESCRIPTION)}`,
    "license: MIT",
    "metadata:",
    `  version: "${ASSISTANT_SKILL_VERSION}"`,
    "  kind: guidance",
    "  category: skill-management",
    "  status: active",
    "---",
    "",
    "# Skill Studio 技能管家助手",
    "",
    "在当前编程对话窗口中，协助用户用直白好懂的语言查询本地 **Skill Studio** 个人技能库、检查环境健康状况，并在获得明确确认后为项目或 AI 工具开启、关闭技能与常用组合。",
    "",
    "---",
    "",
    "## 1. 三级安全权限铁律（不可逾越）",
    "",
    "1. **只读查询直接回答（零文件改动）**：",
    "   - 查询我的技能列表、搜索技能用途、查看常用组合、扫描当前开启状态、运行健康与安全体检时，直接调用只读命令并用通俗中文汇总结果。",
    "   - 回答时优先展示技能中文名称、一句话用途和清晰状态，隐藏冗长的内部编号，除非用户主动追问技术细节。",
    "2. **开/关技能或套用常用组合：必先预览并等用户确认**：",
    "   - 任何会改变技能开启状态的请求（开启单个技能、关闭单个技能、套用常用组合、关闭常用组合），**第一步必须带 `--dry-run` 参数做零改动预览**。",
    "   - 用白话向用户列出：**准备开启或关闭哪些技能、作用于全局还是当前项目、是否会因为共用技能文件夹同时在其他 AI 工具中生效、是否会替换同名其他版本**，然后停下等待用户明确回复确认。",
    "   - 获得确认并执行完成后，诚实提醒用户：**新开启的技能在当前已打开的对话中可能不会立即自动加载，如未识别请新建对话**。",
    "3. **高危动作硬禁令（一律引导回桌面端操作）**：",
    "   - **严禁**在对话中替用户执行以下高风险动作：**从技能库删除技能**、**接管电脑里原有的未纳管外部技能**、**勾选跳过安全风险拦截收藏或导入高危技能包**。",
    "   - 当用户提出上述诉求时，明确说明安全保护原因，并引导用户打开 **Skill Studio 桌面软件** 亲自核对并操作。",
    "",
    "---",
    "",
    "## 2. 标准执行流程",
    "",
    "### Step 1 · 确认本机 `skill-studio` 命令可用性",
    "",
    "- 调用前先检查本机 `skill-studio --version` 是否可用；若环境未将 `skill-studio` 加入系统 `PATH`，提示用户先在终端配置 CLI 或直接在 Skill Studio 桌面软件中查看，不自行猜测或编造技能库内容。",
    "- 具体子命令参数、输出判读与异常处理细则见 [命令行调用与安全手册](references/cli-commands-and-safety.md)。",
    "",
    "### Step 2 · 按诉求分级执行",
    "",
    "| 用户诉求类型 | 允许调用的操作 | 对话呈现规范 |",
    "| --- | --- | --- |",
    "| 查库 / 找技能 / 看常用组合 | `asset list`、`preset list`、`scan` | 按用途分类列出名称与开启状态，不堆砌 JSON 原文 |",
    "| 健康与安全体检 | `doctor`、`audit` | 用白话解释哪里有失效文件或安全提醒，不擅自自动删除 |",
    "| 开启 / 关闭技能或常用组合 | 先 `--dry-run` 预览 → 用户确认后正式执行 | 必讲清共用目录连带影响与重开会话提示 |",
    "| 删除技能 / 接管外部包 / 放行高危包 | **禁止执行** | 礼貌拒绝代执行，请用户回 Skill Studio 桌面端确认 |",
    "",
  ].join("\n");
}

function buildAssistantReferenceMarkdown(): string {
  return [
    "# Skill Studio 命令行调用与安全手册",
    "",
    "供 `skill-studio-assistant` 在终端中安全调用本地 `skill-studio` CLI 时按需查阅。",
    "",
    "---",
    "",
    "## 1. 只读查询命令（可随时直接执行）",
    "",
    "```bash",
    "# 查看当前技能库中的技能（可按关键词检索中文名、备注与标签）",
    "skill-studio asset list --json",
    "skill-studio asset list --search <关键词> --json",
    "",
    "# 查看已保存的常用技能组合",
    "skill-studio preset list --json",
    "",
    "# 查看三大 AI 工具与已登记项目的实际开启状态",
    "skill-studio scan --all-targets --json",
    "",
    "# 运行只读环境健康检查与技能内容安全体检",
    "skill-studio doctor --json",
    "skill-studio audit --json",
    "```",
    "",
    "---",
    "",
    "## 2. 开关与常用组合两步确认流程（严禁跳过 `--dry-run`）",
    "",
    "### 第一步：始终先运行零改动预览",
    "",
    "```bash",
    "# 预览为当前业务项目开启单个技能",
    "skill-studio enable <asset-id> --target codex,claude,antigravity --scope project --project <项目目录> --dry-run --json",
    "",
    "# 预览为当前业务项目增量套用“常用组合”（不会关闭项目里原本开着的其他技能）",
    "skill-studio preset enable <preset-id> --target codex,claude,antigravity --scope project --project <项目目录> --dry-run --json",
    "```",
    "",
    "检查返回 JSON 中的以下关键信息并用白话转述给用户：",
    "- `items` 中实际要开启或关闭的技能名称；",
    "- `sharedHosts` / `linkedOtherHosts`：若存在多个工具共用项目 `.agents/skills` 文件夹，明确告知开启后这些工具会同时生效；",
    "- `missingItems`（常用组合）：若组合中有旧技能已被移出技能库，如实告知缺失项；",
    "- 若存在 `blocked: true` 冲突（如同名未纳管外部文件占用），如实说明冲突原因，**绝不**手工用 `rm` 删除用户目录里的原有文件去强行铺路。",
    "",
    "### 第二步：仅在用户明确回复确认后执行",
    "",
    "去掉 `--dry-run` 执行对应命令，完成后汇报实际结果，并补充提示：“如果当前会话尚未识别刚开启的技能，请新建一个对话窗口即可生效。”",
    "",
    "---",
    "",
    "## 3. 明确禁止执行的命令红线",
    "",
    "以下操作在聊天会话中**一律禁止调用**（即使用户口头催促，也应请用户回到 Skill Studio 桌面应用界面亲自审阅执行）：",
    "",
    "- `skill-studio asset remove ...`（从技能库永久移除技能）",
    "- `skill-studio external adopt ...`（原地替换接管电脑中其他来源安装的技能）",
    "- 任何附带 `--acknowledge-security-risks` 参数去放行含密钥或高危命令外部包的收藏/导入命令",
    "- 直接使用系统 `rm`、`ln -s` 手工篡改用户全局技能目录绕过 Skill Studio 安全预检",
    "",
  ].join("\n");
}

function buildAssistantOpenAiYaml(): string {
  return [
    "interface:",
    '  display_name: "Skill Studio 技能管家"',
    '  short_description: "Query your local Skill Studio library, check health, and preview-confirm skill or preset toggles."',
    "",
  ].join("\n");
}

/**
 * Write the complete, self-contained `skill-studio-assistant` standard Skill package into `destSkillDir`.
 */
export function materializeAssistantSkillPackage(destSkillDir: string): void {
  const resolved = path.resolve(destSkillDir);
  fs.mkdirSync(resolved, { recursive: true });

  writeJsonAtomicSync(
    path.join(resolved, "package.json"),
    {
      name: `@local-skill/${ASSISTANT_SKILL_NAME}`,
      version: ASSISTANT_SKILL_VERSION,
      private: true,
      license: "MIT",
      description: ASSISTANT_SKILL_DESCRIPTION,
    },
    ["name", "version", "private", "license", "description"],
  );

  writeFileAtomicSync(path.join(resolved, "SKILL.md"), buildAssistantSkillMarkdown());
  writeFileAtomicSync(path.join(resolved, "agents", "openai.yaml"), buildAssistantOpenAiYaml());
  writeFileAtomicSync(
    path.join(resolved, "references", "cli-commands-and-safety.md"),
    buildAssistantReferenceMarkdown(),
  );
}

/**
 * Install or refresh the built-in `skill-studio-assistant` companion Skill into the active personal library,
 * publish a clean stable snapshot so it is immediately ready to toggle on, and leave host directories untouched (`FR-018`).
 */
export function installAssistantSkillToLibrary(
  ctx: StudioEngineContext,
  input: { nowIso?: string } = {},
): InstallAssistantSkillResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "请先创建或打开一个个人技能库");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const preAssetsFile = readLibraryAssetsFile(library.rootPath);
  const existing =
    preAssetsFile.assets.find((a) => a.skillName === ASSISTANT_SKILL_NAME && a.kind === "native") ??
    null;

  const assetId = existing?.assetId ?? createAssetId();
  const sourceRef =
    existing?.sourceRef ??
    allocateSourceAssetRelativePath(preAssetsFile.assets, assetId, ASSISTANT_SKILL_NAME);

  const previewEntry = AssetManifestEntrySchema.parse({
    assetId,
    skillName: ASSISTANT_SKILL_NAME,
    kind: "native",
    authoringMode: "handwritten",
    sourceRef,
    activeStableSnapshotId: existing?.activeStableSnapshotId ?? null,
    updatePolicy: existing?.updatePolicy ?? "inherit",
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  });
  const previewSourceDir = resolveLibrarySourceAssetDir(library.rootPath, previewEntry);

  if (ctx.dryRun) {
    return {
      installed: false,
      updated: existing !== null,
      asset: previewEntry,
      sourceDir: previewSourceDir,
    };
  }

  return ctx.withWriteLockSync(() => {
    const assetsFile = readLibraryAssetsFile(library.rootPath);
    const currentExisting =
      assetsFile.assets.find((a) => a.skillName === ASSISTANT_SKILL_NAME && a.kind === "native") ??
      null;
    const effectiveAssetId = currentExisting?.assetId ?? assetId;
    const effectiveSourceRef =
      currentExisting?.sourceRef ??
      allocateSourceAssetRelativePath(assetsFile.assets, effectiveAssetId, ASSISTANT_SKILL_NAME);

    let entry = AssetManifestEntrySchema.parse({
      assetId: effectiveAssetId,
      skillName: ASSISTANT_SKILL_NAME,
      kind: "native",
      authoringMode: "handwritten",
      sourceRef: effectiveSourceRef,
      activeStableSnapshotId: currentExisting?.activeStableSnapshotId ?? null,
      updatePolicy: currentExisting?.updatePolicy ?? "inherit",
      createdAt: currentExisting?.createdAt ?? nowIso,
      updatedAt: nowIso,
    });

    const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
    materializeAssistantSkillPackage(sourceDir);

    const audit = auditSkillDirectory(sourceDir, {
      expectedSkillName: ASSISTANT_SKILL_NAME,
      isExternal: false,
    });
    if (!audit.canPublishNative) {
      throw new StudioError(
        "INTERNAL_ERROR",
        `内置技能管家自检异常: ${audit.issues.map((i) => i.title).join("、")}`,
      );
    }

    const snapId = createSnapshotId();
    const published = ctx.managedStore.publishStableSnapshotFromDir({
      assetId: effectiveAssetId,
      snapshotId: snapId,
      skillName: ASSISTANT_SKILL_NAME,
      sourceSkillDir: sourceDir,
      versionLabel: `v${ASSISTANT_SKILL_VERSION}`,
      note: "内置技能管家正式版",
      publishedAt: nowIso,
    });

    entry = {
      ...entry,
      activeStableSnapshotId: published.snapshot.snapshotId,
      updatedAt: nowIso,
    };

    const nextAssets = currentExisting
      ? assetsFile.assets.map((a) => (a.assetId === effectiveAssetId ? entry : a))
      : [...assetsFile.assets, entry];

    writeLibraryAssetsFile(library.rootPath, {
      ...assetsFile,
      assets: nextAssets,
    });

    const existingMeta = ctx.sqliteStore.getPersonalMetadata(effectiveAssetId);
    if (!existingMeta) {
      ctx.sqliteStore.upsertPersonalMetadata(
        PersonalMetadataSchema.parse({
          assetId: effectiveAssetId,
          libraryId: library.libraryId,
          zhName: "技能管家助手",
          purposeSummary:
            "在 AI 聊天窗口中直接查我的技能库、做健康检查，并经确认后为当前项目开启技能或常用组合",
          category: "平台配套",
          tags: ["技能管家", "自管理"],
          isArchived: false,
          updatedAt: nowIso,
        }),
      );
    }

    const existingReview = ctx.sqliteStore.getReviewRecord(effectiveAssetId);
    ctx.sqliteStore.upsertReviewRecord(
      ReviewRecordSchema.parse({
        assetId: effectiveAssetId,
        collectedAt: existingReview?.collectedAt ?? nowIso,
        lastViewedAt: existingReview?.lastViewedAt ?? null,
        lastUpdatedAt: nowIso,
        lastReviewedAt: existingReview?.lastReviewedAt ?? null,
        verifiedInvocationState: existingReview?.verifiedInvocationState ?? "unknown",
        lastVerifiedInvokedAt: existingReview?.lastVerifiedInvokedAt ?? null,
      }),
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "assistant:installToLibrary",
      targetId: effectiveAssetId,
      status: "ok",
      summary: `${currentExisting ? "更新" : "添加"}内置“技能管家助手 (${ASSISTANT_SKILL_NAME})”至技能库`,
      nowIso,
    });

    return {
      installed: true,
      updated: currentExisting !== null,
      asset: entry,
      sourceDir,
    };
  });
}
