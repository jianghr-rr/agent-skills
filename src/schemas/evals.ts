import { z } from "zod";
import { semverSchema, skillNameSchema } from "./skill.js";

export const evalCaseSchema = z.object({
  id: z.string().trim().min(1, "case id 不能为空"),
  type: z.enum(["positive", "negative", "boundary"]),
  prompt: z.string().trim().min(1, "prompt 不能为空"),
  expectedTrigger: z.boolean(),
  assertions: z.array(z.string().trim().min(1)).optional(),
  notes: z.string().optional(),
});

export const evalsFileSchema = z
  .object({
    skill: skillNameSchema,
    version: semverSchema,
    cases: z.array(evalCaseSchema).min(2, "evals.json 至少需要包含正例和反例"),
  })
  .superRefine((data, ctx) => {
    const hasPositive = data.cases.some((item) => item.type === "positive" && item.expectedTrigger);
    const hasNegative = data.cases.some(
      (item) => item.type === "negative" && !item.expectedTrigger,
    );
    if (!hasPositive) {
      ctx.addIssue({
        code: "custom",
        path: ["cases"],
        message: "必须至少包含 1 条 expectedTrigger=true 的 positive 用例",
      });
    }
    if (!hasNegative) {
      ctx.addIssue({
        code: "custom",
        path: ["cases"],
        message: "必须至少包含 1 条 expectedTrigger=false 的 negative 用例",
      });
    }
    const seenIds = new Set<string>();
    for (const [index, item] of data.cases.entries()) {
      if (seenIds.has(item.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["cases", index, "id"],
          message: `存在重复的 eval case id: "${item.id}"`,
        });
      }
      seenIds.add(item.id);
    }
  });

export type EvalCase = z.infer<typeof evalCaseSchema>;
export type EvalsFile = z.infer<typeof evalsFileSchema>;
