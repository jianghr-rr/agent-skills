import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type AssetId,
  type LibraryId,
  type PersonalMetadata,
  PersonalMetadataSchema,
  type RegisteredLibrary,
  RegisteredLibrarySchema,
  type RegisteredProject,
  RegisteredProjectSchema,
  type ReviewRecord,
  ReviewRecordSchema,
  StudioError,
  type StudioHostId,
  type StudioHostScope,
  type UpdateCandidate,
  UpdateCandidateSchema,
  type WorkflowBinding,
  WorkflowBindingSchema,
} from "@skill-studio/shared";

export interface ManagedLinkHintRecord {
  readonly installPath: string;
  readonly libraryId: LibraryId;
  readonly assetId: AssetId;
  readonly hostId: StudioHostId;
  readonly scope: StudioHostScope;
  readonly projectPath: string | null;
  readonly mode: "stable" | "dev";
  readonly updatedAt: string;
}

export interface OperationLogRecord {
  readonly logId: number;
  readonly libraryId: LibraryId | null;
  readonly operation: string;
  readonly targetId: string | null;
  readonly status: string;
  readonly summary: string;
  readonly details: Record<string, unknown> | null;
  readonly createdAt: string;
}

const SCHEMA_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS registered_libraries (
  library_id TEXT PRIMARY KEY,
  root_path TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  is_git_repo INTEGER NOT NULL DEFAULT 0 CHECK (is_git_repo IN (0, 1)),
  last_opened_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_registered_libraries_single_active
  ON registered_libraries (is_active)
  WHERE is_active = 1;

CREATE TABLE IF NOT EXISTS registered_projects (
  project_id TEXT PRIMARY KEY,
  root_path TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  registered_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS personal_metadata (
  asset_id TEXT PRIMARY KEY,
  library_id TEXT NOT NULL,
  zh_name TEXT,
  purpose_summary TEXT,
  category TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  notes_markdown TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_personal_metadata_library_archived
  ON personal_metadata (library_id, is_archived);

CREATE INDEX IF NOT EXISTS idx_personal_metadata_library_category
  ON personal_metadata (library_id, category);

CREATE TABLE IF NOT EXISTS review_records (
  asset_id TEXT PRIMARY KEY,
  collected_at TEXT NOT NULL,
  last_viewed_at TEXT,
  last_updated_at TEXT,
  last_reviewed_at TEXT,
  verified_invocation_state TEXT NOT NULL DEFAULT 'unknown'
    CHECK (verified_invocation_state IN ('verified', 'unknown')),
  last_verified_invoked_at TEXT
);

CREATE TABLE IF NOT EXISTS workflow_bindings (
  library_id TEXT NOT NULL,
  workflow_asset_id TEXT NOT NULL,
  slot_key TEXT NOT NULL,
  bound_target_asset_id TEXT NOT NULL,
  bound_at TEXT NOT NULL,
  PRIMARY KEY (library_id, workflow_asset_id, slot_key)
);

CREATE INDEX IF NOT EXISTS idx_workflow_bindings_target
  ON workflow_bindings (library_id, bound_target_asset_id);

CREATE TABLE IF NOT EXISTS update_candidates (
  asset_id TEXT PRIMARY KEY,
  current_revision_sha TEXT,
  current_tree_sha256 TEXT NOT NULL,
  candidate_revision_sha TEXT,
  candidate_tree_sha256 TEXT,
  skipped_tree_sha256 TEXT,
  snoozed_until TEXT,
  last_check_status TEXT NOT NULL
    CHECK (last_check_status IN ('up-to-date', 'update-available', 'local-modified', 'check-failed')),
  last_check_error TEXT,
  last_checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS managed_link_hints (
  install_path TEXT PRIMARY KEY,
  library_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  project_path TEXT,
  mode TEXT NOT NULL DEFAULT 'stable' CHECK (mode IN ('stable', 'dev')),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_managed_link_hints_asset
  ON managed_link_hints (asset_id);

CREATE TABLE IF NOT EXISTS operation_logs (
  log_id INTEGER PRIMARY KEY AUTOINCREMENT,
  library_id TEXT,
  operation TEXT NOT NULL,
  target_id TEXT,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

interface RawLibraryRow {
  library_id: string;
  root_path: string;
  display_name: string;
  is_active: number;
  is_git_repo: number;
  last_opened_at: string;
}

interface RawProjectRow {
  project_id: string;
  root_path: string;
  display_name: string;
  registered_at: string;
}

interface RawPersonalMetaRow {
  asset_id: string;
  library_id: string;
  zh_name: string | null;
  purpose_summary: string | null;
  category: string | null;
  tags_json: string;
  notes_markdown: string | null;
  is_archived: number;
  updated_at: string;
}

interface RawReviewRow {
  asset_id: string;
  collected_at: string;
  last_viewed_at: string | null;
  last_updated_at: string | null;
  last_reviewed_at: string | null;
  verified_invocation_state: string;
  last_verified_invoked_at: string | null;
}

interface RawWorkflowBindingRow {
  library_id: string;
  workflow_asset_id: string;
  slot_key: string;
  bound_target_asset_id: string;
  bound_at: string;
}

interface RawUpdateCandidateRow {
  asset_id: string;
  current_revision_sha: string | null;
  current_tree_sha256: string;
  candidate_revision_sha: string | null;
  candidate_tree_sha256: string | null;
  skipped_tree_sha256: string | null;
  snoozed_until: string | null;
  last_check_status: string;
  last_check_error: string | null;
  last_checked_at: string;
}

interface RawManagedLinkHintRow {
  install_path: string;
  library_id: string;
  asset_id: string;
  host_id: string;
  scope: string;
  project_path: string | null;
  mode: string;
  updated_at: string;
}

function mapLibraryRow(row: RawLibraryRow): RegisteredLibrary {
  return RegisteredLibrarySchema.parse({
    libraryId: row.library_id,
    rootPath: row.root_path,
    displayName: row.display_name,
    isActive: row.is_active === 1,
    isGitRepo: row.is_git_repo === 1,
    lastOpenedAt: row.last_opened_at,
  });
}

function mapProjectRow(row: RawProjectRow): RegisteredProject {
  return RegisteredProjectSchema.parse({
    projectId: row.project_id,
    rootPath: row.root_path,
    displayName: row.display_name,
    registeredAt: row.registered_at,
  });
}

function mapPersonalMetaRow(row: RawPersonalMetaRow): PersonalMetadata {
  const parsedTags = JSON.parse(row.tags_json) as unknown;
  return PersonalMetadataSchema.parse({
    assetId: row.asset_id,
    libraryId: row.library_id,
    ...(row.zh_name !== null ? { zhName: row.zh_name } : {}),
    ...(row.purpose_summary !== null ? { purposeSummary: row.purpose_summary } : {}),
    ...(row.category !== null ? { category: row.category } : {}),
    tags: Array.isArray(parsedTags) ? parsedTags : [],
    ...(row.notes_markdown !== null ? { notesMarkdown: row.notes_markdown } : {}),
    isArchived: row.is_archived === 1,
    updatedAt: row.updated_at,
  });
}

function mapReviewRow(row: RawReviewRow): ReviewRecord {
  return ReviewRecordSchema.parse({
    assetId: row.asset_id,
    collectedAt: row.collected_at,
    lastViewedAt: row.last_viewed_at,
    lastUpdatedAt: row.last_updated_at,
    lastReviewedAt: row.last_reviewed_at,
    verifiedInvocationState: row.verified_invocation_state,
    lastVerifiedInvokedAt: row.last_verified_invoked_at,
  });
}

function mapWorkflowBindingRow(row: RawWorkflowBindingRow): WorkflowBinding {
  return WorkflowBindingSchema.parse({
    libraryId: row.library_id,
    workflowAssetId: row.workflow_asset_id,
    slotKey: row.slot_key,
    boundTargetAssetId: row.bound_target_asset_id,
    boundAt: row.bound_at,
  });
}

function mapUpdateCandidateRow(row: RawUpdateCandidateRow): UpdateCandidate {
  return UpdateCandidateSchema.parse({
    assetId: row.asset_id,
    currentRevisionSha: row.current_revision_sha,
    currentTreeSha256: row.current_tree_sha256,
    candidateRevisionSha: row.candidate_revision_sha,
    candidateTreeSha256: row.candidate_tree_sha256,
    skippedTreeSha256: row.skipped_tree_sha256,
    snoozedUntil: row.snoozed_until,
    lastCheckStatus: row.last_check_status,
    lastCheckError: row.last_check_error,
    lastCheckedAt: row.last_checked_at,
  });
}

export interface SqlitePersonalStoreOptions {
  readonly readOnly?: boolean;
}

export class SqlitePersonalStore {
  readonly dbPath: string;
  readonly isInMemory: boolean;
  readonly readOnly: boolean;
  private readonly db: DatabaseSync;
  private inTransaction = false;

  constructor(dbPath: string, options: SqlitePersonalStoreOptions = {}) {
    this.isInMemory = dbPath === ":memory:";
    this.readOnly = !this.isInMemory && (options.readOnly ?? false);

    if (this.isInMemory) {
      this.dbPath = ":memory:";
      this.db = new DatabaseSync(":memory:");
    } else if (this.readOnly) {
      this.dbPath = path.resolve(dbPath);
      this.db = new DatabaseSync(this.dbPath, { readOnly: true });
    } else {
      this.dbPath = path.resolve(dbPath);
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
      this.db = new DatabaseSync(this.dbPath);
    }
    this.initializePragmasAndSchema();
  }

  private initializePragmasAndSchema(): void {
    this.db.exec("PRAGMA busy_timeout = 5000;");
    if (this.readOnly) {
      return;
    }
    if (!this.isInMemory) {
      this.db.exec("PRAGMA journal_mode = WAL;");
    }
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA_MIGRATION_SQL);
  }

  /**
   * Expose underlying database ONLY for low-level constraint verification tests when needed.
   */
  execRawSql(sql: string): void {
    this.db.exec(sql);
  }

  transaction<T>(fn: () => T): T {
    if (this.inTransaction) {
      return fn();
    }
    this.db.exec("BEGIN IMMEDIATE;");
    this.inTransaction = true;
    try {
      const result = fn();
      this.db.exec("COMMIT;");
      return result;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Ignore rollback failure if SQLite already aborted transaction
      }
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  close(): void {
    this.db.close();
  }

  // --- Registered Libraries ---

  registerLibrary(input: {
    libraryId: LibraryId;
    rootPath: string;
    displayName: string;
    activate: boolean;
    isGitRepo: boolean;
    nowIso?: string;
  }): RegisteredLibrary {
    const nowIso = input.nowIso ?? new Date().toISOString();
    return this.transaction(() => {
      const existingAtRoot = this.getLibraryByRootPath(input.rootPath);
      const inheritedActive =
        existingAtRoot !== null &&
        existingAtRoot.libraryId !== input.libraryId &&
        existingAtRoot.isActive;

      if (existingAtRoot && existingAtRoot.libraryId !== input.libraryId) {
        this.db
          .prepare("DELETE FROM registered_libraries WHERE library_id = ?")
          .run(existingAtRoot.libraryId);
      }

      const effectiveActivate = input.activate || inheritedActive;
      if (effectiveActivate) {
        this.db.prepare("UPDATE registered_libraries SET is_active = 0 WHERE is_active = 1").run();
      }
      this.db
        .prepare(
          `INSERT INTO registered_libraries (
             library_id, root_path, display_name, is_active, is_git_repo, last_opened_at
           ) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(library_id) DO UPDATE SET
             root_path = excluded.root_path,
             display_name = excluded.display_name,
             is_active = CASE WHEN excluded.is_active = 1 THEN 1 ELSE registered_libraries.is_active END,
             is_git_repo = excluded.is_git_repo,
             last_opened_at = excluded.last_opened_at`,
        )
        .run(
          input.libraryId,
          input.rootPath,
          input.displayName,
          effectiveActivate ? 1 : 0,
          input.isGitRepo ? 1 : 0,
          nowIso,
        );

      const saved = this.getLibraryById(input.libraryId);
      if (!saved) {
        throw new StudioError("INTERNAL_ERROR", `写入资产库登记记录失败: ${input.libraryId}`);
      }
      return saved;
    });
  }

  getLibraryById(libraryId: LibraryId): RegisteredLibrary | null {
    const row = this.db
      .prepare("SELECT * FROM registered_libraries WHERE library_id = ?")
      .get(libraryId) as RawLibraryRow | undefined;
    return row ? mapLibraryRow(row) : null;
  }

  getLibraryByRootPath(rootPath: string): RegisteredLibrary | null {
    const row = this.db
      .prepare("SELECT * FROM registered_libraries WHERE root_path = ?")
      .get(rootPath) as RawLibraryRow | undefined;
    return row ? mapLibraryRow(row) : null;
  }

  getActiveLibrary(): RegisteredLibrary | null {
    const row = this.db.prepare("SELECT * FROM registered_libraries WHERE is_active = 1").get() as
      | RawLibraryRow
      | undefined;
    return row ? mapLibraryRow(row) : null;
  }

  listLibraries(): RegisteredLibrary[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM registered_libraries ORDER BY is_active DESC, last_opened_at DESC, library_id ASC",
      )
      .all() as unknown as RawLibraryRow[];
    return rows.map(mapLibraryRow);
  }

  switchActiveLibrary(libraryId: LibraryId, nowIso = new Date().toISOString()): RegisteredLibrary {
    return this.transaction(() => {
      const existing = this.getLibraryById(libraryId);
      if (!existing) {
        throw new StudioError("NOT_FOUND", `未找到已登记资产库: ${libraryId}`);
      }
      this.db.prepare("UPDATE registered_libraries SET is_active = 0 WHERE is_active = 1").run();
      this.db
        .prepare(
          "UPDATE registered_libraries SET is_active = 1, last_opened_at = ? WHERE library_id = ?",
        )
        .run(nowIso, libraryId);
      const updated = this.getLibraryById(libraryId);
      if (!updated) {
        throw new StudioError("INTERNAL_ERROR", `切换活动资产库失败: ${libraryId}`);
      }
      return updated;
    });
  }

  updateLibraryGitFlag(libraryId: LibraryId, isGitRepo: boolean): void {
    this.db
      .prepare("UPDATE registered_libraries SET is_git_repo = ? WHERE library_id = ?")
      .run(isGitRepo ? 1 : 0, libraryId);
  }

  renameLibrary(libraryId: LibraryId, displayName: string): RegisteredLibrary {
    const trimmed = displayName.trim();
    if (!trimmed || trimmed.length > 100) {
      throw new StudioError("INVALID_ARGUMENT", "资产库名称不能为空且不能超过 100 个字符");
    }
    const existing = this.getLibraryById(libraryId);
    if (!existing) {
      throw new StudioError("NOT_FOUND", `未找到已登记资产库: ${libraryId}`);
    }
    this.db
      .prepare("UPDATE registered_libraries SET display_name = ? WHERE library_id = ?")
      .run(trimmed, libraryId);
    const updated = this.getLibraryById(libraryId);
    if (!updated) {
      throw new StudioError("INTERNAL_ERROR", `更新资产库名称失败: ${libraryId}`);
    }
    return updated;
  }

  // --- Registered Projects ---

  upsertProject(project: RegisteredProject): RegisteredProject {
    const validated = RegisteredProjectSchema.parse(project);
    this.db
      .prepare(
        `INSERT INTO registered_projects (project_id, root_path, display_name, registered_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(root_path) DO UPDATE SET
           display_name = excluded.display_name`,
      )
      .run(validated.projectId, validated.rootPath, validated.displayName, validated.registeredAt);
    const saved = this.getProjectByPath(validated.rootPath);
    if (!saved) {
      throw new StudioError("INTERNAL_ERROR", `登记项目目录失败: ${validated.rootPath}`);
    }
    return saved;
  }

  getProjectByPath(rootPath: string): RegisteredProject | null {
    const row = this.db
      .prepare("SELECT * FROM registered_projects WHERE root_path = ?")
      .get(rootPath) as RawProjectRow | undefined;
    return row ? mapProjectRow(row) : null;
  }

  getProjectById(projectId: string): RegisteredProject | null {
    const row = this.db
      .prepare("SELECT * FROM registered_projects WHERE project_id = ?")
      .get(projectId) as RawProjectRow | undefined;
    return row ? mapProjectRow(row) : null;
  }

  listProjects(): RegisteredProject[] {
    const rows = this.db
      .prepare("SELECT * FROM registered_projects ORDER BY registered_at ASC, project_id ASC")
      .all() as unknown as RawProjectRow[];
    return rows.map(mapProjectRow);
  }

  removeProjectByIdOrPath(idOrPath: string): boolean {
    const res = this.db
      .prepare("DELETE FROM registered_projects WHERE project_id = ? OR root_path = ?")
      .run(idOrPath, idOrPath);
    return Number(res.changes) > 0;
  }

  // --- Personal Metadata ---

  getPersonalMetadata(assetId: AssetId): PersonalMetadata | null {
    const row = this.db
      .prepare("SELECT * FROM personal_metadata WHERE asset_id = ?")
      .get(assetId) as RawPersonalMetaRow | undefined;
    return row ? mapPersonalMetaRow(row) : null;
  }

  listPersonalMetadataByLibrary(libraryId: LibraryId): PersonalMetadata[] {
    const rows = this.db
      .prepare("SELECT * FROM personal_metadata WHERE library_id = ? ORDER BY asset_id ASC")
      .all(libraryId) as unknown as RawPersonalMetaRow[];
    return rows.map(mapPersonalMetaRow);
  }

  upsertPersonalMetadata(meta: PersonalMetadata): PersonalMetadata {
    const validated = PersonalMetadataSchema.parse(meta);
    this.db
      .prepare(
        `INSERT INTO personal_metadata (
           asset_id, library_id, zh_name, purpose_summary, category,
           tags_json, notes_markdown, is_archived, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(asset_id) DO UPDATE SET
           library_id = excluded.library_id,
           zh_name = excluded.zh_name,
           purpose_summary = excluded.purpose_summary,
           category = excluded.category,
           tags_json = excluded.tags_json,
           notes_markdown = excluded.notes_markdown,
           is_archived = excluded.is_archived,
           updated_at = excluded.updated_at`,
      )
      .run(
        validated.assetId,
        validated.libraryId,
        validated.zhName ?? null,
        validated.purposeSummary ?? null,
        validated.category ?? null,
        JSON.stringify(validated.tags),
        validated.notesMarkdown ?? null,
        validated.isArchived ? 1 : 0,
        validated.updatedAt,
      );
    return validated;
  }

  deletePersonalMetadata(assetId: AssetId): void {
    this.db.prepare("DELETE FROM personal_metadata WHERE asset_id = ?").run(assetId);
  }

  // --- Review Records ---

  getReviewRecord(assetId: AssetId): ReviewRecord | null {
    const row = this.db.prepare("SELECT * FROM review_records WHERE asset_id = ?").get(assetId) as
      | RawReviewRow
      | undefined;
    return row ? mapReviewRow(row) : null;
  }

  listReviewRecordsByAssetIds(assetIds: readonly AssetId[]): Map<AssetId, ReviewRecord> {
    const result = new Map<AssetId, ReviewRecord>();
    if (assetIds.length === 0) {
      return result;
    }
    const placeholders = assetIds.map(() => "?").join(", ");
    const rows = this.db
      .prepare(`SELECT * FROM review_records WHERE asset_id IN (${placeholders})`)
      .all(...assetIds) as unknown as RawReviewRow[];
    for (const row of rows) {
      const mapped = mapReviewRow(row);
      result.set(mapped.assetId, mapped);
    }
    return result;
  }

  upsertReviewRecord(record: ReviewRecord): ReviewRecord {
    const validated = ReviewRecordSchema.parse(record);
    this.db
      .prepare(
        `INSERT INTO review_records (
           asset_id, collected_at, last_viewed_at, last_updated_at,
           last_reviewed_at, verified_invocation_state, last_verified_invoked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(asset_id) DO UPDATE SET
           collected_at = excluded.collected_at,
           last_viewed_at = excluded.last_viewed_at,
           last_updated_at = excluded.last_updated_at,
           last_reviewed_at = excluded.last_reviewed_at,
           verified_invocation_state = excluded.verified_invocation_state,
           last_verified_invoked_at = excluded.last_verified_invoked_at`,
      )
      .run(
        validated.assetId,
        validated.collectedAt,
        validated.lastViewedAt,
        validated.lastUpdatedAt,
        validated.lastReviewedAt,
        validated.verifiedInvocationState,
        validated.lastVerifiedInvokedAt,
      );
    return validated;
  }

  deleteReviewRecord(assetId: AssetId): void {
    this.db.prepare("DELETE FROM review_records WHERE asset_id = ?").run(assetId);
  }

  // --- Workflow Bindings ---

  listWorkflowBindingsByLibrary(libraryId: LibraryId): WorkflowBinding[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM workflow_bindings WHERE library_id = ? ORDER BY workflow_asset_id ASC, slot_key ASC",
      )
      .all(libraryId) as unknown as RawWorkflowBindingRow[];
    return rows.map(mapWorkflowBindingRow);
  }

  listReverseWorkflowBindingsForTarget(
    libraryId: LibraryId,
    targetAssetId: AssetId,
  ): WorkflowBinding[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM workflow_bindings WHERE library_id = ? AND bound_target_asset_id = ? ORDER BY workflow_asset_id ASC",
      )
      .all(libraryId, targetAssetId) as unknown as RawWorkflowBindingRow[];
    return rows.map(mapWorkflowBindingRow);
  }

  upsertWorkflowBinding(binding: WorkflowBinding): WorkflowBinding {
    const validated = WorkflowBindingSchema.parse(binding);
    this.db
      .prepare(
        `INSERT INTO workflow_bindings (
           library_id, workflow_asset_id, slot_key, bound_target_asset_id, bound_at
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(library_id, workflow_asset_id, slot_key) DO UPDATE SET
           bound_target_asset_id = excluded.bound_target_asset_id,
           bound_at = excluded.bound_at`,
      )
      .run(
        validated.libraryId,
        validated.workflowAssetId,
        validated.slotKey,
        validated.boundTargetAssetId,
        validated.boundAt,
      );
    return validated;
  }

  deleteWorkflowBindingsForWorkflow(libraryId: LibraryId, workflowAssetId: AssetId): void {
    this.db
      .prepare("DELETE FROM workflow_bindings WHERE library_id = ? AND workflow_asset_id = ?")
      .run(libraryId, workflowAssetId);
  }

  // --- Update Candidates ---

  getUpdateCandidate(assetId: AssetId): UpdateCandidate | null {
    const row = this.db
      .prepare("SELECT * FROM update_candidates WHERE asset_id = ?")
      .get(assetId) as RawUpdateCandidateRow | undefined;
    return row ? mapUpdateCandidateRow(row) : null;
  }

  upsertUpdateCandidate(candidate: UpdateCandidate): UpdateCandidate {
    const validated = UpdateCandidateSchema.parse(candidate);
    this.db
      .prepare(
        `INSERT INTO update_candidates (
           asset_id, current_revision_sha, current_tree_sha256,
           candidate_revision_sha, candidate_tree_sha256,
           skipped_tree_sha256, snoozed_until, last_check_status,
           last_check_error, last_checked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(asset_id) DO UPDATE SET
           current_revision_sha = excluded.current_revision_sha,
           current_tree_sha256 = excluded.current_tree_sha256,
           candidate_revision_sha = excluded.candidate_revision_sha,
           candidate_tree_sha256 = excluded.candidate_tree_sha256,
           skipped_tree_sha256 = excluded.skipped_tree_sha256,
           snoozed_until = excluded.snoozed_until,
           last_check_status = excluded.last_check_status,
           last_check_error = excluded.last_check_error,
           last_checked_at = excluded.last_checked_at`,
      )
      .run(
        validated.assetId,
        validated.currentRevisionSha,
        validated.currentTreeSha256,
        validated.candidateRevisionSha,
        validated.candidateTreeSha256,
        validated.skippedTreeSha256,
        validated.snoozedUntil,
        validated.lastCheckStatus,
        validated.lastCheckError,
        validated.lastCheckedAt,
      );
    return validated;
  }

  deleteUpdateCandidate(assetId: AssetId): void {
    this.db.prepare("DELETE FROM update_candidates WHERE asset_id = ?").run(assetId);
  }

  // --- Managed Link Hints ---

  upsertManagedLinkHint(hint: ManagedLinkHintRecord): void {
    this.db
      .prepare(
        `INSERT INTO managed_link_hints (
           install_path, library_id, asset_id, host_id, scope, project_path, mode, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(install_path) DO UPDATE SET
           library_id = excluded.library_id,
           asset_id = excluded.asset_id,
           host_id = excluded.host_id,
           scope = excluded.scope,
           project_path = excluded.project_path,
           mode = excluded.mode,
           updated_at = excluded.updated_at`,
      )
      .run(
        hint.installPath,
        hint.libraryId,
        hint.assetId,
        hint.hostId,
        hint.scope,
        hint.projectPath,
        hint.mode,
        hint.updatedAt,
      );
  }

  listManagedLinkHints(): ManagedLinkHintRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM managed_link_hints ORDER BY install_path ASC")
      .all() as unknown as RawManagedLinkHintRow[];
    return rows.map((row) => ({
      installPath: row.install_path,
      libraryId: row.library_id as LibraryId,
      assetId: row.asset_id as AssetId,
      hostId: row.host_id as StudioHostId,
      scope: row.scope as StudioHostScope,
      projectPath: row.project_path,
      mode: row.mode === "dev" ? "dev" : "stable",
      updatedAt: row.updated_at,
    }));
  }

  deleteManagedLinkHint(installPath: string): void {
    this.db.prepare("DELETE FROM managed_link_hints WHERE install_path = ?").run(installPath);
  }

  deleteManagedLinkHintsForAsset(assetId: AssetId): void {
    this.db.prepare("DELETE FROM managed_link_hints WHERE asset_id = ?").run(assetId);
  }

  // --- Operation Logs & App Settings ---

  appendOperationLog(entry: {
    libraryId?: LibraryId | null;
    operation: string;
    targetId?: string | null;
    status: string;
    summary: string;
    details?: Record<string, unknown> | null;
    nowIso?: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO operation_logs (
           library_id, operation, target_id, status, summary, details_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.libraryId ?? null,
        entry.operation,
        entry.targetId ?? null,
        entry.status,
        entry.summary,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.nowIso ?? new Date().toISOString(),
      );
  }

  listOperationLogs(limit = 50): OperationLogRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM operation_logs ORDER BY log_id DESC LIMIT ?")
      .all(limit) as unknown as Array<{
      log_id: number;
      library_id: string | null;
      operation: string;
      target_id: string | null;
      status: string;
      summary: string;
      details_json: string | null;
      created_at: string;
    }>;

    return rows.map((row) => ({
      logId: row.log_id,
      libraryId: (row.library_id as LibraryId | null) ?? null,
      operation: row.operation,
      targetId: row.target_id,
      status: row.status,
      summary: row.summary,
      details: row.details_json ? (JSON.parse(row.details_json) as Record<string, unknown>) : null,
      createdAt: row.created_at,
    }));
  }

  getSetting<T>(key: string, fallback: T): T {
    const row = this.db
      .prepare("SELECT setting_value_json FROM app_settings WHERE setting_key = ?")
      .get(key) as { setting_value_json: string } | undefined;
    if (!row) {
      return fallback;
    }
    return JSON.parse(row.setting_value_json) as T;
  }

  setSetting<T>(key: string, value: T, nowIso = new Date().toISOString()): void {
    this.db
      .prepare(
        `INSERT INTO app_settings (setting_key, setting_value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(setting_key) DO UPDATE SET
           setting_value_json = excluded.setting_value_json,
           updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), nowIso);
  }
}
