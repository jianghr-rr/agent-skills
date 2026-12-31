import fs from "node:fs";
import path from "node:path";
import { StudioError } from "@skill-studio/shared";
import type { KeychainProviderMode, StudioEngineContext } from "../context.js";
import { execFileSafe } from "../lib/exec.js";

export const KEYCHAIN_SERVICE_NAME = "com.skill-studio.github-pat";
export const KEYCHAIN_ACCOUNT_NAME = "github";

export type GitHubAuthMethod = "keychain" | "gh-cli" | "git-system" | "anonymous";

export interface ResolvedGitHubCredential {
  readonly method: GitHubAuthMethod;
  readonly token: string | null;
}

export interface GitHubAuthStatus {
  readonly keychainProvider: KeychainProviderMode;
  readonly hasKeychainToken: boolean;
  readonly hasGhCliToken: boolean;
  readonly hasGitSystemAuth: boolean;
  readonly activeMethod: GitHubAuthMethod;
}

export interface CustomKeychainAdapter {
  getToken(): Promise<string | null> | string | null;
  setToken(token: string): Promise<void> | void;
  clearToken(): Promise<void> | void;
}

// Isolated in-memory token store keyed by sandbox/appDataDir so zero tokens ever hit disk.
const memoryKeychainStore = new Map<string, string>();
let customOsKeychainAdapter: CustomKeychainAdapter | null = null;

export function setCustomOsKeychainAdapter(adapter: CustomKeychainAdapter | null): void {
  customOsKeychainAdapter = adapter;
}

/**
 * Strip embedded HTTP(S) basic/oauth userinfo (`https://user:token@github.com/...`) from URLs
 * so credentials can never leak into `sources.json`, `collections.lock.json`, logs, or backups.
 */
export function stripUrlCredentials(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = "";
      parsed.password = "";
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl.replace(/^(https?:\/\/)[^/@\s]+@/i, "$1");
  }
}

/**
 * Redact GitHub PATs, OAuth tokens, Bearer headers, and inline URL credentials from diagnostic strings.
 */
export function redactSensitiveTokens(
  text: string,
  knownTokens: readonly (string | null | undefined)[] = [],
): string {
  let sanitized = text;
  for (const tok of knownTokens) {
    if (tok && tok.length > 0) {
      sanitized = sanitized.split(tok).join("[REDACTED_TOKEN]");
      const basicEncoded = Buffer.from(`x-access-token:${tok}`, "utf8").toString("base64");
      sanitized = sanitized.split(basicEncoded).join("[REDACTED_BASIC_TOKEN]");
    }
  }
  sanitized = sanitized.replace(/https?:\/\/[^/@\s]+@/gi, "https://[REDACTED]@");
  sanitized = sanitized.replace(
    /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,255}\b/g,
    "[REDACTED_GH_TOKEN]",
  );
  sanitized = sanitized.replace(/\bgithub_pat_[A-Za-z0-9_]{20,255}\b/g, "[REDACTED_GH_PAT]");
  sanitized = sanitized.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]");
  sanitized = sanitized.replace(/Basic\s+[A-Za-z0-9+/]+=*/gi, "Basic [REDACTED]");
  return sanitized;
}

async function readKeychainToken(ctx: StudioEngineContext): Promise<string | null> {
  if (ctx.keychainProvider === "memory") {
    const stored = memoryKeychainStore.get(ctx.appDataDir);
    if (stored && stored.length > 0) {
      return stored;
    }
    const envSeed = ctx.env.SKILL_STUDIO_MEMORY_GITHUB_TOKEN?.trim();
    return envSeed && envSeed.length > 0 ? envSeed : null;
  }

  if (customOsKeychainAdapter) {
    const tok = await customOsKeychainAdapter.getToken();
    return tok && tok.trim().length > 0 ? tok.trim() : null;
  }

  if (process.platform === "darwin" && fs.existsSync("/usr/bin/security")) {
    try {
      const res = await execFileSafe(
        "/usr/bin/security",
        ["find-generic-password", "-s", KEYCHAIN_SERVICE_NAME, "-a", KEYCHAIN_ACCOUNT_NAME, "-w"],
        { env: ctx.env, timeoutMs: 5_000 },
      );
      if (res.exitCode === 0 && res.stdout.trim().length > 0) {
        return res.stdout.trim();
      }
    } catch {
      return null;
    }
    return null;
  }

  if (process.platform === "linux") {
    try {
      const res = await execFileSafe(
        "secret-tool",
        ["lookup", "service", KEYCHAIN_SERVICE_NAME, "account", KEYCHAIN_ACCOUNT_NAME],
        { env: ctx.env, timeoutMs: 5_000 },
      );
      if (res.exitCode === 0 && res.stdout.trim().length > 0) {
        return res.stdout.trim();
      }
    } catch {
      return null;
    }
  }

  return null;
}

async function readGhCliToken(ctx: StudioEngineContext): Promise<string | null> {
  const ghEnv: NodeJS.ProcessEnv = {
    ...ctx.env,
    HOME: ctx.homeDir,
    GH_CONFIG_DIR: ctx.env.GH_CONFIG_DIR ?? path.join(ctx.homeDir, ".config", "gh"),
  };

  if (ctx.keychainProvider === "memory" && !fs.existsSync(ghEnv.GH_CONFIG_DIR ?? "")) {
    return null;
  }

  try {
    const res = await execFileSafe("gh", ["auth", "token"], {
      env: ghEnv,
      timeoutMs: 5_000,
    });
    if (res.exitCode === 0 && res.stdout.trim().length > 0) {
      return res.stdout.trim();
    }
  } catch {
    return null;
  }
  return null;
}

async function detectGitSystemAuth(ctx: StudioEngineContext): Promise<boolean> {
  const sshDir = path.join(ctx.homeDir, ".ssh");
  if (fs.existsSync(sshDir)) {
    try {
      const entries = fs.readdirSync(sshDir);
      if (entries.some((name) => name.startsWith("id_") || name === "config")) {
        return true;
      }
    } catch {
      // Ignore unreadable .ssh dir
    }
  }

  try {
    const res = await execFileSafe("git", ["config", "--get", "credential.helper"], {
      env: { ...ctx.env, HOME: ctx.homeDir, GIT_TERMINAL_PROMPT: "0" },
      timeoutMs: 3_000,
    });
    if (res.exitCode === 0 && res.stdout.trim().length > 0) {
      return true;
    }
  } catch {
    // Ignore missing git binary
  }

  return false;
}

/**
 * Save a GitHub Personal Access Token strictly into OS Keychain (or sandbox memory provider).
 * Never writes any token or derivative to SQLite, JSON manifests, or operation logs (FR-006).
 */
export async function saveKeychainGitHubToken(
  ctx: StudioEngineContext,
  rawToken: string,
): Promise<{ saved: boolean; keychainProvider: KeychainProviderMode }> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.includes("\0") || trimmed.includes("\n")) {
    throw new StudioError("INVALID_ARGUMENT", "GitHub 访问令牌格式无效");
  }

  if (ctx.dryRun) {
    return { saved: false, keychainProvider: ctx.keychainProvider };
  }

  if (ctx.keychainProvider === "memory") {
    memoryKeychainStore.set(ctx.appDataDir, trimmed);
    return { saved: true, keychainProvider: "memory" };
  }

  if (customOsKeychainAdapter) {
    await customOsKeychainAdapter.setToken(trimmed);
    return { saved: true, keychainProvider: "os" };
  }

  if (process.platform === "darwin" && fs.existsSync("/usr/bin/security")) {
    const res = await execFileSafe(
      "/usr/bin/security",
      [
        "add-generic-password",
        "-U",
        "-s",
        KEYCHAIN_SERVICE_NAME,
        "-a",
        KEYCHAIN_ACCOUNT_NAME,
        "-w",
        trimmed,
      ],
      { env: ctx.env, timeoutMs: 5_000 },
    );
    if (res.exitCode !== 0) {
      throw new StudioError(
        "INTERNAL_ERROR",
        `写入 macOS 系统钥匙串失败: ${redactSensitiveTokens(res.stderr, [trimmed])}`,
      );
    }
    return { saved: true, keychainProvider: "os" };
  }

  throw new StudioError(
    "UPSTREAM_UNREACHABLE",
    "当前操作系统未检测到可用的原生安全钥匙串服务，建议使用 `gh auth login` 或系统 Git 凭据助手",
  );
}

/**
 * Delete stored GitHub Personal Access Token from OS Keychain (or sandbox memory provider).
 */
export async function clearKeychainGitHubToken(
  ctx: StudioEngineContext,
): Promise<{ cleared: boolean; keychainProvider: KeychainProviderMode }> {
  if (ctx.dryRun) {
    return { cleared: false, keychainProvider: ctx.keychainProvider };
  }

  if (ctx.keychainProvider === "memory") {
    const existed = memoryKeychainStore.delete(ctx.appDataDir);
    return { cleared: existed, keychainProvider: "memory" };
  }

  if (customOsKeychainAdapter) {
    await customOsKeychainAdapter.clearToken();
    return { cleared: true, keychainProvider: "os" };
  }

  if (process.platform === "darwin" && fs.existsSync("/usr/bin/security")) {
    const res = await execFileSafe(
      "/usr/bin/security",
      ["delete-generic-password", "-s", KEYCHAIN_SERVICE_NAME, "-a", KEYCHAIN_ACCOUNT_NAME],
      { env: ctx.env, timeoutMs: 5_000 },
    );
    return { cleared: res.exitCode === 0, keychainProvider: "os" };
  }

  return { cleared: false, keychainProvider: "os" };
}

/**
 * Resolve GitHub credential strictly in memory following FR-006 priority:
 * 1. OS Keychain / sandbox `memory` provider
 * 2. Local `gh auth token`
 * 3. System `git` SSH / Credential Helper
 * 4. Anonymous public access
 */
export async function resolveGitHubCredential(
  ctx: StudioEngineContext,
): Promise<ResolvedGitHubCredential> {
  const keychainToken = await readKeychainToken(ctx);
  if (keychainToken) {
    return { method: "keychain", token: keychainToken };
  }

  const ghToken = await readGhCliToken(ctx);
  if (ghToken) {
    return { method: "gh-cli", token: ghToken };
  }

  const hasGitAuth = await detectGitSystemAuth(ctx);
  if (hasGitAuth) {
    return { method: "git-system", token: null };
  }

  return { method: "anonymous", token: null };
}

function selectActiveGitHubAuthMethod(flags: {
  hasKeychainToken: boolean;
  hasGhCliToken: boolean;
  hasGitSystemAuth: boolean;
}): GitHubAuthMethod {
  if (flags.hasKeychainToken) return "keychain";
  if (flags.hasGhCliToken) return "gh-cli";
  if (flags.hasGitSystemAuth) return "git-system";
  return "anonymous";
}

/**
 * Inspect GitHub authentication status without ever echoing plaintext tokens to IPC/CLI/UI.
 */
export async function getGitHubAuthStatus(ctx: StudioEngineContext): Promise<GitHubAuthStatus> {
  const [keychainToken, ghToken, hasGitSystemAuth] = await Promise.all([
    readKeychainToken(ctx),
    readGhCliToken(ctx),
    detectGitSystemAuth(ctx),
  ]);

  const hasKeychainToken = Boolean(keychainToken);
  const hasGhCliToken = Boolean(ghToken);
  const activeMethod = selectActiveGitHubAuthMethod({
    hasKeychainToken,
    hasGhCliToken,
    hasGitSystemAuth,
  });

  return {
    keychainProvider: ctx.keychainProvider,
    hasKeychainToken,
    hasGhCliToken,
    hasGitSystemAuth,
    activeMethod,
  };
}
