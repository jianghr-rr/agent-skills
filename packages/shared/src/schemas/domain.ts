import { z } from "zod";
import {
  AssetIdSchema,
  LibraryIdSchema,
  LockEntryIdSchema,
  PresetIdSchema,
  SnapshotIdSchema,
  SourceIdSchema,
} from "../ids.js";
import {
  type HandwrittenWorkflowManifest,
  HandwrittenWorkflowManifestSchema,
  type PortableDependencySlot,
  PortableDependencySlotSchema,
  type SkillWorkflow,
  SkillWorkflowSchema,
  type WorkflowBinding,
  WorkflowBindingSchema,
  type WorkflowSpec,
  WorkflowSpecSchema,
  type WorkflowStage,
  WorkflowStageSchema,
} from "./workflow.js";

export const SKILL_STUDIO_SCHEMA_VERSION = "1.0" as const;

export const SKILL_NAME_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const ISO_8601_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

export const SkillNameSchema = z
  .string()
  .min(1, "Skill 名称长度必须为 1–64 个字符")
  .max(64, "Skill 名称长度必须为 1–64 个字符")
  .regex(SKILL_NAME_REGEX, "Skill 名称仅允许小写字母、数字和单短横线，且不得以短横线开头或结尾");

export const Sha256HexSchema = z
  .string()
  .regex(SHA256_HEX_REGEX, "必须为 64 位小写十六进制 SHA-256 摘要");

export const IsoDateTimeSchema = z
  .string()
  .regex(ISO_8601_REGEX, "必须为合法 ISO-8601 时间戳")
  .refine((value) => !Number.isNaN(Date.parse(value)), "必须为可解析的 ISO-8601 时间戳");

// --- 2.1 Library & Multi-library Registration ---

export const LibraryManifestSchema = z.object({
  schemaVersion: z.literal(SKILL_STUDIO_SCHEMA_VERSION),
  libraryId: LibraryIdSchema,
  name: z.string().trim().min(1, "资产库名称不能为空").max(100, "资产库名称最多 100 个字符"),
  createdAt: IsoDateTimeSchema,
});

export type LibraryManifest = z.infer<typeof LibraryManifestSchema>;

export const RegisteredLibrarySchema = z.object({
  libraryId: LibraryIdSchema,
  rootPath: z.string().min(1),
  displayName: z.string().trim().min(1).max(100),
  isActive: z.boolean(),
  isGitRepo: z.boolean(),
  lastOpenedAt: IsoDateTimeSchema,
});

export type RegisteredLibrary = z.infer<typeof RegisteredLibrarySchema>;

export const RegisteredProjectSchema = z.object({
  projectId: z.string().min(1),
  rootPath: z.string().min(1),
  displayName: z.string().trim().min(1).max(100),
  registeredAt: IsoDateTimeSchema,
});

export type RegisteredProject = z.infer<typeof RegisteredProjectSchema>;

// --- 2.2 Asset, Development/Stable Dual-State & Update Policies ---

export const ASSET_KINDS = ["native", "adapted", "external", "composite"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
export const AssetKindSchema = z.enum(ASSET_KINDS);

export const AUTHORING_MODES = ["handwritten", "visual", "readonly"] as const;
export type AuthoringMode = (typeof AUTHORING_MODES)[number];
export const AuthoringModeSchema = z.enum(AUTHORING_MODES);

export const CONCRETE_UPDATE_POLICIES = ["standard", "cautious", "locked", "paused"] as const;
export type ConcreteUpdatePolicy = (typeof CONCRETE_UPDATE_POLICIES)[number];
export const ConcreteUpdatePolicySchema = z.enum(CONCRETE_UPDATE_POLICIES);

export const UPDATE_POLICIES = ["standard", "cautious", "locked", "paused", "inherit"] as const;
export type UpdatePolicy = (typeof UPDATE_POLICIES)[number];
export const UpdatePolicySchema = z.enum(UPDATE_POLICIES);

export { type PortableDependencySlot, PortableDependencySlotSchema };

export const UpstreamOriginSchema = z.object({
  sourceId: SourceIdSchema.optional(),
  repoUrl: z.string().trim().min(1).optional(),
  subPath: z.string().trim().min(1).optional(),
  baseRevisionSha: z.string().trim().min(1).optional(),
});

export type UpstreamOrigin = z.infer<typeof UpstreamOriginSchema>;

export const AssetManifestEntrySchema = z
  .object({
    assetId: AssetIdSchema,
    skillName: SkillNameSchema,
    kind: AssetKindSchema,
    authoringMode: AuthoringModeSchema,
    sourceRef: z.string().trim().min(1),
    upstreamOrigin: UpstreamOriginSchema.optional(),
    activeStableSnapshotId: SnapshotIdSchema.nullable().default(null),
    updatePolicy: UpdatePolicySchema.default("inherit"),
    portableDependencies: z.array(PortableDependencySlotSchema).optional(),
    securityRiskAcknowledgedAt: IsoDateTimeSchema.optional(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .superRefine((entry, ctx) => {
    if (entry.kind === "external" && entry.authoringMode !== "readonly") {
      ctx.addIssue({
        code: "custom",
        path: ["authoringMode"],
        message: '第三方受管资产 (kind === "external") 的 authoringMode 必须固定为 "readonly"',
      });
    }
    if (entry.kind !== "external" && entry.authoringMode === "readonly") {
      ctx.addIssue({
        code: "custom",
        path: ["authoringMode"],
        message: '非 external 资产的 authoringMode 不得为 "readonly"',
      });
    }
    if (entry.kind !== "external" && entry.securityRiskAcknowledgedAt !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["securityRiskAcknowledgedAt"],
        message: "仅第三方只读资产 (external) 允许记录外部安全风险知情确认时间",
      });
    }
  });

export type AssetManifestEntry = z.infer<typeof AssetManifestEntrySchema>;

export const LibraryAssetsFileSchema = z.object({
  schemaVersion: z.literal(SKILL_STUDIO_SCHEMA_VERSION),
  defaultUpdatePolicy: ConcreteUpdatePolicySchema.default("standard"),
  assets: z.array(AssetManifestEntrySchema),
});

export type LibraryAssetsFile = z.infer<typeof LibraryAssetsFileSchema>;

export const StableSnapshotSchema = z.object({
  snapshotId: SnapshotIdSchema,
  assetId: AssetIdSchema,
  versionLabel: z.string().trim().min(1).max(64),
  treeSha256: Sha256HexSchema,
  note: z.string().optional(),
  publishedAt: IsoDateTimeSchema,
});

export type StableSnapshot = z.infer<typeof StableSnapshotSchema>;

// --- 2.3 Source Records & External Collection Locks ---

export const SOURCE_TYPES = ["github", "local"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export const SourceTypeSchema = z.enum(SOURCE_TYPES);

const SafeNonFlagStringSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (val) => !val.startsWith("-") && !val.includes("\0"),
    "标识或地址不得以 '-' 开头或包含空字节",
  );

export const SourceRecordSchema = z.object({
  sourceId: SourceIdSchema,
  type: SourceTypeSchema,
  locator: SafeNonFlagStringSchema,
  defaultRef: SafeNonFlagStringSchema.optional(),
  rootSubPath: z.string().trim().min(1).optional(),
  followed: z.boolean(),
  addedAt: IsoDateTimeSchema,
});

export type SourceRecord = z.infer<typeof SourceRecordSchema>;

export const SourcesFileSchema = z.object({
  schemaVersion: z.literal(SKILL_STUDIO_SCHEMA_VERSION),
  sources: z.array(SourceRecordSchema),
});

export type SourcesFile = z.infer<typeof SourcesFileSchema>;

export const ExternalCollectionLockSchema = z.object({
  lockEntryId: LockEntryIdSchema,
  assetId: AssetIdSchema,
  sourceType: SourceTypeSchema,
  repoUrlOrPath: SafeNonFlagStringSchema,
  skillSubPath: z.string().trim().min(1),
  skillName: SkillNameSchema,
  lockedCommitSha: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{7,64}$/i, "lockedCommitSha 必须为 7-64 位十六进制 Git 提交哈希")
    .nullable(),
  lockedTreeSha256: Sha256HexSchema,
  lockedAt: IsoDateTimeSchema,
});

export type ExternalCollectionLock = z.infer<typeof ExternalCollectionLockSchema>;

export const CollectionsLockFileSchema = z.object({
  schemaVersion: z.literal(SKILL_STUDIO_SCHEMA_VERSION),
  entries: z.array(ExternalCollectionLockSchema),
});

export type CollectionsLockFile = z.infer<typeof CollectionsLockFileSchema>;

// --- 2.5 Personal Metadata & Review Records ---

export const PersonalMetadataSchema = z.object({
  assetId: AssetIdSchema,
  libraryId: LibraryIdSchema,
  zhName: z.string().optional(),
  purposeSummary: z.string().optional(),
  category: z.string().optional(),
  tags: z.array(z.string()).default([]),
  notesMarkdown: z.string().optional(),
  isArchived: z.boolean().default(false),
  updatedAt: IsoDateTimeSchema,
});

export type PersonalMetadata = z.infer<typeof PersonalMetadataSchema>;

export const VERIFIED_INVOCATION_STATES = ["verified", "unknown"] as const;
export type VerifiedInvocationState = (typeof VERIFIED_INVOCATION_STATES)[number];
export const VerifiedInvocationStateSchema = z.enum(VERIFIED_INVOCATION_STATES);

export const ReviewRecordSchema = z
  .object({
    assetId: AssetIdSchema,
    collectedAt: IsoDateTimeSchema,
    lastViewedAt: IsoDateTimeSchema.nullable().default(null),
    lastUpdatedAt: IsoDateTimeSchema.nullable().default(null),
    lastReviewedAt: IsoDateTimeSchema.nullable().default(null),
    verifiedInvocationState: VerifiedInvocationStateSchema.default("unknown"),
    lastVerifiedInvokedAt: IsoDateTimeSchema.nullable().default(null),
  })
  .superRefine((record, ctx) => {
    if (record.verifiedInvocationState === "unknown" && record.lastVerifiedInvokedAt !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["lastVerifiedInvokedAt"],
        message: '缺乏宿主实证 (verifiedInvocationState === "unknown") 时不得记录调用时间',
      });
    }
  });

export type ReviewRecord = z.infer<typeof ReviewRecordSchema>;

// --- 2.6 Workflow Spec & Portable Bindings (re-exported from schemas/workflow.ts) ---

export {
  type HandwrittenWorkflowManifest,
  HandwrittenWorkflowManifestSchema,
  type SkillWorkflow,
  SkillWorkflowSchema,
  type WorkflowBinding,
  WorkflowBindingSchema,
  type WorkflowSpec,
  WorkflowSpecSchema,
  type WorkflowStage,
  WorkflowStageSchema,
};

// --- 2.7 Host Enablement Evaluation & Update Candidate ---

export const STUDIO_HOST_IDS = ["codex", "claude", "antigravity", "agents"] as const;
export type StudioHostId = (typeof STUDIO_HOST_IDS)[number];
export const HostIdSchema = z.enum(STUDIO_HOST_IDS);

export const STUDIO_HOST_SCOPES = ["global", "project"] as const;
export type StudioHostScope = (typeof STUDIO_HOST_SCOPES)[number];
export const HostScopeSchema = z.enum(STUDIO_HOST_SCOPES);

export const HOST_OWNERSHIP_VALUES = [
  "managed-active-library",
  "managed-other-library",
  "external-symlink",
  "external-directory",
  "stale-managed-symlink",
  "broken-external-symlink",
] as const;
export type HostOwnership = (typeof HOST_OWNERSHIP_VALUES)[number];
export const HostOwnershipSchema = z.enum(HOST_OWNERSHIP_VALUES);

export const HOST_INSTALL_STATES = ["not-installed", "installed"] as const;
export type HostInstallState = (typeof HOST_INSTALL_STATES)[number];
export const HostInstallStateSchema = z.enum(HOST_INSTALL_STATES);

export const HOST_ENABLE_STATES = ["enabled", "disabled", "conflict"] as const;
export type HostEnableState = (typeof HOST_ENABLE_STATES)[number];
export const HostEnableStateSchema = z.enum(HOST_ENABLE_STATES);

export const HOST_LOAD_STATES = ["verified-loaded", "shadowed", "unknown"] as const;
export type HostLoadState = (typeof HOST_LOAD_STATES)[number];
export const HostLoadStateSchema = z.enum(HOST_LOAD_STATES);

export const HostEnablementEvaluationSchema = z.object({
  hostId: HostIdSchema,
  scope: HostScopeSchema,
  projectId: z.string().nullable().default(null),
  projectPath: z.string().nullable().default(null),
  targetDir: z.string().min(1),
  normalizedTargetDir: z.string().min(1),
  installPath: z.string().min(1),
  skillName: z.string().min(1),
  sharedHosts: z.array(HostIdSchema),
  ownership: HostOwnershipSchema,
  managedLibraryId: LibraryIdSchema.nullable().default(null),
  managedAssetId: AssetIdSchema.nullable().default(null),
  managedMode: z.enum(["stable", "dev"]).nullable().default(null),
  linkTarget: z.string().nullable().default(null),
  resolvedRealPath: z.string().nullable().default(null),
  installState: HostInstallStateSchema,
  enableState: HostEnableStateSchema,
  hostLoadState: HostLoadStateSchema,
  shadowedByHostId: HostIdSchema.nullable().default(null),
});

export type HostEnablementEvaluation = z.infer<typeof HostEnablementEvaluationSchema>;

export const UPDATE_CHECK_STATUSES = [
  "up-to-date",
  "update-available",
  "local-modified",
  "check-failed",
] as const;
export type UpdateCheckStatus = (typeof UPDATE_CHECK_STATUSES)[number];
export const UpdateCheckStatusSchema = z.enum(UPDATE_CHECK_STATUSES);

export const UpdateCandidateSchema = z.object({
  assetId: AssetIdSchema,
  currentRevisionSha: z.string().nullable().default(null),
  currentTreeSha256: Sha256HexSchema,
  candidateRevisionSha: z.string().nullable().default(null),
  candidateTreeSha256: Sha256HexSchema.nullable().default(null),
  skippedTreeSha256: Sha256HexSchema.nullable().default(null),
  snoozedUntil: IsoDateTimeSchema.nullable().default(null),
  lastCheckStatus: UpdateCheckStatusSchema,
  lastCheckError: z.string().nullable().default(null),
  lastCheckedAt: IsoDateTimeSchema,
});

export type UpdateCandidate = z.infer<typeof UpdateCandidateSchema>;

// --- 2.4 Discovered External Installation & Provenance Evaluation ---

export const EXTERNAL_ENTRY_KINDS = [
  "external-symlink",
  "external-directory",
  "broken-external-symlink",
] as const;
export type ExternalEntryKind = (typeof EXTERNAL_ENTRY_KINDS)[number];
export const ExternalEntryKindSchema = z.enum(EXTERNAL_ENTRY_KINDS);

export const PROVENANCE_CONFIDENCES = ["verified", "probable", "unverified"] as const;
export type ProvenanceConfidence = (typeof PROVENANCE_CONFIDENCES)[number];
export const ProvenanceConfidenceSchema = z.enum(PROVENANCE_CONFIDENCES);

export const ADOPTABLE_STATUSES = [
  "eligible",
  "blocked-protected",
  "blocked-unmanaged-owner",
  "blocked-unknown-origin",
] as const;
export type AdoptableStatus = (typeof ADOPTABLE_STATUSES)[number];
export const AdoptableStatusSchema = z.enum(ADOPTABLE_STATUSES);

export const ExternalHostTargetSchema = z.object({
  hostId: HostIdSchema,
  scope: HostScopeSchema,
  projectId: z.string().nullable().default(null),
  projectPath: z.string().nullable().default(null),
});

export type ExternalHostTarget = z.infer<typeof ExternalHostTargetSchema>;

export const DiscoveredExternalInstallationSchema = z.object({
  installPath: z.string().min(1),
  resolvedRealPath: z.string().nullable().default(null),
  linkTarget: z.string().nullable().default(null),
  hostTargets: z.array(ExternalHostTargetSchema),
  entryKind: ExternalEntryKindSchema,
  detectedSkillName: z.string().min(1),
  provenanceConfidence: ProvenanceConfidenceSchema,
  provenanceEvidence: z.array(z.string()),
  adoptableStatus: AdoptableStatusSchema,
  blockReason: z.string().nullable().default(null),
  verifiedUpstream: z
    .object({
      sourceType: SourceTypeSchema,
      locator: z.string().min(1),
      skillSubPath: z.string().min(1),
      commitSha: z.string().nullable().default(null),
      baselineTreeSha256: Sha256HexSchema.nullable().default(null),
    })
    .nullable()
    .default(null),
  hasLocalModifications: z.boolean().default(false),
});

export type DiscoveredExternalInstallation = z.infer<typeof DiscoveredExternalInstallationSchema>;

// --- 2.8 Health Doctor & Offline Backup Manifest Schemas ---

export const DOCTOR_ISSUE_CATEGORIES = [
  "stale-managed-symlink",
  "broken-external-symlink",
  "external-directory-symlink-conflict",
  "duplicate-physical-copies",
  "host-precedence-shadowing",
  "missing-or-conflicting-dependency",
  "skill-security-or-integrity-risk",
] as const;
export type DoctorIssueCategory = (typeof DOCTOR_ISSUE_CATEGORIES)[number];
export const DoctorIssueCategorySchema = z.enum(DOCTOR_ISSUE_CATEGORIES);

export const DoctorIssueItemSchema = z.object({
  issueId: z.string().min(1),
  category: DoctorIssueCategorySchema,
  severity: z.enum(["error", "warning"]),
  skillName: z.string().min(1),
  affectedPaths: z.array(z.string().min(1)),
  hosts: z.array(HostIdSchema),
  assetId: AssetIdSchema.nullable().default(null),
  summary: z.string().min(1),
  remediationHint: z.string().min(1),
});

export type DoctorIssueItem = z.infer<typeof DoctorIssueItemSchema>;

export const BackupFileIntegrityEntrySchema = z.object({
  path: z.string().min(1),
  sizeBytes: z.number().int().min(0),
  sha256: Sha256HexSchema,
});

export type BackupFileIntegrityEntry = z.infer<typeof BackupFileIntegrityEntrySchema>;

export const BackupManifestSchema = z.object({
  schemaVersion: z.literal(SKILL_STUDIO_SCHEMA_VERSION),
  exportedAt: IsoDateTimeSchema,
  sourceLibraryId: LibraryIdSchema,
  sourceLibraryName: z.string().min(1).max(100),
  assetCount: z.number().int().min(0),
  files: z.array(BackupFileIntegrityEntrySchema),
});

export type BackupManifest = z.infer<typeof BackupManifestSchema>;

export const StudioPreferencesSchema = z.object({
  autoCheckIntervalHours: z.number().min(0).max(168).default(6),
  snapshotRetentionCount: z.number().int().min(1).max(500).default(20),
  reviewThresholdDays: z.number().int().min(0).max(3650).default(30),
  externalEditorCommand: z.string().default(""),
});

export type StudioPreferences = z.infer<typeof StudioPreferencesSchema>;

// --- 2.9 3-Tier Dual-Track Skill Audit, Templates, Structured Overview & Portable Presets (Feature 023) ---

export const SKILL_AUDIT_TIERS = ["fatal", "security", "compat"] as const;
export type SkillAuditTier = (typeof SKILL_AUDIT_TIERS)[number];
export const SkillAuditTierSchema = z.enum(SKILL_AUDIT_TIERS);

export const SKILL_AUDIT_HIGHEST_LEVELS = ["pass", "compat", "security", "fatal"] as const;
export type SkillAuditHighestLevel = (typeof SKILL_AUDIT_HIGHEST_LEVELS)[number];
export const SkillAuditHighestLevelSchema = z.enum(SKILL_AUDIT_HIGHEST_LEVELS);

export const SkillAuditIssueSchema = z.object({
  ruleId: z.string().trim().min(1),
  tier: SkillAuditTierSchema,
  severity: z.enum(["error", "warning"]),
  file: z.string().trim().min(1),
  line: z.number().int().min(1).optional(),
  title: z.string().trim().min(1),
  message: z.string().trim().min(1),
  remediation: z.string().trim().min(1),
});

export type SkillAuditIssue = z.infer<typeof SkillAuditIssueSchema>;

export const SkillAuditReportSchema = z.object({
  skillName: z.string().trim().min(1),
  highestLevel: SkillAuditHighestLevelSchema,
  canCollectExternal: z.boolean(),
  requiresSecurityAcknowledgement: z.boolean(),
  canPublishNative: z.boolean(),
  canPublishNativeWithWarnings: z.boolean(),
  compatLabels: z.array(z.string().min(1)),
  issues: z.array(SkillAuditIssueSchema),
});

export type SkillAuditReport = z.infer<typeof SkillAuditReportSchema>;

export const NATIVE_TEMPLATE_IDS = ["guidance", "scaffold", "automation"] as const;
export type NativeTemplateId = (typeof NATIVE_TEMPLATE_IDS)[number];
export const NativeTemplateIdSchema = z.enum(NATIVE_TEMPLATE_IDS);

export const AssetStructuredOverviewSchema = z.object({
  summary: z.string(),
  invocationMode: z.enum(["auto", "explicit"]),
  invocationLabel: z.string().min(1),
  referenceFiles: z.array(z.string().min(1)),
  scriptFiles: z.array(z.string().min(1)),
  resourceFiles: z.array(z.string().min(1)),
  totalFileCount: z.number().int().min(0),
  audit: SkillAuditReportSchema,
});

export type AssetStructuredOverview = z.infer<typeof AssetStructuredOverviewSchema>;

export const PresetMemberItemSchema = z.object({
  assetId: AssetIdSchema,
  skillName: SkillNameSchema,
});

export type PresetMemberItem = z.infer<typeof PresetMemberItemSchema>;

export const SkillPresetSchema = z
  .object({
    presetId: PresetIdSchema,
    name: z.string().trim().min(1, "常用组合名称不能为空").max(80, "常用组合名称最多 80 个字符"),
    description: z.string().trim().max(240, "常用组合说明最多 240 个字符").optional(),
    items: z
      .array(PresetMemberItemSchema)
      .min(1, "常用组合至少需要包含 1 个技能")
      .max(100, "单个常用组合最多包含 100 个技能"),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .superRefine((preset, ctx) => {
    const seenAssets = new Set<string>();
    const seenNames = new Set<string>();
    for (let i = 0; i < preset.items.length; i++) {
      const item = preset.items[i];
      if (!item) continue;
      if (seenAssets.has(item.assetId)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "assetId"],
          message: `常用组合内不可重复添加同一技能资产 (${item.skillName})`,
        });
      }
      seenAssets.add(item.assetId);

      if (seenNames.has(item.skillName)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "skillName"],
          message: `同一常用组合内不可同时包含两个同名技能 "${item.skillName}"（同一工具目录同名唯一）`,
        });
      }
      seenNames.add(item.skillName);
    }
  });

export type SkillPreset = z.infer<typeof SkillPresetSchema>;

export const PresetsFileSchema = z.object({
  schemaVersion: z.literal(SKILL_STUDIO_SCHEMA_VERSION),
  presets: z.array(SkillPresetSchema),
});

export type PresetsFile = z.infer<typeof PresetsFileSchema>;
