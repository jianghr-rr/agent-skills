import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  AssetManifestEntrySchema,
  createAssetId,
  createSnapshotId,
  type LibraryId,
  type NativeTemplateId,
  ReviewRecordSchema,
  SKILL_STUDIO_SCHEMA_VERSION,
  type SkillAuditReport,
  SkillNameSchema,
  type SnapshotId,
  type StableSnapshot,
  StableSnapshotSchema,
  StudioError,
  WorkflowSpecSchema,
} from "@skill-studio/shared";
import { parse as parseYaml } from "yaml";
import type { StudioEngineContext } from "../context.js";
import { auditSkillDirectory } from "../diagnostics/skill-audit-service.js";
import { isPathInside, writeFileAtomicSync, writeJsonAtomicSync } from "../lib/fs-atomic.js";
import {
  computeDirectoryTreeSha256,
  computePlanDigest,
  computeSha256Hex,
} from "../lib/tree-hash.js";
import {
  allocateSourceAssetRelativePath,
  readLibraryAssetsFile,
  resolveLibrarySourceAssetDir,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";
import {
  ensureWorkflowPackageJsonSync,
  renderCompiledWorkflowMarkdown,
} from "../workflows/workflow-compiler.js";

export const DEFAULT_SNAPSHOT_RETENTION_COUNT = 20;

export interface CreateNativeAssetInput {
  readonly skillName: string;
  readonly kind?: "native" | "composite";
  readonly authoringMode?: "handwritten" | "visual";
  readonly description?: string;
  readonly body?: string;
  readonly templateId?: NativeTemplateId;
  readonly nowIso?: string;
}

export interface CreateNativeAssetResult {
  readonly created: boolean;
  readonly asset: AssetManifestEntry;
  readonly sourceDir: string;
}

export interface PublishStableSnapshotInput {
  readonly assetId: AssetId;
  readonly versionLabel?: string;
  readonly note?: string;
  readonly allowCompatWarnings?: boolean;
  readonly nowIso?: string;
}

export interface PublishStableSnapshotResult {
  readonly published: boolean;
  readonly asset: AssetManifestEntry;
  readonly snapshot: StableSnapshot;
  readonly snapshotSkillDir: string;
  readonly currentLinkPath: string;
  readonly audit: SkillAuditReport;
}

export type SnapshotProtectionReason =
  "active" | "locked-policy" | "within-retention-window" | null;

export interface StableSnapshotListItem {
  readonly snapshot: StableSnapshot;
  readonly isActive: boolean;
  readonly isLockedOrReferenced: boolean;
  readonly protectedReason: SnapshotProtectionReason;
  readonly materialAvailable: boolean;
  readonly integrityValid: boolean;
}

export interface ListStableSnapshotsResult {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly activeStableSnapshotId: SnapshotId | null;
  readonly retentionLimit: number;
  readonly snapshots: StableSnapshotListItem[];
  readonly pruneCandidates: SnapshotId[];
}

export interface PruneStableSnapshotsPlan {
  readonly libraryId: LibraryId;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly retentionLimit: number;
  readonly activeStableSnapshotId: SnapshotId | null;
  readonly keptSnapshotIds: SnapshotId[];
  readonly pruneCandidates: SnapshotId[];
  readonly planDigest: string;
}

export interface ExecutePruneStableSnapshotsResult {
  readonly pruned: boolean;
  readonly plan: PruneStableSnapshotsPlan;
  readonly prunedSnapshotIds: SnapshotId[];
}

function buildInitialSkillMarkdown(input: {
  skillName: string;
  description: string;
  body?: string;
}): string {
  const defaultBody =
    input.body ??
    `# ${input.skillName}\n\n## 目标说明\n\n${input.description}\n\n## 执行步骤\n\n1. 先查看目标项目现有上下文与约束。\n2. 完成检查或生成结果后做确定性验证。\n`;
  const normalizedBody = defaultBody.endsWith("\n") ? defaultBody : `${defaultBody}\n`;
  return [
    "---",
    `name: ${input.skillName}`,
    `description: ${JSON.stringify(input.description)}`,
    "---",
    "",
    normalizedBody,
  ].join("\n");
}

function buildStarterTemplateFiles(input: {
  skillName: string;
  description: string;
  templateId?: NativeTemplateId;
  body?: string;
}): Array<{ relativePath: string; content: string }> {
  if (input.body !== undefined || !input.templateId) {
    const md = buildInitialSkillMarkdown({
      skillName: input.skillName,
      description: input.description,
      ...(input.body !== undefined ? { body: input.body } : {}),
    });
    return [{ relativePath: "SKILL.md", content: md }];
  }

  if (input.templateId === "guidance") {
    const skillMd = [
      "---",
      `name: ${input.skillName}`,
      `description: ${JSON.stringify(input.description)}`,
      "---",
      "",
      `# ${input.skillName}`,
      "",
      "## 适用场景与边界",
      "",
      `- **何时使用**：${input.description}`,
      "- **何时不使用**：需求仅为单行明确小改动或与本主题无关的常规任务。",
      "",
      "## 标准执行步骤",
      "",
      "1. **先了解现状**：阅读目标项目现有代码与文档，不向用户反问已有代码能查清的事实。",
      "2. **按需查阅细则**：进入具体核对环节时，读取 [详细执行细则](references/guide.md)。",
      "3. **给出清晰结论**：用直白好懂的结构汇报检查发现与建议。",
      "",
    ].join("\n");
    const guideMd = [
      `# ${input.skillName} 详细执行细则`,
      "",
      "## 核对要点",
      "",
      "1. 确认目标上下文与已知边界条件。",
      "2. 区分已核实的代码事实与建议改进项。",
      "3. 涉及文件修改前先说明改动影响并获得确认。",
      "",
    ].join("\n");
    return [
      { relativePath: "SKILL.md", content: skillMd },
      { relativePath: "references/guide.md", content: guideMd },
    ];
  }

  if (input.templateId === "scaffold") {
    const skillMd = [
      "---",
      `name: ${input.skillName}`,
      `description: ${JSON.stringify(input.description)}`,
      "---",
      "",
      `# ${input.skillName}`,
      "",
      "## 目标说明",
      "",
      `${input.description}`,
      "",
      "## 初始化与补齐流程",
      "",
      "1. **只读盘点现状**：先检查目标目录已有文件，绝不静默覆盖用户既有配置。",
      "2. **对照模板与清单**：参考 [模板示例](assets/starter-template.md) 与 [交付核对清单](references/checklist.md) 规划待生成文件。",
      "3. **验证生成结果**：生成完成后运行项目自身的构建与检查命令确认可用。",
      "",
    ].join("\n");
    const checklistMd = [
      `# ${input.skillName} 交付核对清单`,
      "",
      "| 检查项 | 通过标准 |",
      "| --- | --- |",
      "| 零覆盖保护 | 不覆盖目标项目中已存在的同名文件 |",
      "| 无私有信息 | 生成内容不含个人电脑路径或密钥 |",
      "| 独立可运行 | 脱离模板目录后可正常通过项目检查 |",
      "",
    ].join("\n");
    const assetTemplateMd = [
      "# 模块说明模板",
      "",
      "在此填写目标项目初始化后的模块职责、目录约定与日常验证命令。",
      "",
    ].join("\n");
    return [
      { relativePath: "SKILL.md", content: skillMd },
      { relativePath: "references/checklist.md", content: checklistMd },
      { relativePath: "assets/starter-template.md", content: assetTemplateMd },
    ];
  }

  // input.templateId === "automation"
  const skillMd = [
    "---",
    `name: ${input.skillName}`,
    `description: ${JSON.stringify(input.description)}`,
    "---",
    "",
    `# ${input.skillName}`,
    "",
    "## 目标说明",
    "",
    `${input.description}`,
    "",
    "## 自动化检查与执行步骤",
    "",
    "1. **阅读参数说明**：先查看 [脚本使用说明](references/usage.md) 确认输入参数。",
    "2. **运行自包含脚本**：在目标项目目录中使用 Node.js（`>= 22.13`）执行包内 `scripts/check.mjs` 进行只读检查。",
    "3. **解读输出并修复**：根据脚本输出的 JSON 报告给出修复方案。",
    "",
  ].join("\n");
  const usageMd = [
    `# ${input.skillName} 脚本使用说明`,
    "",
    "## 运行方式",
    "",
    "```bash",
    "node scripts/check.mjs .",
    "```",
    "",
    "脚本仅依赖 Node.js 内置模块，默认只读扫描目标目录并输出结构化摘要。",
    "",
  ].join("\n");
  const scriptMjs = [
    'import fs from "node:fs";',
    'import path from "node:path";',
    "",
    'const targetDir = path.resolve(process.argv[2] ?? ".");',
    "const exists = fs.existsSync(targetDir) && fs.statSync(targetDir).isDirectory();",
    "const entries = exists ? fs.readdirSync(targetDir).length : 0;",
    "process.stdout.write(",
    '  JSON.stringify({ ok: exists, targetDir, entryCount: entries }, null, 2) + "\\n",',
    ");",
    "process.exitCode = exists ? 0 : 1;",
    "",
  ].join("\n");
  return [
    { relativePath: "SKILL.md", content: skillMd },
    { relativePath: "references/usage.md", content: usageMd },
    { relativePath: "scripts/check.mjs", content: scriptMjs },
  ];
}

/**
 * Strict structure validation for native / adapted / composite `SKILL.md` packages
 * prior to promoting a development directory to an active stable snapshot (Constitution III).
 */
export function validateManagedSkillDirectory(skillDir: string, expectedSkillName: string): string {
  const validExpectedName = SkillNameSchema.parse(expectedSkillName);
  const skillMdPath = path.join(skillDir, "SKILL.md");
  const stat = fs.lstatSync(skillMdPath, { throwIfNoEntry: false });
  if (!stat || (!stat.isFile() && !stat.isSymbolicLink())) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `技能目录缺少标准入口文件 SKILL.md: "${expectedSkillName}"`,
    );
  }

  const rawContent = fs.readFileSync(skillMdPath, "utf8");
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(rawContent);
  if (!fmMatch || fmMatch[1] === undefined) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `SKILL.md 缺少合法的 YAML Frontmatter 头信息: "${expectedSkillName}"`,
    );
  }

  let parsedFm: unknown;
  try {
    parsedFm = parseYaml(fmMatch[1]);
  } catch (error) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `SKILL.md Frontmatter YAML 解析失败: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (!parsedFm || typeof parsedFm !== "object" || Array.isArray(parsedFm)) {
    throw new StudioError("VALIDATION_FAILED", "SKILL.md Frontmatter 必须为键值对象");
  }

  const fmRecord = parsedFm as Record<string, unknown>;
  const declaredName = typeof fmRecord.name === "string" ? fmRecord.name.trim() : "";
  if (declaredName !== validExpectedName) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `SKILL.md Frontmatter name ("${declaredName}") 必须与资产标准名称 ("${validExpectedName}") 一致`,
    );
  }

  const declaredDesc = typeof fmRecord.description === "string" ? fmRecord.description.trim() : "";
  if (declaredDesc.length === 0 || declaredDesc.length > 1024) {
    throw new StudioError(
      "VALIDATION_FAILED",
      "SKILL.md Frontmatter description 必须为 1–1024 字符的非空描述",
    );
  }

  const markdownBody = fmMatch[2] ?? "";
  const forbiddenHostVar = ["$", "{CLAUDE_SKILL_DIR}"].join("");
  if (markdownBody.includes(forbiddenHostVar)) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `SKILL.md 正文严禁硬编码单宿主专属路径变量 (${forbiddenHostVar})`,
    );
  }

  // Verify directory boundary safety (rejects escaping symlinks & special files) and return treeSha256
  return computeDirectoryTreeSha256(skillDir);
}

/**
 * Create a new native or composite asset in L1 (`skills/<name>` for first, `variants/<assetId>/<name>` for variants).
 * Does not publish or enable to any host automatically (`AC-17`, `FR-002`, `FR-014`).
 */
export function createNativeAsset(
  ctx: StudioEngineContext,
  input: CreateNativeAssetInput,
): CreateNativeAssetResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const skillName = SkillNameSchema.parse(input.skillName.trim());
  const kind = input.kind ?? "native";
  const authoringMode = input.authoringMode ?? "handwritten";
  const description = (
    input.description?.trim() || `Reusable ${skillName} skill authored in Skill Studio.`
  ).slice(0, 1024);

  if (description.length === 0) {
    throw new StudioError("VALIDATION_FAILED", "Skill 描述不能为空");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const preAssetsFile = readLibraryAssetsFile(library.rootPath);
  const assetId = createAssetId();
  const sourceRef = allocateSourceAssetRelativePath(preAssetsFile.assets, assetId, skillName);

  const assetEntry = AssetManifestEntrySchema.parse({
    assetId,
    skillName,
    kind,
    authoringMode,
    sourceRef,
    activeStableSnapshotId: null,
    updatePolicy: "inherit",
    ...(kind === "composite" ? { portableDependencies: [] } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, assetEntry);
  const starterFiles = buildStarterTemplateFiles({
    skillName,
    description,
    ...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
    ...(input.body !== undefined ? { body: input.body } : {}),
  });

  if (ctx.dryRun) {
    return {
      created: false,
      asset: assetEntry,
      sourceDir,
    };
  }

  return ctx.withWriteLockSync(() => {
    const latestAssetsFile = readLibraryAssetsFile(library.rootPath);
    const finalSourceRef = allocateSourceAssetRelativePath(
      latestAssetsFile.assets,
      assetId,
      skillName,
    );
    const finalAsset = AssetManifestEntrySchema.parse({
      ...assetEntry,
      sourceRef: finalSourceRef,
    });
    const finalSourceDir = resolveLibrarySourceAssetDir(library.rootPath, finalAsset);

    if (fs.existsSync(path.join(finalSourceDir, "SKILL.md"))) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `目标源码目录已存在 SKILL.md，拒绝覆盖: "${finalSourceDir}"`,
      );
    }

    fs.mkdirSync(finalSourceDir, { recursive: true });

    if (kind === "composite" && authoringMode === "visual") {
      ensureWorkflowPackageJsonSync(finalSourceDir, {
        skillName,
        description,
        version: "0.1.0",
      });
      const initialStages = [
        {
          stageId: "stage-1",
          order: 1,
          title: "Initial Stage",
          goal: description,
          inputs: ["Task context"],
          outputs: ["Verified result"],
          requiresHumanConfirmation: true,
          stopConditions: ["Stop and wait if required user confirmation has not been granted."],
        },
      ];
      const compiledInitialMd = renderCompiledWorkflowMarkdown(
        {
          schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
          skillName,
          description,
          portableDependencies: [],
          stages: initialStages,
        },
        { version: "0.1.0" },
      );
      const mdSha = computeSha256Hex(compiledInitialMd);
      const initialWorkflowSpec = WorkflowSpecSchema.parse({
        schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
        skillName,
        description,
        portableDependencies: [],
        stages: initialStages,
        generatedSkillMdSha256: mdSha,
      });
      writeFileAtomicSync(path.join(finalSourceDir, "SKILL.md"), compiledInitialMd);
      writeJsonAtomicSync(path.join(finalSourceDir, "workflow.spec.json"), initialWorkflowSpec, [
        "schemaVersion",
        "skillName",
        "description",
        "portableDependencies",
        "stages",
        "generatedSkillMdSha256",
      ]);
    } else {
      if (kind === "composite") {
        ensureWorkflowPackageJsonSync(finalSourceDir, {
          skillName,
          description,
          version: "0.1.0",
        });
      }
      for (const fileSpec of starterFiles) {
        writeFileAtomicSync(path.join(finalSourceDir, fileSpec.relativePath), fileSpec.content);
      }
    }

    validateManagedSkillDirectory(finalSourceDir, skillName);

    writeLibraryAssetsFile(library.rootPath, {
      ...latestAssetsFile,
      assets: [...latestAssetsFile.assets, finalAsset],
    });

    ctx.sqliteStore.upsertReviewRecord(
      ReviewRecordSchema.parse({
        assetId: finalAsset.assetId,
        collectedAt: nowIso,
        lastViewedAt: null,
        lastUpdatedAt: null,
        lastReviewedAt: null,
        verifiedInvocationState: "unknown",
        lastVerifiedInvokedAt: null,
      }),
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "asset:createNative",
      targetId: finalAsset.assetId,
      status: "ok",
      summary: `新建${kind === "composite" ? "组合工作流" : "自研"}资产 "${skillName}" (${finalAsset.assetId}) -> ${finalSourceRef}`,
      nowIso,
    });

    return {
      created: true,
      asset: finalAsset,
      sourceDir: finalSourceDir,
    };
  });
}

function readRawSnapshotsFromDisk(
  ctx: StudioEngineContext,
  assetId: AssetId,
  skillName: string,
): Array<{
  snapshot: StableSnapshot;
  materialAvailable: boolean;
  integrityValid: boolean;
}> {
  const versionsParent = path.join(ctx.managedStore.getSnapshotAssetRoot(assetId), "versions");
  if (!fs.existsSync(versionsParent)) {
    return [];
  }

  const snapDirs = fs
    .readdirSync(versionsParent, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));

  const out: Array<{
    snapshot: StableSnapshot;
    materialAvailable: boolean;
    integrityValid: boolean;
  }> = [];

  for (const dirName of snapDirs) {
    const snapId = dirName as SnapshotId;
    const metaPath = ctx.managedStore.getSnapshotMetaPath(assetId, snapId);
    const skillDir = ctx.managedStore.getSnapshotVersionSkillDir(assetId, snapId, skillName);
    if (!fs.existsSync(metaPath)) {
      continue;
    }
    try {
      const snapshot = StableSnapshotSchema.parse(JSON.parse(fs.readFileSync(metaPath, "utf8")));
      const materialAvailable =
        fs.existsSync(skillDir) && fs.existsSync(path.join(skillDir, "SKILL.md"));
      let integrityValid = false;
      if (materialAvailable) {
        try {
          integrityValid = computeDirectoryTreeSha256(skillDir) === snapshot.treeSha256;
        } catch {
          integrityValid = false;
        }
      }
      out.push({ snapshot, materialAvailable, integrityValid });
    } catch {
      // Skip malformed metadata files during read-only listing
    }
  }

  return out.sort((a, b) => {
    const timeDiff = Date.parse(b.snapshot.publishedAt) - Date.parse(a.snapshot.publishedAt);
    if (timeDiff !== 0) return timeDiff;
    return a.snapshot.snapshotId > b.snapshot.snapshotId ? -1 : 1;
  });
}

/**
 * Freeze and publish a new immutable stable snapshot from L1 dev source to L2 `snapshots/<assetId>/versions/<snapId>/`,
 * atomically switch `snapshots/<assetId>/current`, and update L1 `activeStableSnapshotId`.
 * Strictly NEVER runs `git commit` or `git push` (`AC-17`, `FR-014`).
 */
export function publishStableSnapshot(
  ctx: StudioEngineContext,
  input: PublishStableSnapshotInput,
): PublishStableSnapshotResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const preAssetsFile = readLibraryAssetsFile(library.rootPath);
  const preEntry = preAssetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!preEntry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }
  if (preEntry.kind === "external" || preEntry.authoringMode === "readonly") {
    throw new StudioError(
      "READONLY_ASSET",
      `第三方只读原版资产 "${preEntry.skillName}" 不支持发布自研稳定快照；请先派生本地改编副本 (adapted)`,
    );
  }

  const sourceDir = resolveLibrarySourceAssetDir(library.rootPath, preEntry);
  const treeSha256 = validateManagedSkillDirectory(sourceDir, preEntry.skillName);
  const audit = auditSkillDirectory(sourceDir, {
    expectedSkillName: preEntry.skillName,
    isExternal: false,
  });

  if (!audit.canPublishNativeWithWarnings) {
    const blockingIssues = audit.issues.filter(
      (i) => i.tier === "fatal" || i.tier === "security" || i.severity === "error",
    );
    const detailsText = blockingIssues
      .map((i) => `${i.title} (${i.file}${i.line ? `:${i.line}` : ""})：${i.message}`)
      .join("；");
    throw new StudioError(
      "VALIDATION_FAILED",
      `保存正式版前体检未通过，请先修复以下问题：${detailsText}`,
      { details: { audit } },
    );
  }

  if (input.allowCompatWarnings === false && !audit.canPublishNative) {
    const warnText = audit.issues
      .filter((i) => i.severity === "warning")
      .map((i) => `${i.title} (${i.file})`)
      .join("；");
    throw new StudioError(
      "VALIDATION_FAILED",
      `当前技能存在兼容性或写法提醒 [${warnText}]，建议修复后再保存，或确认已知悉提醒后继续保存`,
      { details: { audit, hasOnlyWarnings: true } },
    );
  }

  const existingSnapshots = readRawSnapshotsFromDisk(ctx, preEntry.assetId, preEntry.skillName);
  const versionLabel = input.versionLabel?.trim() || `v0.${String(existingSnapshots.length + 1)}.0`;
  if (versionLabel.length > 64) {
    throw new StudioError("VALIDATION_FAILED", "快照版本标签长度不得超过 64 个字符");
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const snapshotId = createSnapshotId();

  if (ctx.dryRun) {
    const previewSnapshot = StableSnapshotSchema.parse({
      snapshotId,
      assetId: preEntry.assetId,
      versionLabel,
      treeSha256,
      ...(input.note !== undefined ? { note: input.note } : {}),
      publishedAt: nowIso,
    });
    const previewAsset: AssetManifestEntry = {
      ...preEntry,
      activeStableSnapshotId: snapshotId,
      updatedAt: nowIso,
    };
    return {
      published: false,
      asset: previewAsset,
      snapshot: previewSnapshot,
      snapshotSkillDir: ctx.managedStore.getSnapshotVersionSkillDir(
        preEntry.assetId,
        snapshotId,
        preEntry.skillName,
      ),
      currentLinkPath: ctx.managedStore.getSnapshotCurrentSkillLink(
        preEntry.assetId,
        preEntry.skillName,
      ),
      audit,
    };
  }

  return ctx.withWriteLockSync(() => {
    const assetsFile = readLibraryAssetsFile(library.rootPath);
    const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
    if (!entry) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
    }
    const latestSourceDir = resolveLibrarySourceAssetDir(library.rootPath, entry);
    validateManagedSkillDirectory(latestSourceDir, entry.skillName);

    const published = ctx.managedStore.publishStableSnapshotFromDir({
      assetId: entry.assetId,
      snapshotId,
      skillName: entry.skillName,
      sourceSkillDir: latestSourceDir,
      versionLabel,
      ...(input.note !== undefined ? { note: input.note } : {}),
      publishedAt: nowIso,
    });

    const updatedAsset: AssetManifestEntry = {
      ...entry,
      activeStableSnapshotId: published.snapshot.snapshotId,
      updatedAt: nowIso,
    };

    writeLibraryAssetsFile(library.rootPath, {
      ...assetsFile,
      assets: assetsFile.assets.map((a) => (a.assetId === entry.assetId ? updatedAsset : a)),
    });

    const existingReview = ctx.sqliteStore.getReviewRecord(entry.assetId);
    ctx.sqliteStore.upsertReviewRecord(
      ReviewRecordSchema.parse({
        assetId: entry.assetId,
        collectedAt: existingReview?.collectedAt ?? entry.createdAt,
        lastViewedAt: existingReview?.lastViewedAt ?? null,
        lastUpdatedAt: nowIso,
        lastReviewedAt: existingReview?.lastReviewedAt ?? null,
        verifiedInvocationState: existingReview?.verifiedInvocationState ?? "unknown",
        lastVerifiedInvokedAt: existingReview?.lastVerifiedInvokedAt ?? null,
      }),
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "snapshot:publish",
      targetId: entry.assetId,
      status: "ok",
      summary: `发布稳定快照 "${entry.skillName}" ${versionLabel} (${published.snapshot.snapshotId})`,
      details: {
        snapshotId: published.snapshot.snapshotId,
        versionLabel,
        treeSha256: published.snapshot.treeSha256,
      },
      nowIso,
    });

    return {
      published: true,
      asset: updatedAsset,
      snapshot: published.snapshot,
      snapshotSkillDir: published.snapshotSkillDir,
      currentLinkPath: published.currentLinkPath,
      audit,
    };
  });
}

/**
 * List historical stable snapshots with retention protection evaluation (`R-07`, `T041`):
 * - Active snapshot (`activeStableSnapshotId`) and locked snapshots are permanently retained.
 * - Unreferenced historical snapshots keep the most recent `retentionLimit` (default 20).
 */
export function listStableSnapshots(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; retentionLimit?: number },
): ListStableSnapshotsResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const assetsFile = readLibraryAssetsFile(library.rootPath);
  const entry = assetsFile.assets.find((a) => a.assetId === input.assetId);
  if (!entry) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到资产: ${input.assetId}`);
  }

  const store = ctx.getExistingSqliteStoreOrNull();
  const configuredLimit =
    input.retentionLimit ??
    store?.getSetting<number>("snapshotRetentionCount", DEFAULT_SNAPSHOT_RETENTION_COUNT) ??
    DEFAULT_SNAPSHOT_RETENTION_COUNT;
  const retentionLimit = Math.max(0, Math.trunc(configuredLimit));

  const pinnedIds = new Set(
    store?.getSetting<string[]>(`locked_snapshots:${entry.assetId}`, []) ?? [],
  );
  const isAssetLockedPolicy = entry.updatePolicy === "locked";

  const rawList = readRawSnapshotsFromDisk(ctx, entry.assetId, entry.skillName);
  let unreferencedRetainedCount = 0;
  const snapshots: StableSnapshotListItem[] = [];
  const pruneCandidates: SnapshotId[] = [];

  for (const item of rawList) {
    const snapId = item.snapshot.snapshotId;
    const isActive = snapId === entry.activeStableSnapshotId;
    const isLockedOrReferenced = isAssetLockedPolicy || pinnedIds.has(snapId);

    let protectedReason: SnapshotProtectionReason = null;
    if (isActive) {
      protectedReason = "active";
    } else if (isLockedOrReferenced) {
      protectedReason = "locked-policy";
    } else if (unreferencedRetainedCount < retentionLimit) {
      protectedReason = "within-retention-window";
      unreferencedRetainedCount++;
    } else {
      pruneCandidates.push(snapId);
    }

    snapshots.push({
      snapshot: item.snapshot,
      isActive,
      isLockedOrReferenced,
      protectedReason,
      materialAvailable: item.materialAvailable,
      integrityValid: item.integrityValid,
    });
  }

  return {
    assetId: entry.assetId,
    skillName: entry.skillName,
    activeStableSnapshotId: entry.activeStableSnapshotId,
    retentionLimit,
    snapshots,
    pruneCandidates,
  };
}

export function planPruneStableSnapshots(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; retentionLimit?: number },
): PruneStableSnapshotsPlan {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const listing = listStableSnapshots(
    ctx,
    input.retentionLimit !== undefined
      ? { assetId: input.assetId, retentionLimit: input.retentionLimit }
      : { assetId: input.assetId },
  );

  const keptSnapshotIds = listing.snapshots
    .filter((s) => s.protectedReason !== null)
    .map((s) => s.snapshot.snapshotId);

  const planDigest = computePlanDigest({
    libraryId: library.libraryId,
    assetId: listing.assetId,
    retentionLimit: listing.retentionLimit,
    activeStableSnapshotId: listing.activeStableSnapshotId,
    keptSnapshotIds,
    pruneCandidates: listing.pruneCandidates,
  });

  return {
    libraryId: library.libraryId,
    assetId: listing.assetId,
    skillName: listing.skillName,
    retentionLimit: listing.retentionLimit,
    activeStableSnapshotId: listing.activeStableSnapshotId,
    keptSnapshotIds,
    pruneCandidates: listing.pruneCandidates,
    planDigest,
  };
}

export function executePruneStableSnapshots(
  ctx: StudioEngineContext,
  input: {
    assetId: AssetId;
    retentionLimit?: number;
    planDigest?: string;
    nowIso?: string;
  },
): ExecutePruneStableSnapshotsResult {
  const currentPlan = planPruneStableSnapshots(
    ctx,
    input.retentionLimit !== undefined
      ? { assetId: input.assetId, retentionLimit: input.retentionLimit }
      : { assetId: input.assetId },
  );

  if (input.planDigest !== undefined && input.planDigest !== currentPlan.planDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "快照清理预览计划已过期（快照状态已变更），请重新预览确认",
      {
        details: {
          expectedPlanDigest: currentPlan.planDigest,
          receivedPlanDigest: input.planDigest,
        },
      },
    );
  }

  if (ctx.dryRun || currentPlan.pruneCandidates.length === 0) {
    return {
      pruned: false,
      plan: currentPlan,
      prunedSnapshotIds: [],
    };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  return ctx.withWriteLockSync(() => {
    const prunedSnapshotIds: SnapshotId[] = [];
    for (const snapId of currentPlan.pruneCandidates) {
      if (snapId === currentPlan.activeStableSnapshotId) {
        continue;
      }
      const snapDir = ctx.managedStore.getSnapshotVersionDir(currentPlan.assetId, snapId);
      if (isPathInside(snapDir, ctx.managedStore.rootDir) && fs.existsSync(snapDir)) {
        fs.rmSync(snapDir, { recursive: true, force: true });
        prunedSnapshotIds.push(snapId);
      }
    }

    ctx.sqliteStore.appendOperationLog({
      libraryId: currentPlan.libraryId,
      operation: "snapshot:prune",
      targetId: currentPlan.assetId,
      status: "ok",
      summary: `清理资产 "${currentPlan.skillName}" 超限未引用历史快照 ${prunedSnapshotIds.length} 个`,
      nowIso,
    });

    return {
      pruned: true,
      plan: currentPlan,
      prunedSnapshotIds,
    };
  });
}
