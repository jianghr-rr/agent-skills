import { z } from "zod";

/**
 * Deterministic CLI exit codes defined in contracts/cli-contract.md §3.2:
 * - 0: Operation / dry-run preview / read-only check completed successfully
 * - 1: Invalid argument, schema validation failure, or target not found
 * - 2: Preflight conflict blocked (same-name collision, unmanaged external protection,
 *      active enablement/workflow reference block, planDigest drift, or protected path)
 * - 3: Partial or total upstream network / recovery material unavailable (existing version preserved)
 * - 4: Doctor --fail-on-issues detected health issues, or unresolved Git merge conflict
 */
export const CLI_EXIT_CODES = {
  SUCCESS: 0,
  INVALID_ARGUMENT: 1,
  CONFLICT_BLOCKED: 2,
  UPSTREAM_UNAVAILABLE: 3,
  HEALTH_OR_GIT_CONFLICT: 4,
} as const;

export type CliExitCode = (typeof CLI_EXIT_CODES)[keyof typeof CLI_EXIT_CODES];

export const STUDIO_ERROR_CODES = [
  "INVALID_ARGUMENT",
  "VALIDATION_FAILED",
  "NOT_FOUND",
  "NO_ACTIVE_LIBRARY",
  "CONFLICT_BLOCKED",
  "DEPENDENCY_REFERENCED",
  "ACTIVE_ENABLEMENT_BLOCKED",
  "PLAN_DIGEST_MISMATCH",
  "READONLY_ASSET",
  "PROTECTED_TARGET",
  "SANDBOX_VIOLATION",
  "UPSTREAM_UNREACHABLE",
  "RECOVERY_MATERIAL_INVALID",
  "HEALTH_ISSUES_FOUND",
  "GIT_MERGE_CONFLICT",
  "INTERNAL_ERROR",
] as const;

export type StudioErrorCode = (typeof STUDIO_ERROR_CODES)[number];

export const ERROR_CODE_TO_EXIT_CODE: Readonly<Record<StudioErrorCode, CliExitCode>> = {
  INVALID_ARGUMENT: CLI_EXIT_CODES.INVALID_ARGUMENT,
  VALIDATION_FAILED: CLI_EXIT_CODES.INVALID_ARGUMENT,
  NOT_FOUND: CLI_EXIT_CODES.INVALID_ARGUMENT,
  NO_ACTIVE_LIBRARY: CLI_EXIT_CODES.INVALID_ARGUMENT,
  CONFLICT_BLOCKED: CLI_EXIT_CODES.CONFLICT_BLOCKED,
  DEPENDENCY_REFERENCED: CLI_EXIT_CODES.CONFLICT_BLOCKED,
  ACTIVE_ENABLEMENT_BLOCKED: CLI_EXIT_CODES.CONFLICT_BLOCKED,
  PLAN_DIGEST_MISMATCH: CLI_EXIT_CODES.CONFLICT_BLOCKED,
  READONLY_ASSET: CLI_EXIT_CODES.CONFLICT_BLOCKED,
  PROTECTED_TARGET: CLI_EXIT_CODES.CONFLICT_BLOCKED,
  SANDBOX_VIOLATION: CLI_EXIT_CODES.CONFLICT_BLOCKED,
  UPSTREAM_UNREACHABLE: CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE,
  RECOVERY_MATERIAL_INVALID: CLI_EXIT_CODES.UPSTREAM_UNAVAILABLE,
  HEALTH_ISSUES_FOUND: CLI_EXIT_CODES.HEALTH_OR_GIT_CONFLICT,
  GIT_MERGE_CONFLICT: CLI_EXIT_CODES.HEALTH_OR_GIT_CONFLICT,
  INTERNAL_ERROR: CLI_EXIT_CODES.INVALID_ARGUMENT,
};

export const StudioErrorPayloadSchema = z.object({
  code: z.enum(STUDIO_ERROR_CODES),
  message: z.string().min(1),
  exitCode: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  details: z.record(z.string(), z.unknown()).optional(),
});

export type StudioErrorPayload = z.infer<typeof StudioErrorPayloadSchema>;

export class StudioError extends Error {
  readonly code: StudioErrorCode;
  readonly exitCode: CliExitCode;
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: StudioErrorCode,
    message: string,
    options?: {
      exitCode?: CliExitCode;
      details?: Readonly<Record<string, unknown>>;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "StudioError";
    this.code = code;
    this.exitCode = options?.exitCode ?? ERROR_CODE_TO_EXIT_CODE[code];
    if (options?.details) {
      this.details = options.details;
    }
  }

  toPayload(): StudioErrorPayload {
    return {
      code: this.code,
      message: this.message,
      exitCode: this.exitCode,
      ...(this.details ? { details: { ...this.details } } : {}),
    };
  }
}

export function toStudioError(error: unknown): StudioError {
  if (error instanceof StudioError) {
    return error;
  }
  if (error instanceof z.ZodError) {
    const summary = error.issues
      .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
      .join("; ");
    return new StudioError("VALIDATION_FAILED", summary || "数据契约校验失败", {
      cause: error,
    });
  }
  if (error instanceof Error) {
    return new StudioError("INTERNAL_ERROR", error.message, { cause: error });
  }
  return new StudioError("INTERNAL_ERROR", String(error));
}
