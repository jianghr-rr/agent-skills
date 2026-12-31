import {
  type AssetId,
  DOCTOR_ISSUE_CATEGORIES,
  type DoctorIssueCategory,
  type DoctorIssueItem,
  DoctorIssueItemSchema,
  type HostEnablementEvaluation,
  type LibraryId,
  STUDIO_HOST_IDS,
  type StudioHostId,
  type StudioPreferences,
  StudioPreferencesSchema,
} from "@skill-studio/shared";
import { DEFAULT_REVIEW_THRESHOLD_DAYS } from "../authoring/personal-knowledge-service.js";
import { DEFAULT_SNAPSHOT_RETENTION_COUNT } from "../authoring/snapshot-service.js";
import type { StudioEngineContext } from "../context.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import { hasLibraryManifest, readLibraryAssetsFile } from "../storage/library-manifest-store.js";
import { readCompositePortableDependencies } from "../workflows/dag-and-binding-service.js";
import { auditLibraryAsset } from "./skill-audit-service.js";

export const DEFAULT_AUTO_CHECK_HOURS = 6;

export interface RunHealthDoctorOptions {
  readonly targets?: readonly StudioHostId[];
  readonly allTargets?: boolean;
  readonly projectDirs?: readonly string[];
  readonly nowIso?: string;
}

export interface HealthDiagnosticReport {
  readonly activeLibraryId: LibraryId | null;
  readonly checkedAt: string;
  readonly readOnly: true;
  readonly totalIssues: number;
  readonly byCategory: Readonly<Record<DoctorIssueCategory, DoctorIssueItem[]>>;
  readonly issues: DoctorIssueItem[];
  readonly externalInstallationsCount: number;
}

/**
 * Read current user preferences without mutating SQLite if uninitialized (`R-07`, `T056`).
 */
export function getStudioPreferences(ctx: StudioEngineContext): StudioPreferences {
  const store = ctx.getExistingSqliteStoreOrNull();
  return StudioPreferencesSchema.parse({
    autoCheckIntervalHours:
      store?.getSetting<number>("autoCheckIntervalHours", DEFAULT_AUTO_CHECK_HOURS) ??
      DEFAULT_AUTO_CHECK_HOURS,
    snapshotRetentionCount:
      store?.getSetting<number>("snapshotRetentionCount", DEFAULT_SNAPSHOT_RETENTION_COUNT) ??
      DEFAULT_SNAPSHOT_RETENTION_COUNT,
    reviewThresholdDays:
      store?.getSetting<number>("reviewThresholdDays", DEFAULT_REVIEW_THRESHOLD_DAYS) ??
      DEFAULT_REVIEW_THRESHOLD_DAYS,
    externalEditorCommand: store?.getSetting<string>("externalEditorCommand", "") ?? "",
  });
}

/**
 * Update user preferences in L3 `app_settings` (`R-07`, `T056`).
 */
export function updateStudioPreferences(
  ctx: StudioEngineContext,
  input: {
    autoCheckIntervalHours?: number;
    snapshotRetentionCount?: number;
    reviewThresholdDays?: number;
    externalEditorCommand?: string;
    nowIso?: string;
  },
): StudioPreferences {
  const current = getStudioPreferences(ctx);
  const next = StudioPreferencesSchema.parse({
    autoCheckIntervalHours: input.autoCheckIntervalHours ?? current.autoCheckIntervalHours,
    snapshotRetentionCount: input.snapshotRetentionCount ?? current.snapshotRetentionCount,
    reviewThresholdDays: input.reviewThresholdDays ?? current.reviewThresholdDays,
    externalEditorCommand:
      input.externalEditorCommand !== undefined
        ? input.externalEditorCommand.trim()
        : current.externalEditorCommand,
  });

  if (ctx.dryRun) {
    return next;
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  return ctx.withWriteLockSync(() => {
    ctx.sqliteStore.setSetting("autoCheckIntervalHours", next.autoCheckIntervalHours, nowIso);
    ctx.sqliteStore.setSetting("snapshotRetentionCount", next.snapshotRetentionCount, nowIso);
    ctx.sqliteStore.setSetting("reviewThresholdDays", next.reviewThresholdDays, nowIso);
    ctx.sqliteStore.setSetting("externalEditorCommand", next.externalEditorCommand, nowIso);
    return next;
  });
}

function uniqueHosts(evals: readonly HostEnablementEvaluation[]): StudioHostId[] {
  const set = new Set<StudioHostId>();
  for (const ev of evals) {
    for (const h of ev.sharedHosts) {
      set.add(h);
    }
  }
  return [...set];
}

/**
 * Default read-only 6-category environment & dependency health diagnostic engine (`AC-24`, `FR-019`, `T053`).
 * Strictly performs ZERO file mutations and ZERO automatic deletions on ambiguous or broken targets.
 */
export function runHealthDoctor(
  ctx: StudioEngineContext,
  options: RunHealthDoctorOptions = {},
): HealthDiagnosticReport {
  const checkedAt = options.nowIso ?? new Date().toISOString();
  const activeLibrary = ctx.resolveEffectiveLibrary({ requireActive: false });
  const scan = scanInstallations(ctx, {
    targets: options.targets ?? STUDIO_HOST_IDS,
    allTargets: options.allTargets ?? (!options.targets || options.targets.length === 0),
    ...(options.projectDirs ? { projectDirs: options.projectDirs } : {}),
  });

  const byCategory: Record<DoctorIssueCategory, DoctorIssueItem[]> = {
    "stale-managed-symlink": [],
    "broken-external-symlink": [],
    "external-directory-symlink-conflict": [],
    "duplicate-physical-copies": [],
    "host-precedence-shadowing": [],
    "missing-or-conflicting-dependency": [],
    "skill-security-or-integrity-risk": [],
  };

  let seq = 0;
  const pushIssue = (item: Omit<DoctorIssueItem, "issueId">): void => {
    seq++;
    const parsed = DoctorIssueItemSchema.parse({
      ...item,
      issueId: `doc-${String(seq).padStart(3, "0")}`,
    });
    byCategory[parsed.category].push(parsed);
  };

  // 1. Stale managed symlinks & 2. Broken external symlinks & 5. Host precedence shadowing
  for (const ev of scan.evaluations) {
    if (ev.ownership === "stale-managed-symlink") {
      pushIssue({
        category: "stale-managed-symlink",
        severity: "error",
        skillName: ev.skillName,
        affectedPaths: [ev.installPath],
        hosts: ev.sharedHosts,
        assetId: ev.managedAssetId,
        summary: `已开启技能的原文件已丢失（${ev.skillName}）`,
        remediationHint:
          "可在“应用工具”页重新开启该技能、从备份恢复，或确认后关闭这条失效记录（系统不会擅自自动删除）。",
      });
    } else if (ev.ownership === "broken-external-symlink") {
      pushIssue({
        category: "broken-external-symlink",
        severity: "warning",
        skillName: ev.skillName,
        affectedPaths: [ev.installPath],
        hosts: ev.sharedHosts,
        assetId: null,
        summary: `电脑原有的外部技能链接已找不到原文件（${ev.skillName}）`,
        remediationHint:
          "这项技能不由 Skill Studio 管理，系统不会自动清理，请检查原安装工具或手动移除失效文件。",
      });
    }

    if (ev.hostLoadState === "shadowed") {
      pushIssue({
        category: "host-precedence-shadowing",
        severity: "warning",
        skillName: ev.skillName,
        affectedPaths: [ev.installPath],
        hosts: ev.sharedHosts,
        assetId: ev.managedAssetId,
        summary: `同名优先级覆盖提醒：共享目录中的 "${ev.skillName}" 会被 ${ev.shadowedByHostId ?? "antigravity"} 专属目录中的同名技能优先覆盖`,
        remediationHint:
          "Google Antigravity 专属技能目录优先于共享目录加载，请确认两处版本是否符合预期。",
      });
    }
  }

  // Group installed evaluations by skillName for categories (3) & (4)
  const activeLibrarySkillNames = new Set<string>();
  const activeAssets =
    activeLibrary && hasLibraryManifest(activeLibrary.rootPath)
      ? readLibraryAssetsFile(activeLibrary.rootPath).assets
      : [];
  for (const asset of activeAssets) {
    activeLibrarySkillNames.add(asset.skillName);
  }

  const evalsBySkillName = new Map<string, HostEnablementEvaluation[]>();
  for (const ev of scan.evaluations) {
    if (ev.installState !== "installed") continue;
    const list = evalsBySkillName.get(ev.skillName) ?? [];
    list.push(ev);
    evalsBySkillName.set(ev.skillName, list);
  }

  for (const [skillName, group] of evalsBySkillName.entries()) {
    // 3. External real directory & symlink / managed asset conflict
    const externalDirs = group.filter((e) => e.ownership === "external-directory");
    const externalLinks = group.filter((e) => e.ownership === "external-symlink");
    const managedLinks = group.filter(
      (e) => e.ownership === "managed-active-library" || e.ownership === "managed-other-library",
    );

    const hasDirVsLinkMix =
      externalDirs.length > 0 && (externalLinks.length > 0 || managedLinks.length > 0);
    const hasUnmanagedBlockingActiveLibrary =
      (externalDirs.length > 0 || externalLinks.length > 0) &&
      activeLibrarySkillNames.has(skillName);

    if (hasDirVsLinkMix || hasUnmanagedBlockingActiveLibrary) {
      const conflictEvals = [
        ...externalDirs,
        ...externalLinks,
        ...(hasDirVsLinkMix ? managedLinks : []),
      ];
      const uniquePaths = [...new Set(conflictEvals.map((e) => e.installPath))];
      pushIssue({
        category: "external-directory-symlink-conflict",
        severity: "warning",
        skillName,
        affectedPaths: uniquePaths,
        hosts: uniqueHosts(conflictEvals),
        assetId: managedLinks[0]?.managedAssetId ?? null,
        summary: hasDirVsLinkMix
          ? `技能 "${skillName}" 在不同宿主间同时存在外部实体目录与软链接安装冲突`
          : `技能 "${skillName}" 在宿主目录存在未接管外部安装，与当前活动资产库同名受管资产冲突`,
        remediationHint:
          "普通启用严禁直接覆盖未接管外部安装；如需统一纳管，请审阅外部安装来源证据后执行“导入独立副本”或“显式接管 (Adopt)”。",
      });
    }

    // 4. Duplicate physical copies across multiple host directories
    // Skip project-scoped `speckit-*` dual integrations (`.agents/skills/` + `.claude/skills/`),
    // which are intentionally maintained as separate manifests by `specify-cli`.
    const isProjectSpeckitDualIntegration =
      skillName.startsWith("speckit-") && externalDirs.every((e) => e.scope === "project");
    if (externalDirs.length >= 2 && !isProjectSpeckitDualIntegration) {
      const distinctPhysicalPaths = new Set(
        externalDirs.map((e) => e.resolvedRealPath ?? e.installPath),
      );
      if (distinctPhysicalPaths.size >= 2) {
        pushIssue({
          category: "duplicate-physical-copies",
          severity: "warning",
          skillName,
          affectedPaths: [...distinctPhysicalPaths],
          hosts: uniqueHosts(externalDirs),
          assetId: null,
          summary: `技能 "${skillName}" 在 ${distinctPhysicalPaths.size} 个宿主目录中存在独立的重复物理实体副本`,
          remediationHint:
            "多份独立物理拷贝易导致版本漂移，建议导入或显式接管为单一受管资产并通过软链接按宿主启用。",
        });
      }
    }
  }

  // 6. Missing dependencies & same-name dependency conflicts in active library composite workflows
  if (activeLibrary && activeAssets.length > 0) {
    const store = ctx.getExistingSqliteStoreOrNull();
    const bindings = store?.listWorkflowBindingsByLibrary(activeLibrary.libraryId) ?? [];
    const bindingBySlot = new Map<string, AssetId>(
      bindings.map((b) => [`${b.workflowAssetId}:${b.slotKey}`, b.boundTargetAssetId]),
    );
    const assetById = new Map(activeAssets.map((a) => [a.assetId, a]));

    for (const wf of activeAssets) {
      if (wf.kind !== "composite") continue;
      const slots = readCompositePortableDependencies(activeLibrary.rootPath, wf);
      const resolvedBySkillName = new Map<string, AssetId>();

      for (const slot of slots) {
        const boundId = bindingBySlot.get(`${wf.assetId}:${slot.slotKey}`);
        if (boundId) {
          const boundAsset = assetById.get(boundId);
          if (!boundAsset) {
            pushIssue({
              category: "missing-or-conflicting-dependency",
              severity: "error",
              skillName: wf.skillName,
              affectedPaths: [wf.sourceRef],
              hosts: [],
              assetId: wf.assetId,
              summary: `组合工作流 "${wf.skillName}" 槽位 "${slot.slotKey}" 绑定的目标资产 (${boundId}) 已不存在`,
              remediationHint: "请在工作流编排页重新显式绑定有效的本地候选资产。",
            });
            continue;
          }
          const prevForName = resolvedBySkillName.get(boundAsset.skillName);
          if (prevForName && prevForName !== boundAsset.assetId) {
            pushIssue({
              category: "missing-or-conflicting-dependency",
              severity: "error",
              skillName: wf.skillName,
              affectedPaths: [wf.sourceRef],
              hosts: [],
              assetId: wf.assetId,
              summary: `组合工作流 "${wf.skillName}" 依赖展开出现同名冲突：两个不同 assetId (${prevForName}, ${boundAsset.assetId}) 争夺安装名 "${boundAsset.skillName}"`,
              remediationHint: "同一目标宿主目录内同名资产必须唯一，请调整依赖绑定消除同名争夺。",
            });
          } else {
            resolvedBySkillName.set(boundAsset.skillName, boundAsset.assetId);
          }
          continue;
        }

        const candidates = activeAssets.filter((a) => a.skillName === slot.skillName);
        if (candidates.length === 0) {
          pushIssue({
            category: "missing-or-conflicting-dependency",
            severity: "error",
            skillName: wf.skillName,
            affectedPaths: [wf.sourceRef],
            hosts: [],
            assetId: wf.assetId,
            summary: `组合工作流 "${wf.skillName}" 缺少依赖资产：槽位 "${slot.slotKey}" 所需的 "${slot.skillName}" 尚未入库`,
            remediationHint: `请先收藏或创建名为 "${slot.skillName}" 的 Skill 资产并完成绑定。`,
          });
        } else if (candidates.length >= 2) {
          pushIssue({
            category: "missing-or-conflicting-dependency",
            severity: "warning",
            skillName: wf.skillName,
            affectedPaths: [wf.sourceRef],
            hosts: [],
            assetId: wf.assetId,
            summary: `组合工作流 "${wf.skillName}" 槽位 "${slot.slotKey}" 存在 ${candidates.length} 个同名候选 "${slot.skillName}" 且尚未显式绑定`,
            remediationHint: "存在多个同名候选资产时系统禁止静默猜测，请显式指定具体绑定 assetId。",
          });
        } else if (candidates[0]) {
          const prevForName = resolvedBySkillName.get(slot.skillName);
          if (prevForName && prevForName !== candidates[0].assetId) {
            pushIssue({
              category: "missing-or-conflicting-dependency",
              severity: "error",
              skillName: wf.skillName,
              affectedPaths: [wf.sourceRef],
              hosts: [],
              assetId: wf.assetId,
              summary: `组合工作流 "${wf.skillName}" 存在同名依赖冲突: "${slot.skillName}"`,
              remediationHint: "请统一工作流内同名槽位的目标资产绑定。",
            });
          } else {
            resolvedBySkillName.set(slot.skillName, candidates[0].assetId);
          }
        }
      }
    }
  }

  // 7. Skill content security & structural integrity risks in active library
  if (activeLibrary && activeAssets.length > 0) {
    for (const asset of activeAssets) {
      try {
        const audit = auditLibraryAsset(ctx, { assetId: asset.assetId });
        if (audit.highestLevel === "fatal") {
          const topIssue = audit.issues.find((i) => i.tier === "fatal");
          pushIssue({
            category: "skill-security-or-integrity-risk",
            severity: "error",
            skillName: asset.skillName,
            affectedPaths: [asset.sourceRef],
            hosts: [],
            assetId: asset.assetId,
            summary: `技能文件损坏或包含越界链接：${topIssue?.title ?? "结构无法读取"}`,
            remediationHint: topIssue?.remediation ?? "请打开该技能检查并修复入口文件与路径。",
          });
        } else if (
          audit.highestLevel === "security" ||
          asset.securityRiskAcknowledgedAt !== undefined
        ) {
          const topSec = audit.issues.find((i) => i.tier === "security");
          pushIssue({
            category: "skill-security-or-integrity-risk",
            severity: "warning",
            skillName: asset.skillName,
            affectedPaths: [asset.sourceRef],
            hosts: [],
            assetId: asset.assetId,
            summary: `含安全风险标记：${topSec?.title ?? "曾确认带安全风险只读收藏"}`,
            remediationHint:
              asset.kind === "external"
                ? "该外部技能含有疑似密钥或高危命令，建议仅只读参考；如不再需要可在技能库移除。"
                : (topSec?.remediation ?? "请在保存正式版前清理敏感信息或高危命令。"),
          });
        }
      } catch {
        // Keep read-only doctor resilient even if a draft directory was externally moved
      }
    }
  }

  const issues: DoctorIssueItem[] = [];
  for (const cat of DOCTOR_ISSUE_CATEGORIES) {
    issues.push(...byCategory[cat]);
  }

  const externalInstallationsCount =
    scan.summary.byOwnership["external-symlink"] +
    scan.summary.byOwnership["external-directory"] +
    scan.summary.byOwnership["broken-external-symlink"];

  return {
    activeLibraryId: activeLibrary?.libraryId ?? null,
    checkedAt,
    readOnly: true,
    totalIssues: issues.length,
    byCategory,
    issues,
    externalInstallationsCount,
  };
}
