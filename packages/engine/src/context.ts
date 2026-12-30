import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type RegisteredLibrary, StudioError } from "@skill-studio/shared";
import {
  normalizeRealPath,
  waitForFileMutexRelease,
  withFileMutex,
  withFileMutexSync,
} from "./lib/fs-atomic.js";
import {
  hasLibraryManifest,
  isGitRepositoryDir,
  readLibraryManifest,
} from "./storage/library-manifest-store.js";
import { ManagedStore } from "./storage/managed-store.js";
import { SqlitePersonalStore } from "./storage/sqlite-store.js";

export type KeychainProviderMode = "os" | "memory";

export interface StudioEngineContextOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
  readonly appDataDir?: string;
  readonly keychainProvider?: KeychainProviderMode;
  readonly explicitLibraryDir?: string;
  readonly dryRun?: boolean;
}

function resolveDefaultAppDataDir(homeDir: string, env: NodeJS.ProcessEnv): string {
  if (process.platform === "darwin") {
    return path.join(homeDir, "Library", "Application Support", "SkillStudio");
  }
  const xdgDataHome = env.XDG_DATA_HOME?.trim();
  const baseDir =
    xdgDataHome && xdgDataHome.length > 0 ? xdgDataHome : path.join(homeDir, ".local", "share");
  return path.join(baseDir, "skill-studio");
}

export class StudioEngineContext {
  readonly env: NodeJS.ProcessEnv;
  readonly homeDir: string;
  readonly appDataDir: string;
  readonly keychainProvider: KeychainProviderMode;
  readonly explicitLibraryDir: string | null;
  readonly dryRun: boolean;
  readonly managedStore: ManagedStore;
  readonly writeLockPath: string;
  private sqliteInstance: SqlitePersonalStore | null = null;

  constructor(options: StudioEngineContextOptions = {}) {
    const env = options.env ?? process.env;
    this.env = env;
    const rawHome = options.homeDir ?? env.SKILL_STUDIO_HOME_DIR ?? env.HOME ?? os.homedir();
    this.homeDir = normalizeRealPath(rawHome);

    const rawAppData =
      options.appDataDir ??
      env.SKILL_STUDIO_APPDATA_DIR ??
      resolveDefaultAppDataDir(this.homeDir, env);
    this.appDataDir = normalizeRealPath(rawAppData);

    const rawKeychain = options.keychainProvider ?? env.SKILL_STUDIO_KEYCHAIN_PROVIDER;
    this.keychainProvider = rawKeychain === "memory" ? "memory" : "os";

    this.explicitLibraryDir = options.explicitLibraryDir
      ? normalizeRealPath(options.explicitLibraryDir)
      : null;
    this.dryRun = options.dryRun ?? false;
    this.managedStore = new ManagedStore(this.appDataDir);
    this.writeLockPath = path.join(this.appDataDir, "state", "studio-write.lock");
  }

  get sqliteDbPath(): string {
    return path.join(this.appDataDir, "state", "personal.sqlite");
  }

  get hasInitializedSqliteOnDisk(): boolean {
    return fs.existsSync(this.sqliteDbPath);
  }

  get sqliteStore(): SqlitePersonalStore {
    if (!this.sqliteInstance) {
      if (this.dryRun) {
        this.sqliteInstance = this.hasInitializedSqliteOnDisk
          ? new SqlitePersonalStore(this.sqliteDbPath, { readOnly: true })
          : new SqlitePersonalStore(":memory:");
      } else {
        this.sqliteInstance = new SqlitePersonalStore(this.sqliteDbPath);
      }
    }
    return this.sqliteInstance;
  }

  /**
   * Open SQLite only if it already exists on disk (used by pure read-only operations like `scan`
   * so scanning an uninitialized environment leaves zero new files in appDataDir).
   */
  getExistingSqliteStoreOrNull(): SqlitePersonalStore | null {
    if (this.sqliteInstance) {
      return this.sqliteInstance.isInMemory ? null : this.sqliteInstance;
    }
    if (!this.hasInitializedSqliteOnDisk) {
      return null;
    }
    this.sqliteInstance = this.dryRun
      ? new SqlitePersonalStore(this.sqliteDbPath, { readOnly: true })
      : new SqlitePersonalStore(this.sqliteDbPath);
    return this.sqliteInstance;
  }

  withWriteLockSync<T>(fn: () => T): T {
    if (this.dryRun) {
      return fn();
    }
    return withFileMutexSync(this.writeLockPath, fn);
  }

  async withWriteLock<T>(fn: () => Promise<T> | T): Promise<T> {
    if (this.dryRun) {
      return await fn();
    }
    return await withFileMutex(this.writeLockPath, fn);
  }

  /**
   * Non-blocking pre-wait for a write lock held by another process (e.g. a running CLI command).
   */
  async waitForWriteLockAvailability(timeoutMs?: number): Promise<void> {
    if (this.dryRun) {
      return;
    }
    await waitForFileMutexRelease(this.writeLockPath, timeoutMs !== undefined ? { timeoutMs } : {});
  }

  /**
   * Resolve the effective library context: explicit `--library <dir>` overrides the single active library.
   */
  resolveEffectiveLibrary(options: { requireActive?: boolean } = {}): RegisteredLibrary | null {
    const requireActive = options.requireActive ?? true;

    if (this.explicitLibraryDir) {
      if (!hasLibraryManifest(this.explicitLibraryDir)) {
        throw new StudioError(
          "NOT_FOUND",
          `指定目录不是有效的 Skill Studio 资产库（缺少 skill-studio.library.json）: "${this.explicitLibraryDir}"`,
        );
      }
      const manifest = readLibraryManifest(this.explicitLibraryDir);
      const existingStore = this.getExistingSqliteStoreOrNull();
      const registered = existingStore?.getLibraryById(manifest.libraryId);
      return {
        libraryId: manifest.libraryId,
        rootPath: this.explicitLibraryDir,
        displayName: registered?.displayName ?? manifest.name,
        isActive: registered?.isActive ?? false,
        isGitRepo: isGitRepositoryDir(this.explicitLibraryDir),
        lastOpenedAt: registered?.lastOpenedAt ?? manifest.createdAt,
      };
    }

    const store = this.getExistingSqliteStoreOrNull();
    const active = store?.getActiveLibrary() ?? null;
    if (!active && requireActive) {
      throw new StudioError(
        "NO_ACTIVE_LIBRARY",
        "当前尚未激活任何本地个人资产库，请先执行 `skill-studio library init <dir>` 或在桌面端创建/关联资产库",
      );
    }
    if (active) {
      return {
        ...active,
        isGitRepo: isGitRepositoryDir(active.rootPath),
      };
    }
    return null;
  }

  withDryRun(dryRun: boolean): StudioEngineContext {
    if (this.dryRun === dryRun) {
      return this;
    }
    return new StudioEngineContext({
      env: this.env,
      homeDir: this.homeDir,
      appDataDir: this.appDataDir,
      keychainProvider: this.keychainProvider,
      ...(this.explicitLibraryDir ? { explicitLibraryDir: this.explicitLibraryDir } : {}),
      dryRun,
    });
  }

  close(): void {
    if (this.sqliteInstance) {
      this.sqliteInstance.close();
      this.sqliteInstance = null;
    }
  }
}

export function createStudioEngineContext(
  options: StudioEngineContextOptions = {},
): StudioEngineContext {
  return new StudioEngineContext(options);
}
