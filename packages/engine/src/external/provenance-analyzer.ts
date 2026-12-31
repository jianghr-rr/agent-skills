import fs from "node:fs";
import path from "node:path";
import {
  type AdoptableStatus,
  type DiscoveredExternalInstallation,
  DiscoveredExternalInstallationSchema,
  type ExternalEntryKind,
  type ExternalHostTarget,
  type HostOwnership,
  type ProvenanceConfidence,
  Sha256HexSchema,
  SKILL_NAME_REGEX,
  type SourceType,
  StudioError,
  type StudioHostId,
} from "@skill-studio/shared";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { StudioEngineContext } from "../context.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import { execFileSafe } from "../lib/exec.js";
import { isSameOrInsidePath, normalizeRealPath, resolveSafeChildPath } from "../lib/fs-atomic.js";
import { computeDirectoryTreeSha256 } from "../lib/tree-hash.js";
import { stripUrlCredentials } from "../sources/credential-provider.js";
import {
  classifyUpstreamFailure,
  parseSourceLocator,
  type UpstreamErrorCategory,
  withMaterializedSource,
} from "../sources/source-service.js";
import { listLibraries } from "../storage/library-service.js";

/** Third-party lock-file evidence recognised inside an external skill directory. */
export const EXTERNAL_LOCK_EVIDENCE_FILENAME = ".skill-source.json";

export const EXTERNAL_CONTENT_EXCLUDES: ReadonlySet<string> = new Set([
  ".git",
  ".DS_Store",
  EXTERNAL_LOCK_EVIDENCE_FILENAME,
]);

const PROTECTED_NAME_PREFIXES = ["speckit-"] as const;
const PROTECTED_SYSTEM_ROOTS = [
  "/System",
  "/Library",
  "/Applications",
  "/usr",
  "/bin",
  "/sbin",
  "/private/etc",
  "/etc",
];

const LockEvidenceSchema = z.object({
  repoUrl: z.string().trim().min(1),
  subPath: z.string().trim().min(1).optional(),
  commitSha: z.string().trim().min(1).optional(),
  treeSha256: Sha256HexSchema.optional(),
});

export interface ExternalUpstreamCheckResult {
  readonly installPath: string;
  readonly skillName: string;
  readonly status: "up-to-date" | "update-available" | "check-failed";
  readonly localModified: boolean;
  readonly localTreeSha256: string;
  readonly upstreamTreeSha256: string | null;
  readonly upstreamCommitSha: string | null;
  readonly errorCategory: UpstreamErrorCategory | null;
  readonly errorMessage: string | null;
}

export interface ListExternalInstallationsOptions {
  readonly targets?: readonly StudioHostId[];
  readonly allTargets?: boolean;
  readonly projectDirs?: readonly string[];
}

function gitEnv(ctx: StudioEngineContext): NodeJS.ProcessEnv {
  return { ...ctx.env, HOME: ctx.homeDir, GIT_TERMINAL_PROMPT: "0" };
}

async function runGit(
  ctx: StudioEngineContext,
  args: readonly string[],
): Promise<{ ok: boolean; stdout: string }> {
  try {
    const res = await execFileSafe("git", args, { env: gitEnv(ctx), timeoutMs: 10_000 });
    return { ok: res.exitCode === 0, stdout: res.stdout.trim() };
  } catch {
    return { ok: false, stdout: "" };
  }
}

function readDetectedSkillName(dir: string, fallback: string): string {
  const skillMd = path.join(dir, "SKILL.md");
  if (!fs.existsSync(skillMd)) {
    return fallback;
  }
  try {
    const raw = fs.readFileSync(skillMd, "utf8");
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
    if (fm?.[1] !== undefined) {
      const parsed = parseYaml(fm[1]) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const name = (parsed as Record<string, unknown>).name;
        if (typeof name === "string" && name.trim().length > 0) {
          return name.trim();
        }
      }
    }
  } catch {
    // Malformed frontmatter falls back to directory name
  }
  return fallback;
}

export function isProtectedToolSkillName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return PROTECTED_NAME_PREFIXES.some((p) => normalized.startsWith(p));
}

export function isProtectedSystemPath(installPath: string, realPath: string | null): boolean {
  const base = path.basename(installPath);
  if (base === ".system") {
    return true;
  }
  const candidates = [installPath, ...(realPath ? [realPath] : [])];
  if (candidates.some((p) => p.split(path.sep).includes(".system"))) {
    return true;
  }
  return candidates.some((p) =>
    PROTECTED_SYSTEM_ROOTS.some((root) => p === root || p.startsWith(`${root}${path.sep}`)),
  );
}

function isProtectedTarget(installPath: string, realPath: string | null, name: string): boolean {
  if (isProtectedSystemPath(installPath, realPath)) {
    return true;
  }
  const base = path.basename(installPath);
  return isProtectedToolSkillName(base) || isProtectedToolSkillName(name);
}

export function computeExternalContentTreeSha256(dir: string): string {
  return computeDirectoryTreeSha256(dir, { excludeNames: EXTERNAL_CONTENT_EXCLUDES });
}

interface EvidenceResult {
  confidence: ProvenanceConfidence;
  evidence: string[];
  gitTopLevel: string | null;
  verifiedUpstream: DiscoveredExternalInstallation["verifiedUpstream"];
  hasLocalModifications: boolean;
}

function hasGitEntryInAncestors(startDir: string): boolean {
  let current = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(current, ".git"))) {
      return true;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return false;
    }
    current = parent;
  }
}

async function collectEvidence(
  ctx: StudioEngineContext,
  entryKind: ExternalEntryKind,
  realDir: string,
): Promise<EvidenceResult> {
  const evidence: string[] = [];

  // 1. Git work-tree evidence (only spawn git when an ancestor `.git` exists)
  const top = hasGitEntryInAncestors(realDir)
    ? await runGit(ctx, ["-C", realDir, "rev-parse", "--show-toplevel"])
    : { ok: false, stdout: "" };
  const gitTopLevel = top.ok && top.stdout ? normalizeRealPath(top.stdout) : null;
  if (gitTopLevel) {
    const subPathRaw = path.relative(gitTopLevel, realDir).replace(/\\/g, "/");
    const subPath = subPathRaw === "" ? "." : subPathRaw;
    const head = await runGit(ctx, ["-C", gitTopLevel, "rev-parse", "HEAD"]);
    const remote = await runGit(ctx, ["-C", gitTopLevel, "config", "--get", "remote.origin.url"]);
    const status = await runGit(ctx, ["-C", gitTopLevel, "status", "--porcelain", "--", subPath]);
    const dirty = !status.ok || status.stdout.length > 0;
    const commitSha = head.ok && /^[a-f0-9]{7,64}$/i.test(head.stdout) ? head.stdout : null;
    evidence.push(`本地 Git 仓库: ${gitTopLevel}`);
    evidence.push(`仓库内子路径: ${subPath}`);
    if (commitSha) evidence.push(`当前提交: ${commitSha}`);

    if (remote.ok && remote.stdout) {
      const cleanRemote = stripUrlCredentials(remote.stdout);
      try {
        const parsed = parseSourceLocator(cleanRemote);
        evidence.push(`Git 远端: ${parsed.locator}`);
        let unpushedLocalCommits = false;
        if (commitSha) {
          const remoteRefs = await runGit(ctx, ["-C", gitTopLevel, "branch", "-r"]);
          if (remoteRefs.ok && remoteRefs.stdout.length > 0) {
            const containsHead = await runGit(ctx, [
              "-C",
              gitTopLevel,
              "branch",
              "-r",
              "--contains",
              "HEAD",
            ]);
            if (!containsHead.ok || containsHead.stdout.length === 0) {
              unpushedLocalCommits = true;
            }
          }
        }
        const hasLocalMods = dirty || unpushedLocalCommits;
        if (dirty) evidence.push("检测到子路径存在未提交的本地修改");
        if (unpushedLocalCommits) evidence.push("检测到本地提交尚未推送至远端分支");
        return {
          confidence: commitSha ? "verified" : "probable",
          evidence,
          gitTopLevel,
          verifiedUpstream: commitSha
            ? {
                sourceType: parsed.type as SourceType,
                locator: parsed.locator,
                skillSubPath: subPath,
                commitSha,
                baselineTreeSha256: hasLocalMods ? null : computeExternalContentTreeSha256(realDir),
              }
            : null,
          hasLocalModifications: hasLocalMods,
        };
      } catch {
        evidence.push(`Git 远端不受支持或不可解析: ${cleanRemote}`);
        return {
          confidence: "probable",
          evidence,
          gitTopLevel,
          verifiedUpstream: null,
          hasLocalModifications: dirty,
        };
      }
    }
    evidence.push("本地 Git 仓库未配置远端，无法核实上游");
    return {
      confidence: "probable",
      evidence,
      gitTopLevel,
      verifiedUpstream: null,
      hasLocalModifications: dirty,
    };
  }

  // 2. Third-party lock-file evidence
  const lockPath = path.join(realDir, EXTERNAL_LOCK_EVIDENCE_FILENAME);
  if (fs.existsSync(lockPath)) {
    try {
      const lock = LockEvidenceSchema.parse(JSON.parse(fs.readFileSync(lockPath, "utf8")));
      const parsed = parseSourceLocator(stripUrlCredentials(lock.repoUrl));
      evidence.push(`第三方锁文件 ${EXTERNAL_LOCK_EVIDENCE_FILENAME}: ${parsed.locator}`);
      if (lock.treeSha256) {
        const localTree = computeExternalContentTreeSha256(realDir);
        const modified = localTree !== lock.treeSha256;
        evidence.push(`锁定目录摘要: ${lock.treeSha256.slice(0, 12)}`);
        if (modified) evidence.push("本地内容与锁定摘要不一致（存在本地修改）");
        return {
          confidence: "verified",
          evidence,
          gitTopLevel: null,
          verifiedUpstream: {
            sourceType: parsed.type as SourceType,
            locator: parsed.locator,
            skillSubPath: lock.subPath ?? ".",
            commitSha: lock.commitSha ?? null,
            baselineTreeSha256: lock.treeSha256,
          },
          hasLocalModifications: modified,
        };
      }
      evidence.push("锁文件缺少精确目录摘要，待人工确认");
      return {
        confidence: "probable",
        evidence,
        gitTopLevel: null,
        verifiedUpstream: null,
        hasLocalModifications: false,
      };
    } catch {
      evidence.push(`锁文件 ${EXTERNAL_LOCK_EVIDENCE_FILENAME} 无法解析或上游不可解析`);
      return {
        confidence: "probable",
        evidence,
        gitTopLevel: null,
        verifiedUpstream: null,
        hasLocalModifications: false,
      };
    }
  }

  // 3. Symlink into a non-standard local directory -> partial clue only
  if (entryKind === "external-symlink") {
    evidence.push(`软链接指向本地非标准目录: ${realDir}`);
    return {
      confidence: "probable",
      evidence,
      gitTopLevel: null,
      verifiedUpstream: null,
      hasLocalModifications: false,
    };
  }

  evidence.push("仅目录/名称匹配，无可核实来源证据（严禁视为来源已确认）");
  return {
    confidence: "unverified",
    evidence,
    gitTopLevel: null,
    verifiedUpstream: null,
    hasLocalModifications: false,
  };
}

function hostTargetsFor(
  ctx: StudioEngineContext,
  installPath: string,
  projectDirs: readonly string[] = [],
): { targets: ExternalHostTarget[]; scanned: boolean; ownership: HostOwnership | null } {
  const scan = scanInstallations(ctx, { allTargets: true, projectDirs });
  const normalized = path.join(
    normalizeRealPath(path.dirname(installPath)),
    path.basename(installPath),
  );
  const match = scan.evaluations.find(
    (ev) =>
      ev.installPath === installPath ||
      path.join(normalizeRealPath(path.dirname(ev.installPath)), path.basename(ev.installPath)) ===
        normalized,
  );
  if (!match) {
    return { targets: [], scanned: false, ownership: null };
  }
  return {
    scanned: true,
    ownership: match.ownership,
    targets: match.sharedHosts.map((hostId) => ({
      hostId,
      scope: match.scope,
      projectId: match.projectId,
      projectPath: match.projectPath,
    })),
  };
}

function isInsideRegisteredLibrary(ctx: StudioEngineContext, candidateRealPath: string): boolean {
  const active = ctx.resolveEffectiveLibrary({ requireActive: false });
  if (active && isSameOrInsidePath(candidateRealPath, active.rootPath)) {
    return true;
  }
  for (const lib of listLibraries(ctx)) {
    if (isSameOrInsidePath(candidateRealPath, lib.rootPath)) {
      return true;
    }
  }
  return false;
}

async function evaluateInstallation(
  ctx: StudioEngineContext,
  installPath: string,
  hostTargets: ExternalHostTarget[],
  matchedOwnership: HostOwnership | null = null,
): Promise<DiscoveredExternalInstallation> {
  if (
    matchedOwnership === "managed-active-library" ||
    matchedOwnership === "managed-other-library" ||
    matchedOwnership === "stale-managed-symlink"
  ) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `目标已归属 Skill Studio 受管链接 (${matchedOwnership})，拒绝作为外部未接管安装重复导入或接管: "${installPath}"`,
    );
  }

  const stat = fs.lstatSync(installPath, { throwIfNoEntry: false });
  if (!stat) {
    throw new StudioError("NOT_FOUND", `外部安装路径不存在: "${installPath}"`);
  }

  let entryKind: ExternalEntryKind;
  let linkTarget: string | null = null;
  let realPath: string | null = null;

  if (stat.isSymbolicLink()) {
    linkTarget = fs.readlinkSync(installPath);
    if (fs.existsSync(installPath)) {
      entryKind = "external-symlink";
      realPath = fs.realpathSync(installPath);
    } else {
      entryKind = "broken-external-symlink";
    }
  } else if (stat.isDirectory()) {
    entryKind = "external-directory";
    realPath = fs.realpathSync(installPath);
  } else {
    throw new StudioError("INVALID_ARGUMENT", `外部安装目标不是目录或软链接: "${installPath}"`);
  }

  if (
    realPath &&
    (isSameOrInsidePath(realPath, ctx.managedStore.rootDir) ||
      isInsideRegisteredLibrary(ctx, realPath))
  ) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `目标已归属 Skill Studio 受管资产库或受管存储，拒绝作为外部安装重复导入或接管: "${installPath}"`,
    );
  }

  const baseName = path.basename(installPath);
  const detectedSkillName = realPath ? readDetectedSkillName(realPath, baseName) : baseName;

  const evidence: EvidenceResult =
    realPath && fs.statSync(realPath).isDirectory()
      ? await collectEvidence(ctx, entryKind, realPath)
      : {
          confidence: "unverified",
          evidence: ["软链接已失效，无法读取任何来源证据"],
          gitTopLevel: null,
          verifiedUpstream: null,
          hasLocalModifications: false,
        };

  let adoptableStatus: AdoptableStatus;
  let blockReason: string | null = null;

  if (isProtectedTarget(installPath, realPath, detectedSkillName)) {
    adoptableStatus = "blocked-protected";
    blockReason = "受保护资产（研发工具技能 speckit-* 或系统内置路径），严禁接管";
  } else if (entryKind === "broken-external-symlink") {
    adoptableStatus = "blocked-unknown-origin";
    blockReason = "失效外部软链接，归属无法确认";
  } else if (entryKind === "external-directory" && evidence.gitTopLevel) {
    adoptableStatus = "blocked-unmanaged-owner";
    blockReason = `实体目录受 Git 仓库 "${evidence.gitTopLevel}" 管理，原管理关系无法安全解除`;
  } else if (hostTargets.length === 0) {
    adoptableStatus = "blocked-unknown-origin";
    blockReason = "目标不在已知宿主或已登记项目技能目录中";
  } else if (detectedSkillName !== baseName || !SKILL_NAME_REGEX.test(detectedSkillName)) {
    adoptableStatus = "blocked-unknown-origin";
    blockReason = `SKILL.md 名称 "${detectedSkillName}" 与安装目录名 "${baseName}" 不一致或不合法`;
  } else if (evidence.confidence !== "verified") {
    adoptableStatus = "blocked-unknown-origin";
    blockReason = "来源未经核实（仅线索或仅名称匹配），不允许原地接管；可改用“导入独立副本”";
  } else {
    adoptableStatus = "eligible";
  }

  return DiscoveredExternalInstallationSchema.parse({
    installPath,
    resolvedRealPath: realPath,
    linkTarget,
    hostTargets,
    entryKind,
    detectedSkillName,
    provenanceConfidence: evidence.confidence,
    provenanceEvidence: evidence.evidence,
    adoptableStatus,
    blockReason,
    verifiedUpstream: evidence.verifiedUpstream,
    hasLocalModifications: evidence.hasLocalModifications,
  });
}

/**
 * Read-only provenance inspection of a single external installation (`AC-11`, `FR-008`).
 * Name-only matches are fixed to `"unverified"`; `speckit-*` & system paths are `"blocked-protected"`.
 */
export async function inspectExternalProvenance(
  ctx: StudioEngineContext,
  input: { installPath: string; projectDirs?: readonly string[] },
): Promise<DiscoveredExternalInstallation> {
  const raw = input.installPath.trim();
  if (!raw) {
    throw new StudioError("INVALID_ARGUMENT", "必须指定外部安装路径");
  }
  const installPath = path.resolve(raw);
  const { targets, ownership } = hostTargetsFor(ctx, installPath, input.projectDirs ?? []);
  return await evaluateInstallation(ctx, installPath, targets, ownership);
}

/**
 * Pure read-only listing of all unmanaged external installations with provenance evaluation.
 */
export async function listExternalInstallations(
  ctx: StudioEngineContext,
  options: ListExternalInstallationsOptions = {},
): Promise<DiscoveredExternalInstallation[]> {
  const scan = scanInstallations(ctx, {
    ...(options.targets ? { targets: options.targets } : {}),
    allTargets: options.allTargets ?? !options.targets,
    ...(options.projectDirs ? { projectDirs: options.projectDirs } : {}),
  });

  const results: DiscoveredExternalInstallation[] = [];
  for (const ev of scan.evaluations) {
    if (
      ev.ownership !== "external-directory" &&
      ev.ownership !== "external-symlink" &&
      ev.ownership !== "broken-external-symlink"
    ) {
      continue;
    }
    const targets: ExternalHostTarget[] = ev.sharedHosts.map((hostId) => ({
      hostId,
      scope: ev.scope,
      projectId: ev.projectId,
      projectPath: ev.projectPath,
    }));
    try {
      results.push(await evaluateInstallation(ctx, ev.installPath, targets));
    } catch {
      // Skip entries that disappeared or became unreadable during read-only listing
    }
  }
  return results;
}

/**
 * Authorized read-only upstream check for verified external installations only.
 * Materializes upstream in an ephemeral tmpdir; writes 0 bytes to host, library, appdata or SQLite.
 */
export async function checkExternalUpstreamReadonly(
  ctx: StudioEngineContext,
  input: { installPath: string },
): Promise<ExternalUpstreamCheckResult> {
  const info = await inspectExternalProvenance(ctx, input);
  if (
    info.provenanceConfidence !== "verified" ||
    !info.verifiedUpstream ||
    !info.resolvedRealPath
  ) {
    throw new StudioError(
      "CONFLICT_BLOCKED",
      `仅来源已核实 (verified) 的外部安装允许只读上游检查，当前可信度: ${info.provenanceConfidence}`,
      {
        details: { installPath: info.installPath, provenanceConfidence: info.provenanceConfidence },
      },
    );
  }

  const localTreeSha256 = computeExternalContentTreeSha256(info.resolvedRealPath);
  const upstream = info.verifiedUpstream;
  const base = {
    installPath: info.installPath,
    skillName: info.detectedSkillName,
    localModified: info.hasLocalModifications,
    localTreeSha256,
  };

  try {
    return await withMaterializedSource(
      ctx,
      { type: upstream.sourceType, locator: upstream.locator },
      (snapshot) => {
        const upstreamDir =
          upstream.skillSubPath === "."
            ? snapshot.repoRootDir
            : resolveSafeChildPath(snapshot.repoRootDir, upstream.skillSubPath);
        if (!fs.existsSync(path.join(upstreamDir, "SKILL.md"))) {
          return {
            ...base,
            status: "check-failed" as const,
            upstreamTreeSha256: null,
            upstreamCommitSha: snapshot.commitSha,
            errorCategory: "UPSTREAM_MISSING" as const,
            errorMessage: `上游缺少子路径 "${upstream.skillSubPath}/SKILL.md"`,
          };
        }
        const upstreamTreeSha256 = computeExternalContentTreeSha256(upstreamDir);
        return {
          ...base,
          status:
            upstreamTreeSha256 === (upstream.baselineTreeSha256 ?? localTreeSha256)
              ? ("up-to-date" as const)
              : ("update-available" as const),
          upstreamTreeSha256,
          upstreamCommitSha: snapshot.commitSha,
          errorCategory: null,
          errorMessage: null,
        };
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const category =
      error instanceof StudioError && typeof error.details?.errorCategory === "string"
        ? (error.details.errorCategory as UpstreamErrorCategory)
        : classifyUpstreamFailure(message);
    return {
      ...base,
      status: "check-failed",
      upstreamTreeSha256: null,
      upstreamCommitSha: null,
      errorCategory: category,
      errorMessage: message,
    };
  }
}
