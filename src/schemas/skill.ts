import { z } from "zod";
import { ALL_INSTALL_TARGETS, INSTALL_SCOPES } from "../hosts/types.js";

export { ALL_INSTALL_TARGETS, INSTALL_SCOPES };

export const SKILL_KINDS = ["guidance", "audit", "scaffold", "automation"] as const;

export type SkillKind = (typeof SKILL_KINDS)[number];

export const skillKindSchema = z.enum(SKILL_KINDS);

export const installTargetSchema = z.enum(ALL_INSTALL_TARGETS);

export const installScopeSchema = z.enum(INSTALL_SCOPES);

export const skillNameSchema = z
  .string()
  .min(1, "Skill 名称不能为空")
  .max(64, "Skill 名称不能超过 64 个字符")
  .regex(
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/,
    "Skill 名称仅允许小写字母、数字和短横线，且不能以短横线开头或结尾",
  )
  .refine((value) => !value.includes("--"), "Skill 名称不能包含连续短横线 '--'");

export const semverSchema = z
  .string()
  .regex(
    /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/,
    "版本号必须符合语义化版本格式",
  );

export const skillMetadataSchema = z
  .record(z.string(), z.unknown())
  .superRefine((metadata, ctx) => {
    if (metadata.kind !== undefined) {
      const parsedKind = skillKindSchema.safeParse(metadata.kind);
      if (!parsedKind.success) {
        ctx.addIssue({
          code: "custom",
          path: ["kind"],
          message: `metadata.kind 必须是以下类型之一：${SKILL_KINDS.join(", ")}`,
        });
      }
    }
  });

export const skillFrontmatterSchema = z
  .object({
    name: skillNameSchema,
    description: z
      .string()
      .trim()
      .min(1, "description 不能为空")
      .max(1024, "description 不能超过 1024 个字符"),
    license: z.string().trim().min(1).optional(),
    compatibility: z.string().trim().max(500).optional(),
    "allowed-tools": z.union([z.string(), z.array(z.string())]).optional(),
    "disable-model-invocation": z.boolean().optional(),
    "disable-slash-command": z.boolean().optional(),
    metadata: skillMetadataSchema.optional(),
  })
  .passthrough();

export const openAiYamlSchema = z
  .object({
    interface: z
      .object({
        display_name: z.string().min(1).optional(),
        short_description: z.string().min(1).optional(),
      })
      .passthrough()
      .optional(),
    policy: z
      .object({
        allow_implicit_invocation: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const skillPackageJsonSchema = z
  .object({
    name: z.string().min(1),
    version: semverSchema,
    private: z.boolean().optional(),
    description: z.string().optional(),
    dependencies: z.record(z.string(), z.string()).optional(),
    devDependencies: z.record(z.string(), z.string()).optional(),
    peerDependencies: z.record(z.string(), z.string()).optional(),
  })
  .passthrough();

export type SkillFrontmatter = z.infer<typeof skillFrontmatterSchema>;
export type OpenAiYaml = z.infer<typeof openAiYamlSchema>;
export type SkillPackageJson = z.infer<typeof skillPackageJsonSchema>;
