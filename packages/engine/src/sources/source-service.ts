import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createSourceId,
  SkillNameSchema,
  type SourceId,
  SourceIdSchema,
  type SourceRecord,
  SourceRecordSchema,
  type SourceType,
  StudioError,
} from "@skill-studio/shared";
import { parse as parseYaml } from "yaml";
import type { StudioEngineContext } from "../context.js";
import { execFileSafe } from "../lib/exec.js";
import {
  assertSafeRelativePath,
  isSameOrInsidePath,
  normalizeRealPath,
  resolveSafeChildPath,
} from "../lib/fs-atomic.js";
import { computeDirectoryTreeSha256 } from "../lib/tree-hash.js";
import {
  isGitRepositoryDir,
  readCollectionsLockFile,
  readSourcesFile,
  writeSourcesFile,
} from "../storage/library-manifest-store.js";
import {
  redactSensitiveTokens,
  resolveGitHubCredential,
  stripUrlCredentials,
} from "./credential-provider.js";

export type UpstreamErrorCategory =
  "RATE_LIMITED" | "AUTH_REQUIRED" | "UPSTREAM_MISSING" | "NETWORK_ERROR";

export interface ParsedSourceLocator {
  readonly type: SourceType;
  readonly locator: string;
  readonly defaultRef?: string;
  readonly rootSubPath?: string;
}

export interface DiscoveredSourceSkill {
  readonly skillName: string;
  readonly description: string;
  readonly skillSubPath: string;
  readonly treeSha256: string;
}

export interface SourceDiscoveryEntry extends DiscoveredSourceSkill {
  readonly sourceId: SourceId;
  readonly sourceType: SourceType;
  readonly sourceLocator: string;
  readonly discoveredAt: string;
  readonly alreadyCollected: boolean;
}

export interface MaterializedSourceSnapshot {
  readonly type: SourceType;
  readonly normalizedLocator: string;
  readonly resolvedRef: string | undefined;
  readonly rootSubPath: string | undefined;
  readonly repoRootDir: string;
  readonly commitSha: string | null;
}

export interface InspectSourceResult {
  readonly type: SourceType;
  readonly normalizedLocator: string;
  readonly defaultRef?: string;
  readonly rootSubPath?: string;
  readonly commitSha: string | null;
  readonly discoveredSkills: DiscoveredSourceSkill[];
}

export interface AddSourceInput {
  readonly locator: string;
  readonly followed?: boolean;
  readonly defaultRef?: string;
  readonly rootSubPath?: string;
  readonly cwd?: string;
  readonly nowIso?: string;
}

export interface AddSourceResult {
  readonly source: SourceRecord;
  readonly commitSha: string | null;
  readonly discoveredSkills: DiscoveredSourceSkill[];
}

export interface RefreshSourceDiscoveriesResult {
  readonly refreshedSourceIds: SourceId[];
  readonly uncollectedDiscoveries: SourceDiscoveryEntry[];
  readonly errors: Array<{
    readonly sourceId: SourceId;
    readonly locator: string;
    readonly errorCategory: UpstreamErrorCategory;
    readonly message: string;
  }>;
}

const IGNORED_SCAN_DIRS = new Set([
  ".git",
  "node_modules",
  ".agents",
  ".claude",
  ".codex",
  ".gemini",
  ".specify",
  ".venv-speckit",
  "dist",
  "out",
  "coverage",
]);

const GITHUB_SEGMENT_REGEX = /^[A-Za-z0-9_.-]+$/;

export function assertSafeSourceRef(rawRef: string | undefined): string | undefined {
  if (rawRef === undefined) {
    return undefined;
  }
  const trimmed = rawRef.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith("-") || trimmed.includes("\0") || /[\r\n]/.test(trimmed)) {
    throw new StudioError("INVALID_ARGUMENT", `非法的分支或 Tag 引用: "${trimmed}"`);
  }
  return trimmed;
}

export function buildHardenedGitCloneConfig(input: {
  sourceType: SourceType;
  locator: string;
  cloneDir: string;
  baseEnv: NodeJS.ProcessEnv;
  homeDir: string;
  token: string | null;
  shallow?: boolean;
  branchRef?: string;
}): { args: string[]; env: NodeJS.ProcessEnv } {
  const locator = input.locator.trim();
  if (!locator || locator.startsWith("-") || locator.includes("\0")) {
    throw new StudioError("INVALID_ARGUMENT", `非法的 Git 来源地址: "${input.locator}"`);
  }
  const safeBranchRef = assertSafeSourceRef(input.branchRef);

  const args: string[] = [
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    input.sourceType === "local" ? "protocol.file.allow=always" : "protocol.file.allow=user",
    "clone",
  ];
  if (input.shallow) {
    args.push("--depth", "1");
  }
  args.push("--no-recurse-submodules");
  if (safeBranchRef) {
    args.push("--branch", safeBranchRef);
  }
  args.push("--", locator, input.cloneDir);

  const env: NodeJS.ProcessEnv = {
    ...input.baseEnv,
    HOME: input.homeDir,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "echo",
  };

  if (input.sourceType === "github" && input.token) {
    const parsedCount = Number.parseInt(env.GIT_CONFIG_COUNT ?? "0", 10);
    const idx = Number.isInteger(parsedCount) && parsedCount >= 0 ? parsedCount : 0;
    const basicToken = Buffer.from(`x-access-token:${input.token}`, "utf8").toString("base64");
    env[`GIT_CONFIG_KEY_${idx}`] = "http.https://github.com/.extraHeader";
    env[`GIT_CONFIG_VALUE_${idx}`] = `Authorization: Basic ${basicToken}`;
    env.GIT_CONFIG_COUNT = String(idx + 1);
  }

  return { args, env };
}

function discoverySettingKey(libraryId: string): string {
  return `source_discoveries:${libraryId}`;
}

interface CachedSourceDiscoveryRecord {
  readonly sourceId: SourceId;
  readonly sourceType: SourceType;
  readonly sourceLocator: string;
  readonly discoveredAt: string;
  readonly skills: DiscoveredSourceSkill[];
}

/**
 * Parse and normalize a GitHub repository URL or local directory path.
 * Always strips inline URL credentials before returning `locator` (FR-006).
 */
export function parseSourceLocator(
  rawLocator: string,
  options: { cwd?: string; defaultRef?: string; rootSubPath?: string } = {},
): ParsedSourceLocator {
  const trimmed = rawLocator.trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new StudioError("INVALID_ARGUMENT", "来源地址不能为空");
  }

  const explicitDefaultRef = assertSafeSourceRef(options.defaultRef);
  const normalizedRootSubPath =
    options.rootSubPath && options.rootSubPath.trim().length > 0
      ? assertSafeRelativePath(options.rootSubPath.trim())
      : undefined;

  // 1. GitHub SSH shorthand: git@github.com:owner/repo(.git)
  const sshMatch = /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(trimmed);
  if (sshMatch) {
    const owner = sshMatch[1] ?? "";
    const repo = sshMatch[2] ?? "";
    if (!GITHUB_SEGMENT_REGEX.test(owner) || !GITHUB_SEGMENT_REGEX.test(repo)) {
      throw new StudioError("INVALID_ARGUMENT", `无效的 GitHub 仓库地址: "${trimmed}"`);
    }
    return {
      type: "github",
      locator: `https://github.com/${owner}/${repo}`,
      ...(explicitDefaultRef ? { defaultRef: explicitDefaultRef } : {}),
      ...(normalizedRootSubPath ? { rootSubPath: normalizedRootSubPath } : {}),
    };
  }

  // 2. Any URI with scheme `scheme://...`
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    const cleanUrlStr = stripUrlCredentials(trimmed);
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(cleanUrlStr);
    } catch {
      throw new StudioError("INVALID_ARGUMENT", `无法解析来源 URL: "${cleanUrlStr}"`);
    }

    if (
      (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") ||
      parsedUrl.hostname.toLowerCase() !== "github.com"
    ) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        `不支持的远端来源协议或主机（仅支持 GitHub 仓库或本地目录）: "${cleanUrlStr}"`,
      );
    }

    const segments = parsedUrl.pathname
      .split("/")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const owner = segments[0];
    const rawRepo = segments[1];
    if (!owner || !rawRepo) {
      throw new StudioError(
        "INVALID_ARGUMENT",
        `GitHub 仓库地址缺少 owner/repo 段: "${cleanUrlStr}"`,
      );
    }
    const repo = rawRepo.endsWith(".git") ? rawRepo.slice(0, -4) : rawRepo;
    if (!repo || !GITHUB_SEGMENT_REGEX.test(owner) || !GITHUB_SEGMENT_REGEX.test(repo)) {
      throw new StudioError("INVALID_ARGUMENT", `GitHub 仓库标识格式非法: "${cleanUrlStr}"`);
    }

    let extractedRef = explicitDefaultRef;
    let extractedSubPath = normalizedRootSubPath;

    if (segments[2] === "tree" && segments[3]) {
      if (!extractedRef) {
        extractedRef = assertSafeSourceRef(segments[3]);
      }
      if (!extractedSubPath && segments.length > 4) {
        extractedSubPath = assertSafeRelativePath(segments.slice(4).join("/"));
      }
    }

    return {
      type: "github",
      locator: `https://github.com/${owner}/${repo}`,
      ...(extractedRef ? { defaultRef: extractedRef } : {}),
      ...(extractedSubPath ? { rootSubPath: extractedSubPath } : {}),
    };
  }

  // 3. Local filesystem directory path
  const resolvedLocal = options.cwd ? path.resolve(options.cwd, trimmed) : path.resolve(trimmed);

  // When a branch/tag ref is specified on a subdirectory inside a local Git repo
  // (even if that subdirectory only exists on the target branch), auto-resolve to
  // `{ locator: gitRoot, defaultRef, rootSubPath }` so git clone checks out the repo root
  // and scans only the requested subdirectory.
  if (explicitDefaultRef) {
    let cursor = resolvedLocal;
    while (true) {
      if (fs.existsSync(path.join(cursor, ".git"))) {
        const normGitRoot = normalizeRealPath(cursor);
        const relToGitRoot = path.relative(cursor, resolvedLocal).replace(/\\/g, "/");
        if (relToGitRoot && relToGitRoot !== "." && !relToGitRoot.startsWith("..")) {
          const combinedSubPath = normalizedRootSubPath
            ? assertSafeRelativePath(`${relToGitRoot}/${normalizedRootSubPath}`)
            : assertSafeRelativePath(relToGitRoot);
          return {
            type: "local",
            locator: normGitRoot,
            defaultRef: explicitDefaultRef,
            rootSubPath: combinedSubPath,
          };
        }
        break;
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        break;
      }
      cursor = parent;
    }
  }

  const stat = fs.statSync(resolvedLocal, { throwIfNoEntry: false });
  if (!stat) {
    throw new StudioError("NOT_FOUND", `本地来源目录不存在: "${resolvedLocal}"`);
  }
  if (!stat.isDirectory()) {
    throw new StudioError("INVALID_ARGUMENT", `本地来源路径不是目录: "${resolvedLocal}"`);
  }

  return {
    type: "local",
    locator: normalizeRealPath(resolvedLocal),
    ...(explicitDefaultRef ? { defaultRef: explicitDefaultRef } : {}),
    ...(normalizedRootSubPath ? { rootSubPath: normalizedRootSubPath } : {}),
  };
}

export function classifyUpstreamFailure(stderrAndMessage: string): UpstreamErrorCategory {
  const lower = stderrAndMessage.toLowerCase();
  if (
    lower.includes("429") ||
    lower.includes("rate limit") ||
    lower.includes("secondary rate") ||
    lower.includes("abuse detection")
  ) {
    return "RATE_LIMITED";
  }
  if (
    lower.includes("authentication failed") ||
    lower.includes("could not read username") ||
    lower.includes("permission denied") ||
    lower.includes("401") ||
    lower.includes("403")
  ) {
    return "AUTH_REQUIRED";
  }
  if (
    lower.includes("repository not found") ||
    lower.includes("does not exist") ||
    lower.includes("remote branch") ||
    lower.includes("not found") ||
    lower.includes("404")
  ) {
    return "UPSTREAM_MISSING";
  }
  return "NETWORK_ERROR";
}

function parseSkillMarkdownMetadata(
  skillMdPath: string,
  fallbackDirName: string,
): { skillName: string; description: string } {
  const raw = fs.readFileSync(skillMdPath, "utf8");
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  let candidateName = fallbackDirName;
  let description = "";

  if (fmMatch?.[1] !== undefined) {
    try {
      const parsed = parseYaml(fmMatch[1]) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.name === "string" && record.name.trim().length > 0) {
          candidateName = record.name.trim();
        }
        if (typeof record.description === "string") {
          description = record.description.trim();
        }
      }
    } catch (error) {
      throw new StudioError(
        "VALIDATION_FAILED",
        `SKILL.md Frontmatter YAML 解析失败 ("${skillMdPath}"): ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  const validName = SkillNameSchema.parse(candidateName);
  return {
    skillName: validName,
    description,
  };
}

/**
 * Pure read-only directory scanner discovering valid `SKILL.md` packages inside a materialized source.
 * Strictly rejects escaping symlinks and never executes any file or script (Constitution II & IV).
 */
export function discoverSkillsInMaterializedDir(
  repoRootDir: string,
  rootSubPath?: string,
): DiscoveredSourceSkill[] {
  const realRepoRoot = fs.realpathSync(repoRootDir);
  const scanStartDir = rootSubPath ? resolveSafeChildPath(realRepoRoot, rootSubPath) : realRepoRoot;

  if (!fs.existsSync(scanStartDir) || !fs.statSync(scanStartDir).isDirectory()) {
    throw new StudioError("NOT_FOUND", `来源指定子路径不存在或不是目录: "${rootSubPath ?? "."}"`);
  }

  const discovered: DiscoveredSourceSkill[] = [];

  function visit(currentDir: string): void {
    const stat = fs.lstatSync(currentDir);
    if (stat.isSymbolicLink()) {
      const rawTarget = fs.readlinkSync(currentDir);
      const resolvedTarget = path.resolve(path.dirname(currentDir), rawTarget);
      if (path.isAbsolute(rawTarget) || !isSameOrInsidePath(resolvedTarget, realRepoRoot)) {
        throw new StudioError(
          "VALIDATION_FAILED",
          `来源安全阻断：目录符号链接越出来源根边界 "${currentDir}" -> "${rawTarget}"`,
        );
      }
    }

    const skillMdPath = path.join(currentDir, "SKILL.md");
    const skillMdStat = fs.lstatSync(skillMdPath, { throwIfNoEntry: false });
    if (skillMdStat) {
      if (skillMdStat.isSymbolicLink()) {
        const rawTarget = fs.readlinkSync(skillMdPath);
        const resolvedTarget = path.resolve(currentDir, rawTarget);
        if (path.isAbsolute(rawTarget) || !isSameOrInsidePath(resolvedTarget, realRepoRoot)) {
          throw new StudioError(
            "VALIDATION_FAILED",
            `来源安全阻断：SKILL.md 符号链接越界 "${skillMdPath}" -> "${rawTarget}"`,
          );
        }
      }
      if (skillMdStat.isFile() || skillMdStat.isSymbolicLink()) {
        // computeDirectoryTreeSha256 validates all internal entries and rejects any escaping symlinks
        const treeSha256 = computeDirectoryTreeSha256(currentDir);
        const relFromRepo = path.relative(realRepoRoot, currentDir).replace(/\\/g, "/");
        const skillSubPath = relFromRepo === "" ? "." : relFromRepo;
        const fallbackName = path.basename(currentDir);
        const meta = parseSkillMarkdownMetadata(skillMdPath, fallbackName);
        discovered.push({
          skillName: meta.skillName,
          description: meta.description,
          skillSubPath,
          treeSha256,
        });
        // Do NOT recurse inside a skill directory (prevents nested template/example SKILL.md false positives)
        return;
      }
    }

    const entries = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (entry.name.startsWith(".") || IGNORED_SCAN_DIRS.has(entry.name)) {
        continue;
      }
      const childPath = path.join(currentDir, entry.name);
      const childStat = fs.lstatSync(childPath);
      if (childStat.isSymbolicLink()) {
        const rawTarget = fs.readlinkSync(childPath);
        const resolvedTarget = path.resolve(currentDir, rawTarget);
        if (path.isAbsolute(rawTarget) || !isSameOrInsidePath(resolvedTarget, realRepoRoot)) {
          throw new StudioError(
            "VALIDATION_FAILED",
            `来源安全阻断：检测到越界符号链接 "${path.relative(realRepoRoot, childPath)}" -> "${rawTarget}"`,
          );
        }
        if (fs.existsSync(childPath) && fs.statSync(childPath).isDirectory()) {
          visit(childPath);
        }
        continue;
      }

      if (childStat.isDirectory()) {
        visit(childPath);
      }
    }
  }

  visit(scanStartDir);
  return discovered.sort((a, b) => {
    if (a.skillName !== b.skillName) {
      return a.skillName < b.skillName ? -1 : 1;
    }
    return a.skillSubPath < b.skillSubPath ? -1 : 1;
  });
}

async function readGitHeadShaOrNull(
  ctx: StudioEngineContext,
  repoDir: string,
): Promise<string | null> {
  if (!isGitRepositoryDir(repoDir)) {
    return null;
  }
  try {
    const res = await execFileSafe("git", ["-C", repoDir, "rev-parse", "HEAD"], {
      env: { ...ctx.env, HOME: ctx.homeDir, GIT_TERMINAL_PROMPT: "0" },
      timeoutMs: 5_000,
    });
    if (res.exitCode === 0 && /^[a-f0-9]{7,64}$/i.test(res.stdout.trim())) {
      return res.stdout.trim();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Materialize a local or GitHub source into a safe read-only directory (using an ephemeral tmpdir
 * for remote/ref checkouts so `appDataDir` incurs 0 writes during read-only checks and `--dry-run`),
 * invoke `callback`, and clean up unconditionally.
 */
export async function withMaterializedSource<T>(
  ctx: StudioEngineContext,
  parsed: ParsedSourceLocator,
  callback: (snapshot: MaterializedSourceSnapshot) => Promise<T> | T,
): Promise<T> {
  // Test fault-injection hook for simulating offline / HTTP 429 rate-limited upstreams in isolated sandboxes
  const simulatedFailure = ctx.env.SKILL_STUDIO_SIMULATE_UPSTREAM_FAILURE?.trim();
  if (simulatedFailure) {
    const category = classifyUpstreamFailure(simulatedFailure);
    throw new StudioError(
      "UPSTREAM_UNREACHABLE",
      `上游来源暂时不可访问 (${category}): ${parsed.locator}`,
      {
        details: {
          locator: parsed.locator,
          errorCategory: category,
        },
      },
    );
  }

  if (parsed.type === "local" && !parsed.defaultRef) {
    if (!fs.existsSync(parsed.locator) || !fs.statSync(parsed.locator).isDirectory()) {
      throw new StudioError("UPSTREAM_UNREACHABLE", `本地来源目录不可访问: "${parsed.locator}"`, {
        details: { locator: parsed.locator, errorCategory: "UPSTREAM_MISSING" },
      });
    }
    const commitSha = await readGitHeadShaOrNull(ctx, parsed.locator);
    return await callback({
      type: "local",
      normalizedLocator: parsed.locator,
      resolvedRef: undefined,
      rootSubPath: parsed.rootSubPath,
      repoRootDir: parsed.locator,
      commitSha,
    });
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-studio-src-"));
  const cloneDir = path.join(tempRoot, "repo");

  try {
    const credential =
      parsed.type === "github"
        ? await resolveGitHubCredential(ctx)
        : { method: "anonymous" as const, token: null };

    const cloneCfg = buildHardenedGitCloneConfig({
      sourceType: parsed.type,
      locator: parsed.locator,
      cloneDir,
      baseEnv: ctx.env,
      homeDir: ctx.homeDir,
      token: credential.token,
      shallow: true,
      ...(parsed.defaultRef ? { branchRef: parsed.defaultRef } : {}),
    });

    let cloneRes = await execFileSafe("git", cloneCfg.args, {
      env: cloneCfg.env,
      timeoutMs: 120_000,
    });

    // If an authenticated GitHub clone fails with AUTH_REQUIRED (e.g. expired token),
    // retry once anonymously so public repositories still succeed cleanly.
    if (cloneRes.exitCode !== 0 && parsed.type === "github" && credential.token) {
      const firstErr = redactSensitiveTokens(`${cloneRes.stderr}\n${cloneRes.stdout}`.trim(), [
        credential.token,
      ]);
      if (classifyUpstreamFailure(firstErr) === "AUTH_REQUIRED") {
        fs.rmSync(cloneDir, { recursive: true, force: true });
        const anonCfg = buildHardenedGitCloneConfig({
          sourceType: parsed.type,
          locator: parsed.locator,
          cloneDir,
          baseEnv: ctx.env,
          homeDir: ctx.homeDir,
          token: null,
          shallow: true,
          ...(parsed.defaultRef ? { branchRef: parsed.defaultRef } : {}),
        });
        const anonRes = await execFileSafe("git", anonCfg.args, {
          env: anonCfg.env,
          timeoutMs: 120_000,
        });
        if (anonRes.exitCode === 0) {
          cloneRes = anonRes;
        }
      }
    }

    if (cloneRes.exitCode !== 0) {
      const sanitizedErr = redactSensitiveTokens(`${cloneRes.stderr}\n${cloneRes.stdout}`.trim(), [
        credential.token,
      ]);
      const errorCategory = classifyUpstreamFailure(sanitizedErr);
      throw new StudioError(
        "UPSTREAM_UNREACHABLE",
        `无法访问上游来源 "${parsed.locator}" (${errorCategory}): ${sanitizedErr || "git clone 失败"}`,
        {
          details: {
            locator: parsed.locator,
            errorCategory,
          },
        },
      );
    }

    const commitSha = await readGitHeadShaOrNull(ctx, cloneDir);
    return await callback({
      type: parsed.type,
      normalizedLocator: parsed.locator,
      resolvedRef: parsed.defaultRef,
      rootSubPath: parsed.rootSubPath,
      repoRootDir: cloneDir,
      commitSha,
    });
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

/**
 * Pure read-only source locator inspection returning all discoverable skills (AC-06).
 */
export async function inspectSourceLocator(
  ctx: StudioEngineContext,
  input: { locator: string; defaultRef?: string; rootSubPath?: string; cwd?: string },
): Promise<InspectSourceResult> {
  const parsed = parseSourceLocator(input.locator, {
    ...(input.cwd ? { cwd: input.cwd } : {}),
    ...(input.defaultRef ? { defaultRef: input.defaultRef } : {}),
    ...(input.rootSubPath ? { rootSubPath: input.rootSubPath } : {}),
  });

  return await withMaterializedSource(ctx, parsed, (snapshot) => {
    const discoveredSkills = discoverSkillsInMaterializedDir(
      snapshot.repoRootDir,
      snapshot.rootSubPath,
    );
    if (discoveredSkills.length === 0) {
      throw new StudioError(
        "VALIDATION_FAILED",
        `来源 "${parsed.locator}" 中未发现任何包含合法 SKILL.md 的 Skill`,
      );
    }
    return {
      type: parsed.type,
      normalizedLocator: parsed.locator,
      ...(parsed.defaultRef ? { defaultRef: parsed.defaultRef } : {}),
      ...(parsed.rootSubPath ? { rootSubPath: parsed.rootSubPath } : {}),
      commitSha: snapshot.commitSha,
      discoveredSkills,
    };
  });
}

function updateDiscoveryCacheForSource(
  ctx: StudioEngineContext,
  libraryId: string,
  source: SourceRecord,
  skills: readonly DiscoveredSourceSkill[],
  nowIso: string,
): void {
  const key = discoverySettingKey(libraryId);
  const existing = ctx.sqliteStore.getSetting<CachedSourceDiscoveryRecord[]>(key, []);
  const filtered = existing.filter((item) => item.sourceId !== source.sourceId);
  if (source.followed) {
    filtered.push({
      sourceId: source.sourceId,
      sourceType: source.type,
      sourceLocator: source.locator,
      discoveredAt: nowIso,
      skills: [...skills],
    });
  }
  ctx.sqliteStore.setSetting(key, filtered, nowIso);
}

/**
 * Register a GitHub or local directory source in L1 `sources.json` without auto-collecting or enabling (AC-06, AC-07).
 */
export async function addSource(
  ctx: StudioEngineContext,
  input: AddSourceInput,
): Promise<AddSourceResult> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const inspected = await inspectSourceLocator(ctx, {
    locator: input.locator,
    ...(input.defaultRef ? { defaultRef: input.defaultRef } : {}),
    ...(input.rootSubPath ? { rootSubPath: input.rootSubPath } : {}),
    ...(input.cwd ? { cwd: input.cwd } : {}),
  });

  const nowIso = input.nowIso ?? new Date().toISOString();
  const followed = input.followed ?? true;
  const sourcesFile = readSourcesFile(library.rootPath);

  const existing = sourcesFile.sources.find(
    (s) =>
      s.type === inspected.type &&
      s.locator === inspected.normalizedLocator &&
      (s.defaultRef ?? undefined) === inspected.defaultRef &&
      (s.rootSubPath ?? undefined) === inspected.rootSubPath,
  );

  const sourceRecord = SourceRecordSchema.parse({
    sourceId: existing?.sourceId ?? createSourceId(),
    type: inspected.type,
    locator: inspected.normalizedLocator,
    ...(inspected.defaultRef ? { defaultRef: inspected.defaultRef } : {}),
    ...(inspected.rootSubPath ? { rootSubPath: inspected.rootSubPath } : {}),
    followed,
    addedAt: existing?.addedAt ?? nowIso,
  });

  if (ctx.dryRun) {
    return {
      source: sourceRecord,
      commitSha: inspected.commitSha,
      discoveredSkills: inspected.discoveredSkills,
    };
  }

  return ctx.withWriteLockSync(() => {
    const latestFile = readSourcesFile(library.rootPath);
    const others = latestFile.sources.filter((s) => s.sourceId !== sourceRecord.sourceId);
    writeSourcesFile(library.rootPath, {
      ...latestFile,
      sources: [...others, sourceRecord],
    });

    updateDiscoveryCacheForSource(
      ctx,
      library.libraryId,
      sourceRecord,
      inspected.discoveredSkills,
      nowIso,
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "source:add",
      targetId: sourceRecord.sourceId,
      status: "ok",
      summary: `登记来源 "${sourceRecord.locator}" (发现 ${inspected.discoveredSkills.length} 项 Skill, followed=${followed})`,
      nowIso,
    });

    return {
      source: sourceRecord,
      commitSha: inspected.commitSha,
      discoveredSkills: inspected.discoveredSkills,
    };
  });
}

export function listSources(ctx: StudioEngineContext): SourceRecord[] {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }
  return readSourcesFile(library.rootPath).sources;
}

/**
 * Follow or unfollow a registered source. Unfollowing stops discovery notifications while
 * leaving already-collected assets and locks intact for future update checks (AC-07).
 */
export function setSourceFollowed(
  ctx: StudioEngineContext,
  input: { sourceId: SourceId; followed: boolean; nowIso?: string },
): SourceRecord {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const validId = SourceIdSchema.parse(input.sourceId);
  const sourcesFile = readSourcesFile(library.rootPath);
  const target = sourcesFile.sources.find((s) => s.sourceId === validId);
  if (!target) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到来源: ${validId}`);
  }

  const updatedRecord: SourceRecord = {
    ...target,
    followed: input.followed,
  };

  if (ctx.dryRun) {
    return updatedRecord;
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  return ctx.withWriteLockSync(() => {
    const fresh = readSourcesFile(library.rootPath);
    writeSourcesFile(library.rootPath, {
      ...fresh,
      sources: fresh.sources.map((s) => (s.sourceId === validId ? updatedRecord : s)),
    });

    if (!input.followed) {
      updateDiscoveryCacheForSource(ctx, library.libraryId, updatedRecord, [], nowIso);
    }

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: input.followed ? "source:follow" : "source:unfollow",
      targetId: validId,
      status: "ok",
      summary: `${input.followed ? "开启关注" : "取消关注"}来源 "${updatedRecord.locator}"`,
      nowIso,
    });
    return updatedRecord;
  });
}

/**
 * Remove a registered source from L1 `sources.json` and clear its cached discoveries.
 * Never deletes the underlying local directory/repository or already-collected library assets.
 */
export function removeSource(
  ctx: StudioEngineContext,
  input: { sourceId: SourceId; nowIso?: string },
): { removed: boolean; source: SourceRecord } {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const validId = SourceIdSchema.parse(input.sourceId);
  const sourcesFile = readSourcesFile(library.rootPath);
  const target = sourcesFile.sources.find((s) => s.sourceId === validId);
  if (!target) {
    throw new StudioError("NOT_FOUND", `当前资产库中未找到来源: ${validId}`);
  }

  if (ctx.dryRun) {
    return { removed: false, source: target };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  return ctx.withWriteLockSync(() => {
    const latestFile = readSourcesFile(library.rootPath);
    const remaining = latestFile.sources.filter((s) => s.sourceId !== validId);
    writeSourcesFile(library.rootPath, {
      ...latestFile,
      sources: remaining,
    });

    const key = discoverySettingKey(library.libraryId);
    const existingCache = ctx.sqliteStore.getSetting<CachedSourceDiscoveryRecord[]>(key, []);
    ctx.sqliteStore.setSetting(
      key,
      existingCache.filter((item) => item.sourceId !== validId),
      nowIso,
    );

    ctx.sqliteStore.appendOperationLog({
      libraryId: library.libraryId,
      operation: "source:remove",
      targetId: validId,
      status: "ok",
      summary: `移除来源 "${target.locator}"${target.defaultRef ? ` (${target.defaultRef})` : ""}`,
      nowIso,
    });

    return { removed: true, source: target };
  });
}

/**
 * List cached uncollected discoveries across currently followed sources in the active library.
 */
export function listSourceDiscoveries(
  ctx: StudioEngineContext,
  options: { includeCollected?: boolean } = {},
): SourceDiscoveryEntry[] {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const sourcesFile = readSourcesFile(library.rootPath);
  const followedSourceMap = new Map<SourceId, SourceRecord>(
    sourcesFile.sources.filter((s) => s.followed).map((s) => [s.sourceId, s]),
  );

  const locksFile = readCollectionsLockFile(library.rootPath);
  const collectedKeys = new Set(
    locksFile.entries.map((entry) => `${entry.repoUrlOrPath}::${entry.skillSubPath}`),
  );

  const store = ctx.getExistingSqliteStoreOrNull();
  const cached = store?.getSetting<CachedSourceDiscoveryRecord[]>(
    discoverySettingKey(library.libraryId),
    [],
  );
  if (!cached) {
    return [];
  }

  const entries: SourceDiscoveryEntry[] = [];
  for (const record of cached) {
    const activeFollowedSource = followedSourceMap.get(record.sourceId);
    if (!activeFollowedSource) {
      continue;
    }
    for (const skill of record.skills) {
      const alreadyCollected = collectedKeys.has(
        `${activeFollowedSource.locator}::${skill.skillSubPath}`,
      );
      if (!options.includeCollected && alreadyCollected) {
        continue;
      }
      entries.push({
        sourceId: record.sourceId,
        sourceType: activeFollowedSource.type,
        sourceLocator: activeFollowedSource.locator,
        discoveredAt: record.discoveredAt,
        alreadyCollected,
        ...skill,
      });
    }
  }

  return entries;
}

/**
 * Refresh followed sources (or a specific followed source) to discover newly added uncollected skills.
 * Never auto-collects, never modifies host directories, and ignores unfollowed sources (AC-07).
 */
export async function refreshSourceDiscoveries(
  ctx: StudioEngineContext,
  options: { sourceId?: SourceId; nowIso?: string } = {},
): Promise<RefreshSourceDiscoveriesResult> {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }

  const sourcesFile = readSourcesFile(library.rootPath);
  let targetSources: SourceRecord[];

  if (options.sourceId) {
    const validId = SourceIdSchema.parse(options.sourceId);
    const found = sourcesFile.sources.find((s) => s.sourceId === validId);
    if (!found) {
      throw new StudioError("NOT_FOUND", `当前资产库中未找到来源: ${validId}`);
    }
    // Unfollowed sources do not push new discoveries (AC-07)
    targetSources = found.followed ? [found] : [];
  } else {
    targetSources = sourcesFile.sources.filter((s) => s.followed);
  }

  const nowIso = options.nowIso ?? new Date().toISOString();
  const refreshedSourceIds: SourceId[] = [];
  const errors: RefreshSourceDiscoveriesResult["errors"] = [];
  const locksFile = readCollectionsLockFile(library.rootPath);
  const collectedKeys = new Set(
    locksFile.entries.map((entry) => `${entry.repoUrlOrPath}::${entry.skillSubPath}`),
  );
  const transientDiscoveries: SourceDiscoveryEntry[] = [];

  for (const source of targetSources) {
    try {
      const parsed: ParsedSourceLocator = {
        type: source.type,
        locator: source.locator,
        ...(source.defaultRef ? { defaultRef: source.defaultRef } : {}),
        ...(source.rootSubPath ? { rootSubPath: source.rootSubPath } : {}),
      };
      const skills = await withMaterializedSource(ctx, parsed, (snapshot) =>
        discoverSkillsInMaterializedDir(snapshot.repoRootDir, snapshot.rootSubPath),
      );
      refreshedSourceIds.push(source.sourceId);

      if (!ctx.dryRun) {
        ctx.withWriteLockSync(() => {
          updateDiscoveryCacheForSource(ctx, library.libraryId, source, skills, nowIso);
        });
      }

      for (const skill of skills) {
        const alreadyCollected = collectedKeys.has(`${source.locator}::${skill.skillSubPath}`);
        if (!alreadyCollected) {
          transientDiscoveries.push({
            sourceId: source.sourceId,
            sourceType: source.type,
            sourceLocator: source.locator,
            discoveredAt: nowIso,
            alreadyCollected: false,
            ...skill,
          });
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const category =
        error instanceof StudioError && typeof error.details?.errorCategory === "string"
          ? (error.details.errorCategory as UpstreamErrorCategory)
          : classifyUpstreamFailure(message);
      errors.push({
        sourceId: source.sourceId,
        locator: source.locator,
        errorCategory: category,
        message,
      });
    }
  }

  const uncollectedDiscoveries = ctx.dryRun
    ? transientDiscoveries
    : options.sourceId
      ? listSourceDiscoveries(ctx).filter((d) => d.sourceId === options.sourceId)
      : listSourceDiscoveries(ctx);

  return {
    refreshedSourceIds,
    uncollectedDiscoveries,
    errors,
  };
}

/**
 * Follow/unfollow a source; when re-following, immediately re-scan it so the discovery list is
 * repopulated instead of staying empty until the user manually refreshes (AC-07).
 * Shared by the CLI and desktop IPC so both entries behave identically.
 */
export async function setSourceFollowedWithDiscovery(
  ctx: StudioEngineContext,
  input: { sourceId: SourceId; followed: boolean; nowIso?: string },
): Promise<{ source: SourceRecord; refresh: RefreshSourceDiscoveriesResult | null }> {
  const source = setSourceFollowed(ctx, input);
  if (!input.followed) {
    return { source, refresh: null };
  }
  const refresh = await refreshSourceDiscoveries(ctx, {
    sourceId: source.sourceId,
    ...(input.nowIso ? { nowIso: input.nowIso } : {}),
  });
  return { source, refresh };
}
