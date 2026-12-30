import { z } from "zod";
import { AssetIdSchema, LibraryIdSchema } from "../ids.js";

export const WORKFLOW_SCHEMA_VERSION = "1.0" as const;
export const WORKFLOW_SLOT_AND_SKILL_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const WORKFLOW_SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const WORKFLOW_ISO_8601_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

export const MAX_COMPOSITE_WORKFLOW_LAYERS = 2 as const;

export const WORKFLOW_VALIDATION_ISSUE_CODES = [
  "MISSING_DEPENDENCY",
  "UNBOUND_AMBIGUOUS",
  "BROKEN_BINDING",
  "SLOT_NAME_MISMATCH",
  "DAG_CYCLE",
  "COMPOSITE_LAYER_EXCEEDED",
  "SAME_NAME_ASSET_CONFLICT",
] as const;

export type WorkflowValidationIssueCode = (typeof WORKFLOW_VALIDATION_ISSUE_CODES)[number];

const WorkflowSkillNameSchema = z
  .string()
  .min(1, "Skill 名称长度必须为 1–64 个字符")
  .max(64, "Skill 名称长度必须为 1–64 个字符")
  .regex(
    WORKFLOW_SLOT_AND_SKILL_REGEX,
    "Skill 名称仅允许小写字母、数字和单短横线，且不得以短横线开头或结尾",
  );

export const WorkflowSlotKeySchema = z
  .string()
  .min(1, "slotKey 长度必须为 1–64 个字符")
  .max(64, "slotKey 长度必须为 1–64 个字符")
  .regex(
    WORKFLOW_SLOT_AND_SKILL_REGEX,
    "slotKey 必须为 1–64 位小写字母、数字和单短横线，且不得以短横线开头或结尾",
  );

export const PortableDependencySlotSchema = z.object({
  slotKey: WorkflowSlotKeySchema,
  skillName: WorkflowSkillNameSchema,
  sourceHint: z.string().trim().min(1).optional(),
});

export type PortableDependencySlot = z.infer<typeof PortableDependencySlotSchema>;

export const WorkflowStageSchema = z.object({
  stageId: z.string().trim().min(1, "stageId 不能为空"),
  order: z.number().int().min(1, "order 必须为 >= 1 的正整数"),
  title: z.string().trim().min(1, "阶段标题不能为空"),
  dependencySlotKey: WorkflowSlotKeySchema.optional(),
  goal: z.string().trim().min(1, "阶段目标说明不能为空"),
  inputs: z.array(z.string().trim().min(1)),
  outputs: z.array(z.string().trim().min(1)),
  requiresHumanConfirmation: z.boolean(),
  stopConditions: z
    .array(z.string().trim().min(1))
    .min(1, "每个阶段至少需要声明 1 条非空停止条件 (stopConditions)"),
});

export type WorkflowStage = z.infer<typeof WorkflowStageSchema>;

function assertUniqueSlotKeys(
  slots: readonly PortableDependencySlot[],
  ctx: z.RefinementCtx,
): Set<string> {
  const seen = new Set<string>();
  for (const [idx, slot] of slots.entries()) {
    if (seen.has(slot.slotKey)) {
      ctx.addIssue({
        code: "custom",
        path: ["portableDependencies", idx, "slotKey"],
        message: `portableDependencies 中存在重复的 slotKey: "${slot.slotKey}"`,
      });
    }
    seen.add(slot.slotKey);
  }
  return seen;
}

/**
 * Visual composite workflow authoritative specification (`workflow.spec.json`, `T059`).
 */
export const WorkflowSpecSchema = z
  .object({
    schemaVersion: z.literal(WORKFLOW_SCHEMA_VERSION),
    skillName: WorkflowSkillNameSchema,
    description: z
      .string()
      .trim()
      .min(1, "工作流描述不能为空")
      .max(1024, "工作流描述长度不得超过 1024 字符"),
    portableDependencies: z.array(PortableDependencySlotSchema),
    stages: z.array(WorkflowStageSchema).min(1, "可视化组合工作流至少需要包含 1 个阶段"),
    generatedSkillMdSha256: z
      .string()
      .regex(
        WORKFLOW_SHA256_HEX_REGEX,
        "generatedSkillMdSha256 必须为 64 位小写十六进制 SHA-256 摘要",
      ),
  })
  .superRefine((spec, ctx) => {
    const slotKeys = assertUniqueSlotKeys(spec.portableDependencies, ctx);
    const seenStages = new Set<string>();

    for (const [idx, stage] of spec.stages.entries()) {
      if (seenStages.has(stage.stageId)) {
        ctx.addIssue({
          code: "custom",
          path: ["stages", idx, "stageId"],
          message: `stages 中存在重复的 stageId: "${stage.stageId}"`,
        });
      }
      seenStages.add(stage.stageId);

      if (stage.dependencySlotKey !== undefined && !slotKeys.has(stage.dependencySlotKey)) {
        ctx.addIssue({
          code: "custom",
          path: ["stages", idx, "dependencySlotKey"],
          message: `阶段 "${stage.stageId}" 引用了未在 portableDependencies 中声明的槽位: "${stage.dependencySlotKey}"`,
        });
      }
    }
  });

export type WorkflowSpec = z.infer<typeof WorkflowSpecSchema>;

/**
 * Handwritten composite workflow portable dependency declaration (`skill-workflow.json`, `T059`).
 * Strictly restricted to `schemaVersion: "1.0"` and `portableDependencies` so visual generation fields
 * never pollute handwritten workflows (`SKILL.md` remains sole Markdown authority).
 */
export const HandwrittenWorkflowManifestSchema = z
  .object({
    schemaVersion: z.literal(WORKFLOW_SCHEMA_VERSION),
    portableDependencies: z.array(PortableDependencySlotSchema),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    assertUniqueSlotKeys(manifest.portableDependencies, ctx);
  });

export type HandwrittenWorkflowManifest = z.infer<typeof HandwrittenWorkflowManifestSchema>;

export const SkillWorkflowSchema = HandwrittenWorkflowManifestSchema;
export type SkillWorkflow = HandwrittenWorkflowManifest;

export const WorkflowBindingSchema = z.object({
  libraryId: LibraryIdSchema,
  workflowAssetId: AssetIdSchema,
  slotKey: WorkflowSlotKeySchema,
  boundTargetAssetId: AssetIdSchema,
  boundAt: z
    .string()
    .regex(WORKFLOW_ISO_8601_REGEX, "必须为合法 ISO-8601 时间戳")
    .refine((value) => !Number.isNaN(Date.parse(value)), "必须为可解析的 ISO-8601 时间戳"),
});

export type WorkflowBinding = z.infer<typeof WorkflowBindingSchema>;
