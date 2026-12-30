import fs from "node:fs";
import path from "node:path";
import {
  type AssetId,
  HOST_OWNERSHIP_VALUES,
  type HostEnablementEvaluation,
  HostEnablementEvaluationSchema,
  type HostOwnership,
  type LibraryId,
  type RegisteredLibrary,
  STUDIO_HOST_IDS,
  type StudioHostId,
} from "@skill-studio/shared";
import type { StudioEngineContext } from "../context.js";
import { isPathInside, normalizeRealPath } from "../lib/fs-atomic.js";
import { hasLibraryManifest, readLibraryAssetsFile } from "../storage/library-manifest-store.js";
import type { ManagedLinkHintRecord } from "../storage/sqlite-store.js";
import {
  type DeduplicatedHostDirectory,
  evaluateGlobalHostShadowing,
  resolveDeduplicatedHostDirs,
} from "./host-registry.js";

export interface ScanInstallationsOptions {
  readonly targets?: readonly StudioHostId[];
  readonly allTargets?: boolean;
  readonly projectDirs?: readonly string[];
}

export interface ScanInstallationsSummary {
  readonly total: number;
  readonly scannedDirectories: number;
  readonly byOwnership: Readonly<Record<HostOwnership, number>>;
  readonly shadowedCount: number;
}

export interface ScanInstallationsResult {
  readonly activeLibraryId: LibraryId | null;
  readonly evaluations: HostEnablementEvaluation[];
  readonly summary: ScanInstallationsSummary;
}

interface IndexedManagedOwner {
  readonly libraryId: LibraryId;
  readonly isActiveLibrary: boolean;
  readonly assetId: AssetId;
  readonly mode: "stable" | "dev";
}

interface OwnershipLookupIndex {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly allLibraries: RegisteredLibrary[];
  readonly assetIdOwnerMap: ReadonlyMap<AssetId, IndexedManagedOwner>;
  readonly sourcePathOwnerMap: ReadonlyMap<string, IndexedManagedOwner>;
  readonly linkHintByInstallPath: ReadonlyMap<string, ManagedLinkHintRecord>;
}

function buildOwnershipLookupIndex(ctx: StudioEngineContext): OwnershipLookupIndex {
  const activeLibrary = ctx.resolveEffectiveLibrary({ requireActive: false });
  const store = ctx.getExistingSqliteStoreOrNull();
  const registeredList = store?.listLibraries() ?? [];

  const allLibrariesMap = new Map<LibraryId, RegisteredLibrary>();
  if (activeLibrary) {
    allLibrariesMap.set(activeLibrary.libraryId, activeLibrary);
  }
  for (const lib of registeredList) {
    if (!allLibrariesMap.has(lib.libraryId)) {
      allLibrariesMap.set(lib.libraryId, lib);
    }
  }
  const allLibraries = [...allLibrariesMap.values()];

  const assetIdOwnerMap = new Map<AssetId, IndexedManagedOwner>();
  const sourcePathOwnerMap = new Map<string, IndexedManagedOwner>();

  for (const lib of allLibraries) {
    const isActiveLibrary = activeLibrary !== null && lib.libraryId === activeLibrary.libraryId;
    if (!fs.existsSync(lib.rootPath) || !hasLibraryManifest(lib.rootPath)) {
      continue;
    }
    try {
      const assetsFile = readLibraryAssetsFile(lib.rootPath);
      for (const entry of assetsFile.assets) {
        assetIdOwnerMap.set(entry.assetId, {
          libraryId: lib.libraryId,
          isActiveLibrary,
          assetId: entry.assetId,
          mode: "stable",
        });

        if (entry.kind !== "external") {
          const absSourceDir = normalizeRealPath(path.join(lib.rootPath, entry.sourceRef));
          sourcePathOwnerMap.set(absSourceDir, {
            libraryId: lib.libraryId,
            isActiveLibrary,
            assetId: entry.assetId,
            mode: "dev",
          });
        }
      }
    } catch {
      // Ignore unreadable manifest during pure read-only host scan
    }
  }

  const linkHintByInstallPath = new Map<string, ManagedLinkHintRecord>();
  for (const hint of store?.listManagedLinkHints() ?? []) {
    linkHintByInstallPath.set(normalizeRealPath(hint.installPath), hint);
  }

  return {
    activeLibrary,
    allLibraries,
    assetIdOwnerMap,
    sourcePathOwnerMap,
    linkHintByInstallPath,
  };
}

function isInsideAnyRegisteredLibrary(
  candidatePath: string,
  libraries: readonly RegisteredLibrary[],
): RegisteredLibrary | null {
  for (const lib of libraries) {
    if (isPathInside(candidatePath, lib.rootPath)) {
      return lib;
    }
  }
  return null;
}

/**
 * Pure read-only multi-host & project installation scanner (`lstat + readlink + realpath`).
 * Guarantees 0 filesystem or SQLite mutations (AC-02, FR-004, FR-024).
 */
export function scanInstallations(
  ctx: StudioEngineContext,
  options: ScanInstallationsOptions = {},
): ScanInstallationsResult {
  const requestedTargets: readonly StudioHostId[] =
    options.allTargets || !options.targets || options.targets.length === 0
      ? STUDIO_HOST_IDS
      : options.targets;

  const index = buildOwnershipLookupIndex(ctx);
  const store = ctx.getExistingSqliteStoreOrNull();

  const targetDirectories: DeduplicatedHostDirectory[] = [];

  // 1. Global directories for requested targets
  targetDirectories.push(
    ...resolveDeduplicatedHostDirs(requestedTargets, {
      homeDir: ctx.homeDir,
      scope: "global",
    }),
  );

  // 2. Project directories (registered projects + explicitly provided projectDirs, deduplicated)
  const seenProjectPaths = new Set<string>();
  const projectEntries: Array<{ projectId: string | null; rootPath: string }> = [];

  for (const regProj of store?.listProjects() ?? []) {
    const norm = normalizeRealPath(regProj.rootPath);
    if (!seenProjectPaths.has(norm)) {
      seenProjectPaths.add(norm);
      projectEntries.push({ projectId: regProj.projectId, rootPath: norm });
    }
  }
  for (const extraDir of options.projectDirs ?? []) {
    const norm = normalizeRealPath(extraDir);
    if (!seenProjectPaths.has(norm)) {
      seenProjectPaths.add(norm);
      projectEntries.push({ projectId: null, rootPath: norm });
    }
  }

  for (const proj of projectEntries) {
    targetDirectories.push(
      ...resolveDeduplicatedHostDirs(requestedTargets, {
        homeDir: ctx.homeDir,
        scope: "project",
        projectId: proj.projectId,
        projectDir: proj.rootPath,
      }),
    );
  }

  const rawEvaluations: HostEnablementEvaluation[] = [];
  const globalInstalledSkillsByHost = new Map<StudioHostId, Set<string>>();
  for (const hostId of STUDIO_HOST_IDS) {
    globalInstalledSkillsByHost.set(hostId, new Set<string>());
  }

  for (const dirSpec of targetDirectories) {
    const dirStat = fs.lstatSync(dirSpec.targetDir, { throwIfNoEntry: false });
    if (!dirStat || (!dirStat.isDirectory() && !dirStat.isSymbolicLink())) {
      continue;
    }
    if (!fs.existsSync(dirSpec.targetDir)) {
      continue;
    }

    const entries = fs
      .readdirSync(dirSpec.targetDir)
      .filter((name) => !name.startsWith("."))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    for (const entryName of entries) {
      const installPath = path.join(dirSpec.targetDir, entryName);
      const stat = fs.lstatSync(installPath, { throwIfNoEntry: false });
      if (!stat) {
        continue;
      }

      let ownership: HostOwnership;
      let managedLibraryId: LibraryId | null = null;
      let managedAssetId: AssetId | null = null;
      let managedMode: "stable" | "dev" | null = null;
      let linkTarget: string | null = null;
      let resolvedRealPath: string | null = null;
      let installState: "installed" | "not-installed" = "installed";
      let enableState: "enabled" | "disabled" | "conflict" = "enabled";

      if (stat.isSymbolicLink()) {
        linkTarget = fs.readlinkSync(installPath);
        const resolvedCandidate = path.resolve(path.dirname(installPath), linkTarget);
        const targetExists = fs.existsSync(installPath);

        if (targetExists) {
          resolvedRealPath = fs.realpathSync(installPath);
          const managedMatch =
            ctx.managedStore.parseManagedPath(resolvedCandidate) ??
            ctx.managedStore.parseManagedPath(resolvedRealPath);

          if (managedMatch) {
            const owner = index.assetIdOwnerMap.get(managedMatch.assetId);
            if (owner) {
              ownership = owner.isActiveLibrary
                ? "managed-active-library"
                : "managed-other-library";
              managedLibraryId = owner.libraryId;
              managedAssetId = owner.assetId;
              managedMode = "stable";
            } else {
              ownership = "stale-managed-symlink";
              enableState = "conflict";
            }
          } else {
            const sourceOwner = index.sourcePathOwnerMap.get(resolvedRealPath);
            if (sourceOwner) {
              ownership = sourceOwner.isActiveLibrary
                ? "managed-active-library"
                : "managed-other-library";
              managedLibraryId = sourceOwner.libraryId;
              managedAssetId = sourceOwner.assetId;
              managedMode = "dev";
            } else if (isInsideAnyRegisteredLibrary(resolvedRealPath, index.allLibraries)) {
              ownership = "stale-managed-symlink";
              enableState = "conflict";
            } else {
              ownership = "external-symlink";
            }
          }
        } else {
          // Broken / dangling symlink
          installState = "not-installed";
          enableState = "conflict";
          const managedMatch = ctx.managedStore.parseManagedPath(resolvedCandidate);
          const insideRegLib = isInsideAnyRegisteredLibrary(resolvedCandidate, index.allLibraries);
          const hint = index.linkHintByInstallPath.get(normalizeRealPath(installPath));

          if (
            managedMatch !== null ||
            insideRegLib !== null ||
            isPathInside(resolvedCandidate, ctx.managedStore.rootDir) ||
            hint !== undefined
          ) {
            ownership = "stale-managed-symlink";
            managedLibraryId = insideRegLib?.libraryId ?? hint?.libraryId ?? null;
            managedAssetId = managedMatch?.assetId ?? hint?.assetId ?? null;
          } else {
            ownership = "broken-external-symlink";
          }
        }
      } else if (stat.isDirectory()) {
        // Real skill directory in host skills directory
        ownership = "external-directory";
        resolvedRealPath = fs.realpathSync(installPath);
      } else {
        // Top-level loose regular file (e.g. ROUTING.md / README.md) is not a skill directory (FR-003)
        continue;
      }

      if (dirSpec.scope === "global" && installState === "installed") {
        globalInstalledSkillsByHost.get(dirSpec.primaryHostId)?.add(entryName);
      }

      rawEvaluations.push(
        HostEnablementEvaluationSchema.parse({
          hostId: dirSpec.primaryHostId,
          scope: dirSpec.scope,
          projectId: dirSpec.projectId,
          projectPath: dirSpec.projectPath,
          targetDir: dirSpec.targetDir,
          normalizedTargetDir: dirSpec.normalizedTargetDir,
          installPath,
          skillName: entryName,
          sharedHosts: dirSpec.sharedHosts,
          ownership,
          managedLibraryId,
          managedAssetId,
          managedMode,
          linkTarget,
          resolvedRealPath,
          installState,
          enableState,
          hostLoadState: "unknown",
          shadowedByHostId: null,
        }),
      );
    }
  }

  // Second pass: apply global host precedence shadowing (e.g. ~/.gemini/config/skills shadowing ~/.agents/skills)
  const evaluations: HostEnablementEvaluation[] = rawEvaluations.map((item) => {
    if (item.installState !== "installed") {
      return item;
    }
    const shadow = evaluateGlobalHostShadowing(
      item.hostId,
      item.scope,
      item.skillName,
      globalInstalledSkillsByHost,
    );
    if (shadow.shadowed) {
      return {
        ...item,
        hostLoadState: "shadowed",
        shadowedByHostId: shadow.shadowedByHostId,
      };
    }
    return item;
  });

  const byOwnership: Record<HostOwnership, number> = {
    "managed-active-library": 0,
    "managed-other-library": 0,
    "external-symlink": 0,
    "external-directory": 0,
    "stale-managed-symlink": 0,
    "broken-external-symlink": 0,
  };
  let shadowedCount = 0;

  for (const ev of evaluations) {
    byOwnership[ev.ownership]++;
    if (ev.hostLoadState === "shadowed") {
      shadowedCount++;
    }
  }

  // Ensure all ownership keys stay initialized
  for (const key of HOST_OWNERSHIP_VALUES) {
    byOwnership[key] = byOwnership[key] ?? 0;
  }

  return {
    activeLibraryId: index.activeLibrary?.libraryId ?? null,
    evaluations,
    summary: {
      total: evaluations.length,
      scannedDirectories: targetDirectories.length,
      byOwnership,
      shadowedCount,
    },
  };
}
