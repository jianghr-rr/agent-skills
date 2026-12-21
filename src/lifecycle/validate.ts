import { createRepoContext, type RepoContext } from "../lib/paths.js";
import {
  type ValidateResult,
  type ValidationIssue,
  validateSkillRepository,
} from "../validators/skill-validator.js";

export type { ValidationIssue };

export interface ValidateSkillsOptions extends Partial<RepoContext> {
  names?: string[];
  strict?: boolean;
}

export type ValidateSkillsResult = ValidateResult;

export function validateSkills(options: ValidateSkillsOptions = {}): ValidateSkillsResult {
  const ctx = createRepoContext(options);
  return validateSkillRepository({
    repoRoot: ctx.repoRoot,
    names: options.names,
    strict: options.strict,
  });
}
