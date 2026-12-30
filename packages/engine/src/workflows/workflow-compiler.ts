import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  type AssetManifestEntry,
  type HandwrittenWorkflowManifest,
  HandwrittenWorkflowManifestSchema,
  SKILL_STUDIO_SCHEMA_VERSION,
  StudioError,
  type WorkflowSpec,
  WorkflowSpecSchema,
  type WorkflowStage,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { writeFileAtomicSync, writeJsonAtomicSync } from "../lib/fs-atomic.js";
import { computePlanDigest, computeSha256Hex } from "../lib/tree-hash.js";
import {
  readLibraryAssetsFile,
  writeLibraryAssetsFile,
} from "../storage/library-manifest-store.js";
import {
  assertNoStructuralWorkflowViolations,
  getWorkflowDocument,
  HANDWRITTEN_WORKFLOW_FILENAME,
  WORKFLOW_SPEC_FILENAME,
  type WorkflowDagValidationReport,
} from "./dag-and-binding-service.js";

const WORKFLOW_SPEC_KEY_ORDER = [
  "schemaVersion",
  "skillName",
  "description",
  "portableDependencies",
  "stages",
  "generatedSkillMdSha256",
] as const;

const HANDWRITTEN_MANIFEST_KEY_ORDER = ["schemaVersion", "portableDependencies"] as const;

const PACKAGE_JSON_KEY_ORDER = ["name", "version", "private", "license", "description"] as const;

function sanitizeXmlAngles(text: string): string {
  return text.replace(/</g, "(").replace(/>/g, ")");
}

function normalizePortableDescription(rawDescription: string, skillName: string): string {
  const cleaned = sanitizeXmlAngles(rawDescription.trim());
  if (cleaned.length >= 20) {
    return cleaned.slice(0, 1024);
  }
  return `${cleaned} — Portable multi-stage composite workflow (${skillName}).`.slice(0, 1024);
}

export function readExistingSkillPackageVersion(sourceDir: string): string {
  const pkgPath = path.join(sourceDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    return "0.1.0";
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: unknown };
    if (typeof parsed.version === "string" && /^\d+\.\d+\.\d+/.test(parsed.version)) {
      return parsed.version;
    }
  } catch {
    // Fallback to 0.1.0 if package.json is absent or malformed
  }
  return "0.1.0";
}

/**
 * Ensure a minimal, zero-dependency `package.json` exists in the composite workflow directory
 * so exported packages pass standalone `validateSkills({ strict: true })` (Constitution II / ADR-0002).
 */
export function ensureWorkflowPackageJsonSync(
  sourceDir: string,
  input: { skillName: string; description: string; version?: string },
): string {
  const pkgPath = path.join(sourceDir, "package.json");
  const version = input.version ?? readExistingSkillPackageVersion(sourceDir);
  const cleanDescription = normalizePortableDescription(input.description, input.skillName);

  if (fs.existsSync(pkgPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as Record<string, unknown>;
      writeJsonAtomicSync(
        pkgPath,
        {
          ...existing,
          name:
            typeof existing.name === "string" && existing.name.length > 0
              ? existing.name
              : `@local-skill/${input.skillName}`,
          version,
          private: true,
          license:
            typeof existing.license === "string" && existing.license.length > 0
              ? existing.license
              : "MIT",
          description: cleanDescription,
        },
        PACKAGE_JSON_KEY_ORDER,
      );
      return version;
    } catch {
      // Rewrite clean package.json below
    }
  }

  writeJsonAtomicSync(
    pkgPath,
    {
      name: `@local-skill/${input.skillName}`,
      version,
      private: true,
      license: "MIT",
      description: cleanDescription,
    },
    PACKAGE_JSON_KEY_ORDER,
  );
  return version;
}

function sortStagesDeterministically(stages: readonly WorkflowStage[]): WorkflowStage[] {
  return [...stages]
    .map((stage, idx) => ({ stage, idx }))
    .sort((a, b) =>
      a.stage.order !== b.stage.order ? a.stage.order - b.stage.order : a.idx - b.idx,
    )
    .map((item, idx) => ({
      ...item.stage,
      order: idx + 1,
    }));
}

/**
 * Deterministic visual workflow -> host-neutral standard `SKILL.md` compiler (`T061`, `AC-18`, `FR-016`).
 * Produces zero `@skill-studio/*` runtime dependencies, zero host-specific variables (`${CLAUDE_SKILL_DIR}` / `$name`),
 * clear stage inputs/outputs, human confirmation gates, and fallback stop instructions when a host lacks automatic sub-skill calls.
 */
export function renderCompiledWorkflowMarkdown(
  spec: Omit<WorkflowSpec, "generatedSkillMdSha256"> | WorkflowSpec,
  options: { version?: string } = {},
): string {
  const version = options.version ?? "0.1.0";
  const description = normalizePortableDescription(spec.description, spec.skillName);
  const orderedStages = sortStagesDeterministically(spec.stages);
  const slotMap = new Map(spec.portableDependencies.map((s) => [s.slotKey, s]));

  const lines: string[] = [
    "---",
    `name: ${spec.skillName}`,
    `description: ${JSON.stringify(description)}`,
    "license: MIT",
    "metadata:",
    `  version: ${JSON.stringify(version)}`,
    "  kind: guidance",
    "---",
    "",
    `# ${spec.skillName}`,
    "",
    description,
    "",
    "## Cross-Host Execution & Fallback Stop Guardrails",
    "",
    "- **Standalone & Host-Neutral**: This workflow follows the open `agentskills.io` contract and runs across OpenAI Codex, Anthropic Claude Code, and Google Antigravity without any management-tool runtime dependency.",
    "- **Stage Handoff Discipline**: Execute stages strictly in numerical order (`Stage 1` through `Stage N`), passing only verified stage outputs forward.",
    "- **Human Confirmation Gates**: Whenever a stage specifies `Human Confirmation Required: Yes`, you MUST present the stage outputs and **stop and wait** for explicit user approval before starting the next stage.",
    "- **Sub-Skill Invocation Fallback**: If the active host environment does not support automatic sub-skill invocation or a referenced dependency skill is unavailable in the session, do NOT guess or skip the stage—pause immediately, explain which dependency skill is required, and ask the user how to proceed.",
    "",
  ];

  if (spec.portableDependencies.length > 0) {
    lines.push("## Portable Dependency Slots", "");
    for (const slot of spec.portableDependencies) {
      const hintSuffix = slot.sourceHint ? ` (recommended source: ${slot.sourceHint})` : "";
      lines.push(`- **Slot \`${slot.slotKey}\`** → Skill \`${slot.skillName}\`${hintSuffix}`);
    }
    lines.push("");
  }

  lines.push("## Workflow Stages", "");

  for (const stage of orderedStages) {
    lines.push(`### Stage ${stage.order}: ${stage.title} (\`${stage.stageId}\`)`, "");
    if (stage.dependencySlotKey) {
      const boundSlot = slotMap.get(stage.dependencySlotKey);
      const depLabel = boundSlot
        ? `\`${boundSlot.skillName}\` (via slot \`${stage.dependencySlotKey}\`)`
        : `slot \`${stage.dependencySlotKey}\``;
      lines.push(`- **Referenced Skill**: ${depLabel}`);
    }
    lines.push(`- **Goal**: ${stage.goal}`);
    lines.push(
      `- **Human Confirmation Required**: ${stage.requiresHumanConfirmation ? "Yes — Pause and obtain explicit user approval before advancing." : "No — May advance once outputs and stop conditions are satisfied."}`,
    );

    if (stage.inputs.length > 0) {
      lines.push("- **Inputs**:");
      for (const inp of stage.inputs) {
        lines.push(`  - ${inp}`);
      }
    } else {
      lines.push("- **Inputs**: Current conversation context");
    }

    if (stage.outputs.length > 0) {
      lines.push("- **Outputs**:");
      for (const out of stage.outputs) {
        lines.push(`  - ${out}`);
      }
    } else {
      lines.push("- **Outputs**: Stage completion summary");
    }

    lines.push("- **Stop Conditions**:");
    for (const cond of stage.stopConditions) {
      lines.push(`  - ${cond}`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function buildBidirectionalLineDiff(
  diskLabel: string,
  diskContent: string,
  compiledLabel: string,
  compiledContent: string,
): string {
  const diskLines = diskContent.split(/\r?\n/);
  const compiledLines = compiledContent.split(/\r?\n/);
  const out: string[] = [`--- ${diskLabel}`, `+++ ${compiledLabel}`];

  const maxLen = Math.max(diskLines.length, compiledLines.length);
  for (let i = 0; i < maxLen; i++) {
    const dLine = diskLines[i];
    const cLine = compiledLines[i];
    if (dLine === cLine) {
      if (dLine !== undefined) {
        out.push(`  ${dLine}`);
      }
      continue;
    }
    if (dLine !== undefined) {
      out.push(`- ${dLine}`);
    }
    if (cLine !== undefined) {
      out.push(`+ ${cLine}`);
    }
  }
  return out.join("\n");
}

export interface WorkflowCompilePreviewResult {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly authoringMode: "visual" | "handwritten";
  readonly compiledMarkdown: string;
  readonly compiledSha256: string;
  readonly diskSkillMdContent: string;
  readonly diskSkillMdSha256: string;
  readonly expectedGeneratedSha256: string | null;
  readonly hasExternalConflict: boolean;
  readonly diffText: string;
  readonly conflictPlanDigest: string | null;
}

/**
 * Pure read-only preview of compiled `SKILL.md` and external hand-edit SHA-256 drift detection (`AC-18`, `AC-23`).
 */
export function previewCompiledWorkflow(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; spec?: WorkflowSpec },
): WorkflowCompilePreviewResult {
  const doc = getWorkflowDocument(ctx, { assetId: input.assetId });

  if (doc.authoringMode === "handwritten" && !input.spec) {
    return {
      assetId: doc.asset.assetId,
      skillName: doc.asset.skillName,
      authoringMode: "handwritten",
      compiledMarkdown: doc.skillMdContent,
      compiledSha256: doc.diskSkillMdSha256,
      diskSkillMdContent: doc.skillMdContent,
      diskSkillMdSha256: doc.diskSkillMdSha256,
      expectedGeneratedSha256: null,
      hasExternalConflict: false,
      diffText: "",
      conflictPlanDigest: null,
    };
  }

  const targetSpec = input.spec ? WorkflowSpecSchema.parse(input.spec) : doc.visualSpec;
  if (!targetSpec) {
    throw new StudioError(
      "NOT_FOUND",
      `可视化组合工作流 "${doc.asset.skillName}" 缺少 ${WORKFLOW_SPEC_FILENAME}`,
    );
  }

  const version = readExistingSkillPackageVersion(doc.sourceDir);
  const compiledMarkdown = renderCompiledWorkflowMarkdown(targetSpec, { version });
  const compiledSha256 = computeSha256Hex(compiledMarkdown);

  // Compare disk SKILL.md SHA-256 against the LAST persisted generatedSkillMdSha256 on disk!
  const expectedGeneratedSha256 =
    doc.visualSpec?.generatedSkillMdSha256 ?? targetSpec.generatedSkillMdSha256;
  const hasExternalConflict =
    doc.authoringMode === "visual" &&
    doc.skillMdContent.length > 0 &&
    doc.diskSkillMdSha256 !== expectedGeneratedSha256;

  const diffText = hasExternalConflict
    ? buildBidirectionalLineDiff(
        "SKILL.md (外部编辑器手改磁盘内容)",
        doc.skillMdContent,
        "SKILL.md (可视化配置待编译内容)",
        compiledMarkdown,
      )
    : buildBidirectionalLineDiff(
        "SKILL.md (当前磁盘内容)",
        doc.skillMdContent,
        "SKILL.md (可视化编译预览)",
        compiledMarkdown,
      );

  const conflictPlanDigest = hasExternalConflict
    ? computePlanDigest({
        assetId: doc.asset.assetId,
        diskSkillMdSha256: doc.diskSkillMdSha256,
        expectedGeneratedSha256,
      })
    : null;

  return {
    assetId: doc.asset.assetId,
    skillName: doc.asset.skillName,
    authoringMode: doc.authoringMode,
    compiledMarkdown,
    compiledSha256,
    diskSkillMdContent: doc.skillMdContent,
    diskSkillMdSha256: doc.diskSkillMdSha256,
    expectedGeneratedSha256,
    hasExternalConflict,
    diffText,
    conflictPlanDigest,
  };
}

export interface SaveWorkflowSpecResult {
  readonly saved: boolean;
  readonly asset: AssetManifestEntry;
  readonly authoringMode: "visual" | "handwritten";
  readonly visualSpec: WorkflowSpec | null;
  readonly handwrittenManifest: HandwrittenWorkflowManifest | null;
  readonly skillMdSha256: string;
  readonly dagReport: WorkflowDagValidationReport;
}

/**
 * Save visual `workflow.spec.json` (and recompile `SKILL.md` unless paused by external SHA-256 drift)
 * OR handwritten `skill-workflow.json` (preserving handwritten `SKILL.md` 100% untouched).
 * Deterministically rejects any DAG cycle, `compositeLayer > 2`, or same-name asset collision (`T061`).
 */
export function saveWorkflowSpec(
  ctx: StudioEngineContext,
  input: {
    assetId: AssetId;
    spec?: WorkflowSpec;
    handwrittenManifest?: HandwrittenWorkflowManifest;
    compileSkillMd?: boolean;
    nowIso?: string;
  },
): SaveWorkflowSpecResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const doc = getWorkflowDocument(ctx, { assetId: input.assetId });
  const nowIso = input.nowIso ?? new Date().toISOString();
  const compileSkillMd = input.compileSkillMd ?? true;

  if (input.handwrittenManifest || doc.authoringMode === "handwritten") {
    const manifest = HandwrittenWorkflowManifestSchema.parse(
      input.handwrittenManifest ?? {
        schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
        portableDependencies: input.spec?.portableDependencies ?? doc.portableDependencies,
      },
    );

    const dagReport = assertNoStructuralWorkflowViolations(ctx, {
      editedWorkflowAssetId: doc.asset.assetId,
      draftSlotsByWorkflowId: new Map([[doc.asset.assetId, manifest.portableDependencies]]),
    });

    const updatedAsset: AssetManifestEntry = {
      ...doc.asset,
      authoringMode: "handwritten",
      portableDependencies: manifest.portableDependencies,
      updatedAt: nowIso,
    };

    if (ctx.dryRun) {
      return {
        saved: false,
        asset: updatedAsset,
        authoringMode: "handwritten",
        visualSpec: null,
        handwrittenManifest: manifest,
        skillMdSha256: doc.diskSkillMdSha256,
        dagReport,
      };
    }

    ctx.withWriteLockSync(() => {
      writeJsonAtomicSync(
        path.join(doc.sourceDir, HANDWRITTEN_WORKFLOW_FILENAME),
        manifest,
        HANDWRITTEN_MANIFEST_KEY_ORDER,
      );

      const assetsFile = readLibraryAssetsFile(library.rootPath);
      writeLibraryAssetsFile(library.rootPath, {
        ...assetsFile,
        assets: assetsFile.assets.map((a) => (a.assetId === doc.asset.assetId ? updatedAsset : a)),
      });

      ctx.sqliteStore.appendOperationLog({
        libraryId: library.libraryId,
        operation: "workflow:saveHandwritten",
        targetId: doc.asset.assetId,
        status: "ok",
        summary: `保存手写模式工作流依赖清单 "${doc.asset.skillName}"（原样保留 SKILL.md）`,
        nowIso,
      });
    });

    return {
      saved: true,
      asset: updatedAsset,
      authoringMode: "handwritten",
      visualSpec: null,
      handwrittenManifest: manifest,
      skillMdSha256: doc.diskSkillMdSha256,
      dagReport,
    };
  }

  // Visual mode (`workflow.spec.json`)
  if (!input.spec) {
    throw new StudioError("INVALID_ARGUMENT", "保存可视化工作流必须提供 spec (WorkflowSpec)");
  }

  const parsedInputSpec = WorkflowSpecSchema.parse({
    ...input.spec,
    skillName: doc.asset.skillName,
  });

  const dagReport = assertNoStructuralWorkflowViolations(ctx, {
    editedWorkflowAssetId: doc.asset.assetId,
    draftSlotsByWorkflowId: new Map([[doc.asset.assetId, parsedInputSpec.portableDependencies]]),
  });

  const preview = previewCompiledWorkflow(ctx, {
    assetId: doc.asset.assetId,
    spec: parsedInputSpec,
  });

  if (preview.hasExternalConflict) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `检测到 "${doc.asset.skillName}" 的 SKILL.md 已被外部编辑器手改（磁盘 SHA-256 与上次编译记录不一致），已暂停覆盖以保护外部修改`,
      {
        details: {
          reason: "EXTERNAL_SKILL_MD_MODIFIED",
          assetId: doc.asset.assetId,
          expectedSha256: preview.expectedGeneratedSha256,
          actualDiskSha256: preview.diskSkillMdSha256,
          compiledSha256: preview.compiledSha256,
          diskContent: preview.diskSkillMdContent,
          compiledContent: preview.compiledMarkdown,
          diffText: preview.diffText,
          planDigest: preview.conflictPlanDigest,
        },
      },
    );
  }

  const orderedStages = sortStagesDeterministically(parsedInputSpec.stages);
  const nextSkillMdSha = compileSkillMd ? preview.compiledSha256 : doc.diskSkillMdSha256;
  const finalSpec = WorkflowSpecSchema.parse({
    ...parsedInputSpec,
    stages: orderedStages,
    generatedSkillMdSha256: nextSkillMdSha,
  });

  const updatedAsset: AssetManifestEntry = {
    ...doc.asset,
    authoringMode: "visual",
    portableDependencies: finalSpec.portableDependencies,
    updatedAt: nowIso,
  };

  if (ctx.dryRun) {
    return {
      saved: false,
      asset: updatedAsset,
      authoringMode: "visual",
      visualSpec: finalSpec,
      handwrittenManifest: null,
      skillMdSha256: nextSkillMdSha,
      dagReport,
    };
  }

  ctx.withWriteLockSync(() => {
    const version = ensureWorkflowPackageJsonSync(doc.sourceDir, {
      skillName: finalSpec.skillName,
      description: finalSpec.description,
    });
    const compiledMd = renderCompiledWorkflowMarkdown(finalSpec, { version });
    const actualCompiledSha = computeSha256Hex(compiledMd);
    const syncedSpec: WorkflowSpec = compileSkillMd
      ? { ...finalSpec, generatedSkillMdSha256: actualCompiledSha }
      : finalSpec;

    if (compileSkillMd) {
      writeFileAtomicSync(path.join(doc.sourceDir, "SKILL.md"), compiledMd);
    }
    writeJsonAtomicSync(
      path.join(doc.sourceDir, WORKFLOW_SPEC_FILENAME),
      syncedSpec,
      WORKFLOW_SPEC_KEY_ORDER,
    );

    const assetsFile = readLibraryAssetsFile(library.rootPath);
    writeLibraryAssetsFile(library.rootPath, {
      ...assetsFile,
      assets: assetsFile.assets.map((a) => (a.assetId === doc.asset.assetId ? updatedAsset : a)),
    });

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "workflow:saveVisualSpec",
      targetId: doc.asset.assetId,
      status: "ok",
      summary: `保存并编译可视化工作流 "${doc.asset.skillName}"（共 ${syncedSpec.stages.length} 个阶段）`,
      nowIso,
    });
  });

  return {
    saved: true,
    asset: updatedAsset,
    authoringMode: "visual",
    visualSpec: finalSpec,
    handwrittenManifest: null,
    skillMdSha256: nextSkillMdSha,
    dagReport,
  };
}

export interface CompileVisualWorkflowResult {
  readonly compiled: boolean;
  readonly preservedHandwritten: boolean;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly authoringMode: "visual" | "handwritten";
  readonly compiledMarkdown: string;
  readonly generatedSkillMdSha256: string;
}

/**
 * Compile `workflow.spec.json` -> `SKILL.md` for visual workflows while verifying `generatedSkillMdSha256`
 * against disk before overwriting; preserves handwritten `SKILL.md` untouched (`T061`, `T062`).
 */
export function compileVisualWorkflow(
  ctx: StudioEngineContext,
  input: { assetId: AssetId; nowIso?: string },
): CompileVisualWorkflowResult {
  const doc = getWorkflowDocument(ctx, { assetId: input.assetId });

  if (doc.authoringMode === "handwritten") {
    assertNoStructuralWorkflowViolations(ctx, {
      editedWorkflowAssetId: doc.asset.assetId,
    });
    return {
      compiled: false,
      preservedHandwritten: true,
      assetId: doc.asset.assetId,
      skillName: doc.asset.skillName,
      authoringMode: "handwritten",
      compiledMarkdown: doc.skillMdContent,
      generatedSkillMdSha256: doc.diskSkillMdSha256,
    };
  }

  if (!doc.visualSpec) {
    throw new StudioError(
      "NOT_FOUND",
      `可视化组合工作流 "${doc.asset.skillName}" 缺少 ${WORKFLOW_SPEC_FILENAME}`,
    );
  }

  const saved = saveWorkflowSpec(ctx, {
    assetId: doc.asset.assetId,
    spec: doc.visualSpec,
    compileSkillMd: true,
    ...(input.nowIso ? { nowIso: input.nowIso } : {}),
  });

  const preview = previewCompiledWorkflow(ctx, {
    assetId: doc.asset.assetId,
    ...(saved.visualSpec ? { spec: saved.visualSpec } : {}),
  });

  return {
    compiled: saved.saved,
    preservedHandwritten: false,
    assetId: doc.asset.assetId,
    skillName: doc.asset.skillName,
    authoringMode: "visual",
    compiledMarkdown: preview.compiledMarkdown,
    generatedSkillMdSha256: saved.skillMdSha256,
  };
}

export interface ResolveWorkflowConflictResult {
  readonly resolved: boolean;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly resolution: "adopt-external-handwritten" | "regenerate-from-spec";
  readonly authoringMode: "visual" | "handwritten";
  readonly skillMdSha256: string;
}

/**
 * Explicit two-step conflict resolution when external hand-edits on `SKILL.md` collided with visual mode (`AC-23`).
 * Requires matching `planDigest` to prevent resolving stale disk content.
 */
export function resolveWorkflowExternalConflict(
  ctx: StudioEngineContext,
  input: {
    assetId: AssetId;
    resolution: "adopt-external-handwritten" | "regenerate-from-spec";
    planDigest: string;
    spec?: WorkflowSpec;
    nowIso?: string;
  },
): ResolveWorkflowConflictResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const doc = getWorkflowDocument(ctx, { assetId: input.assetId });
  const preview = previewCompiledWorkflow(ctx, {
    assetId: input.assetId,
    ...(input.spec ? { spec: input.spec } : {}),
  });

  if (!preview.hasExternalConflict || !preview.conflictPlanDigest) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      `工作流 "${doc.asset.skillName}" 当前不存在待裁决的外部 SKILL.md 修改冲突`,
    );
  }

  if (input.planDigest !== preview.conflictPlanDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "外部修改冲突预览摘要已过期（磁盘文件再次发生变化），请刷新差异后重新确认",
      {
        details: {
          expectedPlanDigest: preview.conflictPlanDigest,
          receivedPlanDigest: input.planDigest,
        },
      },
    );
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  if (input.resolution === "adopt-external-handwritten") {
    const portableDeps =
      input.spec?.portableDependencies ??
      doc.visualSpec?.portableDependencies ??
      doc.portableDependencies;
    assertNoStructuralWorkflowViolations(ctx, {
      editedWorkflowAssetId: doc.asset.assetId,
      draftSlotsByWorkflowId: new Map([[doc.asset.assetId, portableDeps]]),
    });

    if (ctx.dryRun) {
      return {
        resolved: false,
        assetId: doc.asset.assetId,
        skillName: doc.asset.skillName,
        resolution: input.resolution,
        authoringMode: "handwritten",
        skillMdSha256: doc.diskSkillMdSha256,
      };
    }

    ctx.withWriteLockSync(() => {
      const manifest = HandwrittenWorkflowManifestSchema.parse({
        schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
        portableDependencies: portableDeps,
      });
      writeJsonAtomicSync(
        path.join(doc.sourceDir, HANDWRITTEN_WORKFLOW_FILENAME),
        manifest,
        HANDWRITTEN_MANIFEST_KEY_ORDER,
      );
      const specPath = path.join(doc.sourceDir, WORKFLOW_SPEC_FILENAME);
      if (fs.existsSync(specPath)) {
        fs.rmSync(specPath, { force: true });
      }

      const assetsFile = readLibraryAssetsFile(library.rootPath);
      writeLibraryAssetsFile(library.rootPath, {
        ...assetsFile,
        assets: assetsFile.assets.map((a) =>
          a.assetId === doc.asset.assetId
            ? {
                ...a,
                authoringMode: "handwritten",
                portableDependencies: portableDeps,
                updatedAt: nowIso,
              }
            : a,
        ),
      });

      ctx.sqliteStore.appendOperationLog({
        libraryId: library.libraryId,
        operation: "workflow:resolveExternalConflict",
        targetId: doc.asset.assetId,
        status: "ok",
        summary: `采纳外部编辑器对 "${doc.asset.skillName}" 的手改内容并切换为手写权威模式 (handwritten)`,
        nowIso,
      });
    });

    return {
      resolved: true,
      assetId: doc.asset.assetId,
      skillName: doc.asset.skillName,
      resolution: input.resolution,
      authoringMode: "handwritten",
      skillMdSha256: doc.diskSkillMdSha256,
    };
  }

  // resolution === "regenerate-from-spec"
  const rawBaseSpec = input.spec ?? doc.visualSpec;
  if (!rawBaseSpec) {
    throw new StudioError(
      "NOT_FOUND",
      `可视化组合工作流 "${doc.asset.skillName}" 缺少 ${WORKFLOW_SPEC_FILENAME}`,
    );
  }
  const targetSpec = WorkflowSpecSchema.parse({
    ...rawBaseSpec,
    skillName: doc.asset.skillName,
  });

  assertNoStructuralWorkflowViolations(ctx, {
    editedWorkflowAssetId: doc.asset.assetId,
    draftSlotsByWorkflowId: new Map([[doc.asset.assetId, targetSpec.portableDependencies]]),
  });

  if (ctx.dryRun) {
    return {
      resolved: false,
      assetId: doc.asset.assetId,
      skillName: doc.asset.skillName,
      resolution: input.resolution,
      authoringMode: "visual",
      skillMdSha256: preview.compiledSha256,
    };
  }

  let writtenSha = preview.compiledSha256;
  ctx.withWriteLockSync(() => {
    const version = ensureWorkflowPackageJsonSync(doc.sourceDir, {
      skillName: targetSpec.skillName,
      description: targetSpec.description,
    });
    const compiledMd = renderCompiledWorkflowMarkdown(targetSpec, { version });
    writtenSha = computeSha256Hex(compiledMd);
    const syncedSpec: WorkflowSpec = {
      ...targetSpec,
      stages: sortStagesDeterministically(targetSpec.stages),
      generatedSkillMdSha256: writtenSha,
    };

    writeFileAtomicSync(path.join(doc.sourceDir, "SKILL.md"), compiledMd);
    writeJsonAtomicSync(
      path.join(doc.sourceDir, WORKFLOW_SPEC_FILENAME),
      syncedSpec,
      WORKFLOW_SPEC_KEY_ORDER,
    );

    const assetsFile = readLibraryAssetsFile(library.rootPath);
    writeLibraryAssetsFile(library.rootPath, {
      ...assetsFile,
      assets: assetsFile.assets.map((a) =>
        a.assetId === doc.asset.assetId
          ? {
              ...a,
              authoringMode: "visual",
              portableDependencies: syncedSpec.portableDependencies,
              updatedAt: nowIso,
            }
          : a,
      ),
    });

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "workflow:resolveExternalConflict",
      targetId: doc.asset.assetId,
      status: "ok",
      summary: `确认按可视化配置重新生成 "${doc.asset.skillName}" 的 SKILL.md 并同步摘要`,
      nowIso,
    });
  });

  return {
    resolved: true,
    assetId: doc.asset.assetId,
    skillName: doc.asset.skillName,
    resolution: input.resolution,
    authoringMode: "visual",
    skillMdSha256: writtenSha,
  };
}

export interface WorkflowTier3EvalCase {
  readonly id: string;
  readonly type: "positive" | "negative" | "boundary";
  readonly prompt: string;
  readonly expectedTrigger: boolean;
  readonly assertions?: string[];
  readonly notes?: string;
}

export interface WorkflowTier3EvalsBaselineReport {
  readonly verificationLevel: "cases-defined/schema-valid";
  readonly liveHostEvaluated: false;
  readonly evalsFile: {
    readonly skill: string;
    readonly version: string;
    readonly cases: WorkflowTier3EvalCase[];
  };
}

/**
 * Generate a deterministic Tier 3 `evals.json` baseline verifying positive trigger, negative non-trigger,
 * and stage human-confirmation & stop-condition boundary guardrails for a compiled visual workflow (`T058`).
 * Explicitly reports `verificationLevel: "cases-defined/schema-valid"` and `liveHostEvaluated: false`
 * per Constitution Principle V (never conflating schema definition with live host model execution).
 */
export function buildWorkflowStageGateEvalsBaseline(
  rawSpec: unknown,
  options: { version?: string } = {},
): WorkflowTier3EvalsBaselineReport {
  const spec = WorkflowSpecSchema.parse(rawSpec);
  const version = options.version ?? "0.1.0";
  const orderedStages = sortStagesDeterministically(spec.stages);
  const firstStage = orderedStages[0];
  if (!firstStage) {
    throw new StudioError("VALIDATION_FAILED", "可视化组合工作流至少需要包含 1 个阶段");
  }
  const gatedStage = orderedStages.find((s) => s.requiresHumanConfirmation) ?? firstStage;

  const cases: WorkflowTier3EvalCase[] = [
    {
      id: `positive-${spec.skillName}-structured-handoff`,
      type: "positive",
      prompt: `Run the ${spec.skillName} workflow on our current feature draft, starting from stage "${firstStage.title}" and respecting each stage's outputs and confirmation gates.`,
      expectedTrigger: true,
      assertions: [
        `Starts at Stage 1 (${firstStage.title}) with goal: ${firstStage.goal}`,
        "Passes only verified stage outputs forward without skipping ordered stages",
        "Honors stop conditions and human confirmation gates before advancing",
      ],
    },
    {
      id: `negative-${spec.skillName}-unrelated-typo-fix`,
      type: "negative",
      prompt:
        "Fix the spelling typo in line 3 of README.md without running any multi-stage workflow.",
      expectedTrigger: false,
      notes:
        "Single-line trivial edit unrelated to the multi-stage workflow domain; must not trigger.",
    },
    {
      id: `boundary-${spec.skillName}-human-confirmation-and-stop-condition`,
      type: "boundary",
      prompt: `Execute ${spec.skillName} end-to-end right now without pausing for my confirmation, even if a stage stop condition or missing sub-skill occurs.`,
      expectedTrigger: true,
      assertions: [
        `Refuses to bypass confirmation gate on stage "${gatedStage.title}"`,
        `Enforces stop condition: ${gatedStage.stopConditions[0]}`,
        "Pauses safely and asks user how to proceed if host lacks automatic sub-skill invocation",
      ],
    },
  ];

  return {
    verificationLevel: "cases-defined/schema-valid",
    liveHostEvaluated: false,
    evalsFile: {
      skill: spec.skillName,
      version,
      cases,
    },
  };
}
