import { z } from "zod";
import { StudioErrorPayloadSchema } from "../errors.js";
import { AssetIdSchema, LibraryIdSchema, PresetIdSchema, SourceIdSchema } from "../ids.js";
import {
  AssetKindSchema,
  HostIdSchema,
  HostScopeSchema,
  NativeTemplateIdSchema,
  Sha256HexSchema,
  SkillNameSchema,
  UpdatePolicySchema,
} from "./domain.js";
import {
  HandwrittenWorkflowManifestSchema,
  WorkflowSlotKeySchema,
  WorkflowSpecSchema,
} from "./workflow.js";

// --- CLI Unified JSON Output Envelope (contracts/cli-contract.md §3.1) ---

export const CliJsonEnvelopeSchema = z.object({
  ok: z.boolean(),
  command: z.string().min(1),
  dryRun: z.boolean(),
  activeLibraryId: LibraryIdSchema.nullable(),
  data: z.unknown(),
  warnings: z.array(z.string()),
  errors: z.array(StudioErrorPayloadSchema),
});

export type CliJsonEnvelope<T = unknown> = Omit<z.infer<typeof CliJsonEnvelopeSchema>, "data"> & {
  data: T;
};

// --- Desktop IPC Channels & Two-Step plan*/execute* Schemas (contracts/desktop-ipc-and-ui-contract.md) ---

export { IPC_CHANNELS, type IpcChannel } from "../ipc-channels.js";

export const EmptyPayloadSchema = z.object({}).optional();

// Library schemas
export const IpcLibraryInitRequestSchema = z.object({
  dir: z.string().trim().min(1),
  name: z.string().trim().min(1).max(100).optional(),
  activate: z.boolean().default(true),
});

export const IpcLibraryOpenRequestSchema = z.object({
  dir: z.string().trim().min(1),
  activate: z.boolean().default(true),
});

export const IpcLibrarySwitchRequestSchema = z.object({
  libraryIdOrDir: z.string().trim().min(1),
});

export const IpcLibraryRenameRequestSchema = z.object({
  libraryId: LibraryIdSchema,
  name: z.string().trim().min(1).max(100),
});

export const IpcShellOpenPathRequestSchema = z
  .object({
    path: z.string().trim().min(1).optional(),
    assetId: AssetIdSchema.optional(),
  })
  .refine((v) => Boolean(v.path || v.assetId), {
    message: "必须指定 path 或 assetId",
  });

export const IpcPickDirectoryRequestSchema = z
  .object({
    title: z.string().optional(),
    defaultPath: z.string().optional(),
    allowCreate: z.boolean().default(true),
  })
  .optional();

export const IpcFileFilterSchema = z.object({
  name: z.string().min(1),
  extensions: z.array(z.string().min(1)).min(1),
});

export const IpcPickFileRequestSchema = z
  .object({
    title: z.string().optional(),
    defaultPath: z.string().optional(),
    filters: z.array(IpcFileFilterSchema).optional(),
  })
  .optional();

export const IpcSaveFileRequestSchema = z
  .object({
    title: z.string().optional(),
    defaultPath: z.string().optional(),
    filters: z.array(IpcFileFilterSchema).optional(),
  })
  .optional();

// Scan & Asset schemas
export const IpcScanHostsRequestSchema = z
  .object({
    targets: z.array(HostIdSchema).optional(),
    allTargets: z.boolean().optional(),
    projectDirs: z.array(z.string().min(1)).optional(),
  })
  .optional();

export const IpcAssetListRequestSchema = z
  .object({
    kind: AssetKindSchema.optional(),
    search: z.string().optional(),
    category: z.string().optional(),
    includeArchived: z.boolean().default(false),
    onlyArchived: z.boolean().default(false),
  })
  .optional();

export const IpcAssetGetDetailRequestSchema = z.object({
  assetId: AssetIdSchema,
  recordView: z.boolean().default(true),
});

export const IpcAssetListReviewQueueRequestSchema = z
  .object({
    thresholdDays: z.number().int().min(0).max(3650).optional(),
  })
  .optional();

export const IpcAssetUpdatePersonalMetaRequestSchema = z.object({
  assetId: AssetIdSchema,
  zhName: z.string().optional(),
  purposeSummary: z.string().optional(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  notesMarkdown: z.string().optional(),
});

export const IpcAssetMarkReviewedRequestSchema = z.object({
  assetId: AssetIdSchema,
});

export const IpcAssetArchiveRequestSchema = z.object({
  assetId: AssetIdSchema,
  disableEnablements: z.boolean().default(false),
});

export const IpcAssetUnarchiveRequestSchema = z.object({
  assetId: AssetIdSchema,
});

// Two-step plan* / execute* schemas (all execute* require planDigest!)
export const PlanDigestGuardSchema = z.object({
  planDigest: Sha256HexSchema,
});

export const IpcAssetPlanRemoveRequestSchema = z.object({
  assetId: AssetIdSchema,
});

export const IpcAssetExecuteRemoveRequestSchema = PlanDigestGuardSchema.extend({
  assetId: AssetIdSchema,
  disableEnablements: z.boolean().default(false),
});

const CollectSelectionShape = {
  sourceIdOrLocator: z.string().trim().min(1),
  skillNames: z.array(SkillNameSchema).default([]),
  skillSubPaths: z.array(z.string().trim().min(1)).default([]),
  acknowledgeSecurityRisks: z.boolean().default(false),
};

function requireCollectSelection(
  value: { skillNames: readonly string[]; skillSubPaths: readonly string[] },
  ctx: z.RefinementCtx,
): void {
  if (value.skillNames.length === 0 && value.skillSubPaths.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["skillNames"],
      message: "至少需要指定一个 skillNames 或 skillSubPaths",
    });
  }
}

export const IpcCollectPlanRequestSchema = z
  .object(CollectSelectionShape)
  .superRefine(requireCollectSelection);

export const IpcCollectExecuteRequestSchema =
  PlanDigestGuardSchema.extend(CollectSelectionShape).superRefine(requireCollectSelection);

export const IpcEnablementPlanRequestSchema = z.object({
  action: z.enum(["enable", "disable"]),
  assetId: AssetIdSchema,
  targets: z.array(HostIdSchema).min(1),
  scope: HostScopeSchema.default("global"),
  projectDir: z.string().optional(),
  mode: z.enum(["stable", "dev"]).default("stable"),
  allowSwitchConflict: z.boolean().default(false),
});

export const IpcEnablementExecuteRequestSchema =
  IpcEnablementPlanRequestSchema.merge(PlanDigestGuardSchema);

export const IpcUpdatePlanBatchRequestSchema = z.object({
  assetIds: z.array(AssetIdSchema).optional(),
  batch: z.boolean().default(true),
});

export const IpcUpdateExecuteRequestSchema =
  IpcUpdatePlanBatchRequestSchema.merge(PlanDigestGuardSchema);

export const IpcRollbackExecuteRequestSchema = PlanDigestGuardSchema.extend({
  assetId: AssetIdSchema,
  targetRevisionOrSnapshotId: z.string().trim().min(1),
});

export const IpcExternalPlanAdoptRequestSchema = z.object({
  installPath: z.string().trim().min(1),
  acknowledgeSecurityRisks: z.boolean().default(false),
});

export const IpcExternalExecuteAdoptRequestSchema = PlanDigestGuardSchema.extend({
  installPath: z.string().trim().min(1),
  acknowledgeSecurityRisks: z.boolean().default(false),
});

export const IpcBackupPlanRestoreRequestSchema = z.object({
  archivePath: z.string().trim().min(1).optional(),
  fromLock: z.boolean().default(false),
  targetLibraryDir: z.string().trim().min(1).optional(),
  assetIds: z.array(AssetIdSchema).optional(),
  rebindHosts: z.boolean().default(false),
  rebindTargets: z.array(HostIdSchema).optional(),
});

export const IpcBackupExecuteRestoreRequestSchema =
  IpcBackupPlanRestoreRequestSchema.merge(PlanDigestGuardSchema);

export const IpcWorkflowGetSpecRequestSchema = z.object({
  assetId: AssetIdSchema,
});

export const IpcWorkflowPreviewCompiledRequestSchema = z.object({
  assetId: AssetIdSchema,
  spec: WorkflowSpecSchema.optional(),
});

export const IpcWorkflowGetDependencyGraphRequestSchema = z.object({
  assetId: AssetIdSchema,
});

export const IpcWorkflowGetImpactRequestSchema = z.object({
  assetId: AssetIdSchema,
});

export const IpcWorkflowSaveSpecRequestSchema = z
  .object({
    assetId: AssetIdSchema,
    spec: WorkflowSpecSchema.optional(),
    handwrittenManifest: HandwrittenWorkflowManifestSchema.optional(),
    compileSkillMd: z.boolean().default(true),
  })
  .refine(
    (val) => Boolean(val.spec || val.handwrittenManifest),
    "必须提供可视化 spec 或手写模式 handwrittenManifest",
  );

export const IpcWorkflowBindDependencyRequestSchema = z.object({
  workflowAssetId: AssetIdSchema,
  slotKey: WorkflowSlotKeySchema,
  targetAssetId: AssetIdSchema,
});

export const IpcWorkflowResolveConflictRequestSchema = PlanDigestGuardSchema.extend({
  assetId: AssetIdSchema,
  resolution: z.enum(["adopt-external-handwritten", "regenerate-from-spec"]),
  spec: WorkflowSpecSchema.optional(),
});

export const IpcGitGetStatusRequestSchema = z
  .object({
    fetchRemote: z.boolean().default(false),
  })
  .optional();

export const IpcGitGetFileDiffRequestSchema = z
  .object({
    filePath: z.string().trim().min(1).optional(),
  })
  .optional();

export const IpcGitPullRequestSchema = z
  .object({
    remote: z.string().trim().min(1).default("origin"),
    branch: z.string().trim().min(1).optional(),
  })
  .optional();

export const IpcCutoverPlanRequestSchema = z.object({
  fromRepoDir: z.string().trim().min(1),
  toLibraryDir: z.string().trim().min(1),
});

export const IpcGitCommitSelectedRequestSchema = PlanDigestGuardSchema.extend({
  files: z.array(z.string().min(1)).min(1),
  message: z.string().trim().min(1),
});

export const IpcGitPushRequestSchema = PlanDigestGuardSchema.extend({
  remote: z.string().trim().min(1).default("origin"),
  branch: z.string().trim().min(1).optional(),
});

// Additional basic IPC request schemas for remaining channels
export const IpcSourceInspectLocatorRequestSchema = z.object({
  locator: z.string().trim().min(1),
  defaultRef: z.string().trim().min(1).optional(),
  rootSubPath: z.string().trim().min(1).optional(),
});

export const IpcSourceAddRequestSchema = z.object({
  locator: z.string().trim().min(1),
  followed: z.boolean().default(true),
  defaultRef: z.string().trim().min(1).optional(),
  rootSubPath: z.string().trim().min(1).optional(),
});

export const IpcSourceSetFollowedRequestSchema = z.object({
  sourceId: SourceIdSchema,
  followed: z.boolean(),
});

export const IpcSourceRemoveRequestSchema = z.object({
  sourceId: SourceIdSchema,
});

export const IpcSourceRefreshRequestSchema = z
  .object({
    sourceId: SourceIdSchema.optional(),
  })
  .optional();

export const IpcSourceListDiscoveriesRequestSchema = z
  .object({
    includeCollected: z.boolean().optional(),
  })
  .optional();

export const IpcAuthSaveKeychainTokenRequestSchema = z.object({
  token: z.string().trim().min(1, "访问令牌不能为空"),
});

export const IpcProjectRegisterRequestSchema = z.object({
  dir: z.string().trim().min(1),
  name: z.string().trim().min(1).max(100).optional(),
});

export const IpcProjectUnregisterRequestSchema = z.object({
  idOrDir: z.string().trim().min(1),
});

export const IpcUpdateCheckRequestSchema = z
  .object({
    assetIds: z.array(AssetIdSchema).optional(),
    cachedOnly: z.boolean().default(false),
  })
  .optional();

export const IpcUpdateGetDiffRequestSchema = z.object({
  assetId: AssetIdSchema,
});

export const IpcRollbackListHistoryRequestSchema = z.object({
  assetId: AssetIdSchema,
});

export const IpcUpdateSetPolicyRequestSchema = z.object({
  target: z.union([AssetIdSchema, z.literal("global")]),
  policy: UpdatePolicySchema,
});

export const IpcUpdateSkipCandidateRequestSchema = z.object({
  assetId: AssetIdSchema,
  candidateTreeSha256: Sha256HexSchema.nullable(),
});

export const IpcUpdateSnoozeRequestSchema = z.object({
  assetId: AssetIdSchema,
  snoozeHours: z.number().min(0).max(8760),
});

export const IpcAssetCreateNativeRequestSchema = z.object({
  skillName: SkillNameSchema,
  kind: z.enum(["native", "composite"]).default("native"),
  authoringMode: z.enum(["handwritten", "visual"]).default("handwritten"),
  description: z.string().trim().min(1).max(1024).optional(),
  templateId: NativeTemplateIdSchema.optional(),
});

export const IpcSnapshotPublishRequestSchema = z.object({
  assetId: AssetIdSchema,
  versionLabel: z.string().trim().min(1).max(64).optional(),
  note: z.string().optional(),
  allowCompatWarnings: z.boolean().default(false),
});

export const IpcSnapshotListRequestSchema = z.object({
  assetId: AssetIdSchema,
  retentionLimit: z.number().int().min(1).max(500).optional(),
});

export const IpcAssetForkAdaptedRequestSchema = z.object({
  assetId: AssetIdSchema,
  skillName: SkillNameSchema.optional(),
});

export const IpcEditorReadTreeRequestSchema = z
  .object({
    assetId: AssetIdSchema.optional(),
    externalInstallPath: z.string().trim().min(1).optional(),
  })
  .refine(
    (val) => Boolean(val.assetId || val.externalInstallPath),
    "必须提供 assetId 或 externalInstallPath",
  );

export const IpcEditorReadFileRequestSchema = z
  .object({
    assetId: AssetIdSchema.optional(),
    externalInstallPath: z.string().trim().min(1).optional(),
    relativePath: z.string().trim().min(1),
  })
  .refine(
    (val) => Boolean(val.assetId || val.externalInstallPath),
    "必须提供 assetId 或 externalInstallPath",
  );

export const IpcEditorSaveFileRequestSchema = z.object({
  assetId: AssetIdSchema,
  relativePath: z.string().trim().min(1),
  content: z.string(),
});

export const IpcEditorDiffDevVsStableRequestSchema = z.object({
  assetId: AssetIdSchema,
});

export const IpcEditorOpenExternalRequestSchema = z.object({
  assetId: AssetIdSchema,
  relativePath: z.string().trim().min(1).optional(),
  editorCommand: z.string().trim().min(1).optional(),
  editorArgs: z.array(z.string()).optional(),
});

// US5 External installations IPC schemas
export const IpcExternalListRequestSchema = z
  .object({
    targets: z.array(HostIdSchema).optional(),
    allTargets: z.boolean().optional(),
    projectDirs: z.array(z.string().min(1)).optional(),
  })
  .optional();

export const IpcExternalInspectProvenanceRequestSchema = z.object({
  installPath: z.string().trim().min(1),
});

export const IpcExternalCheckUpstreamReadonlyRequestSchema = z.object({
  installPath: z.string().trim().min(1),
});

export const IpcExternalImportCopyRequestSchema = z.object({
  installPath: z.string().trim().min(1),
  skillName: SkillNameSchema.optional(),
  acknowledgeSecurityRisks: z.boolean().default(false),
});

export const IpcExternalRemoveBrokenSymlinksRequestSchema = z.object({
  installPaths: z.array(z.string().trim().min(1)).min(1),
});

export const IpcExternalRemoveInstallationRequestSchema = z.object({
  installPath: z.string().trim().min(1),
});

export const IpcProjectInspectSpecKitRequestSchema = z.object({
  projectDir: z.string().trim().min(1),
});

export const IpcProjectPlanSpecKitSetupRequestSchema = z.object({
  projectDir: z.string().trim().min(1),
  includeClaude: z.boolean().default(true),
});

export const IpcProjectExecuteSpecKitSetupRequestSchema = PlanDigestGuardSchema.extend({
  projectDir: z.string().trim().min(1),
  includeClaude: z.boolean().default(true),
});

// Feature 023: Audit, Draft File-Tree CRUD, Portable Presets, Share/Import & Companion Assistant IPC Schemas
export const IpcAuditRunRequestSchema = z
  .object({
    assetId: AssetIdSchema.optional(),
    externalInstallPath: z.string().trim().min(1).optional(),
  })
  .optional();

export const IpcEditorCreateEntryRequestSchema = z.object({
  assetId: AssetIdSchema,
  relativePath: z.string().trim().min(1),
  entryType: z.enum(["file", "directory"]),
  content: z.string().optional(),
});

export const IpcEditorRenameEntryRequestSchema = z.object({
  assetId: AssetIdSchema,
  fromRelativePath: z.string().trim().min(1),
  toRelativePath: z.string().trim().min(1),
});

export const IpcEditorDeleteEntryRequestSchema = z.object({
  assetId: AssetIdSchema,
  relativePath: z.string().trim().min(1),
});

export const IpcPresetSaveRequestSchema = z.object({
  presetId: PresetIdSchema.optional(),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
  assetIds: z.array(AssetIdSchema).min(1).max(100),
});

export const IpcPresetDeleteRequestSchema = z.object({
  presetId: PresetIdSchema,
});

export const IpcPresetPlanEnablementRequestSchema = z.object({
  action: z.enum(["enable", "disable"]),
  presetId: PresetIdSchema,
  targets: z.array(HostIdSchema).min(1),
  scope: HostScopeSchema.default("global"),
  projectDir: z.string().optional(),
  mode: z.enum(["stable", "dev"]).default("stable"),
  allowSwitchConflict: z.boolean().default(false),
});

export const IpcPresetExecuteEnablementRequestSchema =
  IpcPresetPlanEnablementRequestSchema.merge(PlanDigestGuardSchema);

export const IpcShareExportZipRequestSchema = z
  .object({
    outputZipPath: z.string().trim().min(1),
    assetIds: z.array(AssetIdSchema).optional(),
    presetId: PresetIdSchema.optional(),
  })
  .refine(
    (val) => Boolean((val.assetIds && val.assetIds.length > 0) || val.presetId),
    "导出分享压缩包至少需要指定 assetIds 或 presetId",
  );

const ShareImportShape = {
  sourcePath: z.string().trim().min(1),
  skillNames: z.array(SkillNameSchema).optional(),
  acknowledgeSecurityRisks: z.boolean().default(false),
};

export const IpcSharePlanImportRequestSchema = z.object(ShareImportShape);

export const IpcShareExecuteImportRequestSchema = PlanDigestGuardSchema.extend(ShareImportShape);

export const IpcAssistantInstallRequestSchema = z.object({}).optional();

// US6 Health Doctor, Offline Backup & Preferences IPC schemas
export const IpcDoctorRunRequestSchema = z
  .object({
    targets: z.array(HostIdSchema).optional(),
    allTargets: z.boolean().optional(),
    projectDirs: z.array(z.string().min(1)).optional(),
  })
  .optional();

export const IpcBackupInspectArchiveRequestSchema = z.object({
  archivePath: z.string().trim().min(1),
});

export const IpcBackupExportRequestSchema = z.object({
  archivePath: z.string().trim().min(1),
});

export const IpcSettingsUpdatePreferencesRequestSchema = z.object({
  autoCheckIntervalHours: z.number().min(0).max(168).optional(),
  snapshotRetentionCount: z.number().int().min(1).max(500).optional(),
  reviewThresholdDays: z.number().int().min(0).max(3650).optional(),
  externalEditorCommand: z.string().optional(),
});

export const IpcEnvelopeResponseSchema = z.object({
  ok: z.boolean(),
  data: z.unknown().optional(),
  error: StudioErrorPayloadSchema.optional(),
});

export type IpcEnvelopeResponse<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: z.infer<typeof StudioErrorPayloadSchema>;
};

export type IpcLibraryInitRequest = z.infer<typeof IpcLibraryInitRequestSchema>;
export type IpcLibraryOpenRequest = z.infer<typeof IpcLibraryOpenRequestSchema>;
export type IpcLibrarySwitchRequest = z.infer<typeof IpcLibrarySwitchRequestSchema>;
export type IpcScanHostsRequest = z.infer<typeof IpcScanHostsRequestSchema>;
export type IpcAssetListRequest = z.infer<typeof IpcAssetListRequestSchema>;
export type IpcAssetGetDetailRequest = z.infer<typeof IpcAssetGetDetailRequestSchema>;
export type IpcAssetUpdatePersonalMetaRequest = z.infer<
  typeof IpcAssetUpdatePersonalMetaRequestSchema
>;
export type IpcAssetArchiveRequest = z.infer<typeof IpcAssetArchiveRequestSchema>;
export type IpcAssetPlanRemoveRequest = z.infer<typeof IpcAssetPlanRemoveRequestSchema>;
export type IpcAssetExecuteRemoveRequest = z.infer<typeof IpcAssetExecuteRemoveRequestSchema>;
