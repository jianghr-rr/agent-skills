import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  type AssetId,
  type BackupFileIntegrityEntry,
  type BackupManifest,
  BackupManifestSchema,
  type ExternalCollectionLock,
  type LibraryId,
  type PersonalMetadata,
  PersonalMetadataSchema,
  type ReviewRecord,
  ReviewRecordSchema,
  SKILL_STUDIO_SCHEMA_VERSION,
  type SnapshotId,
  StableSnapshotSchema,
  StudioError,
  type StudioHostId,
  type StudioHostScope,
  type WorkflowBinding,
  WorkflowBindingSchema,
} from "@skill-studio/shared";
import { z } from "zod";
import type { StudioEngineContext } from "../context.js";
import { scanInstallations } from "../hosts/host-scanner.js";
import { execFileSafe } from "../lib/exec.js";
import {
  assertSafeRelativePath,
  copyDirectorySafeSync,
  normalizeRealPath,
  resolveSafeChildPath,
  writeFileAtomicSync,
  writeJsonAtomicSync,
} from "../lib/fs-atomic.js";
import {
  computeDirectoryTreeSha256,
  computePlanDigest,
  computeSha256Hex,
} from "../lib/tree-hash.js";
import { executeEnablement, planEnablement } from "../lifecycle/enablement-service.js";
import {
  redactSensitiveTokens,
  resolveGitHubCredential,
  stripUrlCredentials,
} from "../sources/credential-provider.js";
import { buildHardenedGitCloneConfig, parseSourceLocator } from "../sources/source-service.js";
import {
  allocateSourceAssetRelativePath,
  hasLibraryManifest,
  isGitRepositoryDir,
  readCollectionsLockFile,
  readLibraryAssetsFile,
  readLibraryManifest,
  readPresetsFile,
  readSourcesFile,
  resolveLibrarySourceAssetDir,
  writeCollectionsLockFile,
  writeLibraryAssetsFile,
  writeLibraryManifest,
  writePresetsFile,
  writeSourcesFile,
} from "../storage/library-manifest-store.js";

const BACKUP_ARCHIVE_ROOT_PREFIX = "backup-root";
const BACKUP_MANIFEST_REL_PATH = "backup-manifest.json";

const PreviousEnablementHintSchema = z.object({
  assetId: z.string().min(1),
  skillName: z.string().min(1),
  hostId: z.enum(["codex", "claude", "antigravity", "agents"]),
  scope: z.enum(["global", "project"]),
  projectPath: z.string().nullable(),
  mode: z.enum(["stable", "dev"]),
});

export type PreviousEnablementHint = z.infer<typeof PreviousEnablementHintSchema>;

const PreviousEnablementsFileSchema = z.object({
  schemaVersion: z.literal(SKILL_STUDIO_SCHEMA_VERSION),
  exportedAt: z.string().min(1),
  enablements: z.array(PreviousEnablementHintSchema),
});

export interface ExportOfflineBackupResult {
  readonly exported: boolean;
  readonly archivePath: string;
  readonly manifest: BackupManifest;
  readonly previousEnablements: PreviousEnablementHint[];
}

export interface InspectOfflineBackupResult {
  readonly archivePath: string;
  readonly manifest: BackupManifest;
  readonly previousEnablements: PreviousEnablementHint[];
}

export interface RestoreRequestInput {
  readonly archivePath?: string;
  readonly fromLock?: boolean;
  readonly targetLibraryDir?: string;
  readonly assetIds?: readonly AssetId[];
  readonly rebindHosts?: boolean;
  readonly rebindTargets?: readonly StudioHostId[];
}

export interface RestorePlan {
  readonly mode: "archive-full" | "archive-selective" | "from-lock";
  readonly archivePath: string | null;
  readonly targetLibraryDir: string;
  readonly sourceLibraryId: LibraryId;
  readonly targetAssetIds: AssetId[];
  readonly rebindHosts: boolean;
  readonly requiresHostReconfirmation: boolean;
  readonly previousEnablements: PreviousEnablementHint[];
  readonly warnings: string[];
  readonly planDigest: string;
}

export interface ExecuteRestoreResult {
  readonly restored: boolean;
  readonly plan: RestorePlan;
  readonly restoredAssetIds: AssetId[];
  readonly reboundHostInstallPaths: string[];
}

// --- Secret Blocking Regex Guard (AC-25 / contracts/storage-and-backup-formats.md §2.2) ---

const SECRET_BLOCKING_PATTERNS: ReadonlyArray<{ readonly name: string; readonly regex: RegExp }> = [
  { name: "GitHub Classic Token", regex: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,255}\b/ },
  { name: "GitHub Fine-Grained PAT", regex: /\bgithub_pat_[A-Za-z0-9_]{20,255}\b/ },
  { name: "API Secret Key (sk-*)", regex: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,255}\b/ },
  { name: "AWS Access Key ID", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  {
    name: "PEM Private Key",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  },
  { name: "Inline URL Basic/OAuth Credentials", regex: /https?:\/\/[^/\s:@]+:[^/\s@]+@/i },
];

function scanBufferForSecrets(relPath: string, content: Buffer): void {
  // Check UTF-8 text view (even if mixed content, ASCII tokens remain visible in latin1/utf8)
  const text = content.toString("utf8");
  for (const rule of SECRET_BLOCKING_PATTERNS) {
    if (rule.regex.test(text)) {
      throw new StudioError(
        "CONFLICT_BLOCKED",
        `离线备份导出安全阻断：在 "${relPath}" 中检出疑似明文密钥或认证凭据 (${rule.name})，已中止导出`,
        {
          details: {
            blockedFile: relPath,
            matchedRule: rule.name,
          },
        },
      );
    }
  }
}

// --- Deterministic Pure-Node POSIX PAX/ustar `.tar.gz` Packer & Safe Unpacker ---

function writeOctalField(header: Buffer, offset: number, length: number, value: number): void {
  const octal = Math.max(0, Math.trunc(value)).toString(8);
  const padded = octal.padStart(length - 1, "0");
  header.write(padded.slice(0, length - 1), offset, length - 1, "ascii");
  header[offset + length - 1] = 0;
}

function finalizeTarHeaderChecksum(header: Buffer): void {
  header.fill(0x20, 148, 156);
  let sum = 0;
  for (let i = 0; i < 512; i++) {
    sum += header[i] ?? 0;
  }
  const chk = sum.toString(8).padStart(6, "0");
  header.write(chk.slice(0, 6), 148, 6, "ascii");
  header[154] = 0;
  header[155] = 0x20;
}

function buildUstarHeader(input: {
  name: string;
  prefix?: string;
  sizeBytes: number;
  typeflag: string;
  mode?: number;
  mtimeSec?: number;
}): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(input.name.slice(0, 100), 0, 100, "utf8");
  writeOctalField(header, 100, 8, input.mode ?? 0o644);
  writeOctalField(header, 108, 8, 0);
  writeOctalField(header, 116, 8, 0);
  writeOctalField(header, 124, 12, input.sizeBytes);
  writeOctalField(header, 136, 12, input.mtimeSec ?? 1_767_052_800);
  header[156] = input.typeflag.charCodeAt(0);
  header.write("ustar", 257, 5, "ascii");
  header[262] = 0;
  header.write("00", 263, 2, "ascii");
  if (input.prefix) {
    header.write(input.prefix.slice(0, 155), 345, 155, "utf8");
  }
  finalizeTarHeaderChecksum(header);
  return header;
}

function buildPaxPathRecord(fullPosixPath: string): Buffer {
  const tail = ` path=${fullPosixPath}\n`;
  let digits = String(Buffer.byteLength(tail, "utf8") + 2).length;
  while (true) {
    const total = digits + Buffer.byteLength(tail, "utf8");
    if (String(total).length === digits) {
      return Buffer.from(`${String(total)}${tail}`, "utf8");
    }
    digits = String(total).length;
  }
}

function padTo512(buf: Buffer): Buffer {
  const rem = buf.byteLength % 512;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(512 - rem, 0)]);
}

function packDirectoryToTarGz(rootDir: string, archiveRootName: string): Buffer {
  const chunks: Buffer[] = [];

  function collectFiles(currentDir: string, relPrefix: string): string[] {
    const out: string[] = [];
    const entries = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = path.join(currentDir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) {
        throw new StudioError(
          "VALIDATION_FAILED",
          `备份打包安全阻断：暂存区不允许包含符号链接 "${rel}"`,
        );
      }
      if (stat.isDirectory()) {
        out.push(...collectFiles(full, rel));
      } else if (stat.isFile()) {
        out.push(rel);
      }
    }
    return out;
  }

  const relFiles = collectFiles(rootDir, "");
  for (const relPath of relFiles) {
    const tarEntryPath = `${archiveRootName}/${relPath}`;
    const data = fs.readFileSync(path.join(rootDir, relPath));

    const isAscii = /^[\x20-\x7e]+$/.test(tarEntryPath);
    if (!isAscii || Buffer.byteLength(tarEntryPath, "utf8") > 100) {
      const paxPayload = buildPaxPathRecord(tarEntryPath);
      const paxHeader = buildUstarHeader({
        name: `PaxHeaders.0/${path.posix.basename(tarEntryPath).slice(0, 80)}`,
        sizeBytes: paxPayload.byteLength,
        typeflag: "x",
        mode: 0o644,
      });
      chunks.push(paxHeader, padTo512(paxPayload));
    }

    const shortName =
      Buffer.byteLength(tarEntryPath, "utf8") <= 100 ? tarEntryPath : tarEntryPath.slice(-100);

    const fileHeader = buildUstarHeader({
      name: shortName,
      sizeBytes: data.byteLength,
      typeflag: "0",
      mode: 0o644,
    });
    chunks.push(fileHeader, padTo512(data));
  }

  // Two 512-byte EOF zero blocks
  chunks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(chunks), { level: 6 });
}

function readNullTerminatedString(buf: Buffer, start: number, length: number): string {
  const slice = buf.subarray(start, start + length);
  const zeroIdx = slice.indexOf(0);
  const effective = zeroIdx >= 0 ? slice.subarray(0, zeroIdx) : slice;
  return effective.toString("utf8");
}

function parseOctalField(buf: Buffer, start: number, length: number): number {
  const raw = readNullTerminatedString(buf, start, length).trim();
  if (raw.length === 0) return 0;
  if (!/^[0-7]+$/.test(raw)) {
    throw new StudioError("RECOVERY_MATERIAL_INVALID", `备份包损坏：非法 Tar 八进制字段 "${raw}"`);
  }
  return Number.parseInt(raw, 8);
}

function isZeroBlock(block: Buffer): boolean {
  for (let i = 0; i < block.byteLength; i++) {
    if (block[i] !== 0) return false;
  }
  return true;
}

function verifyTarHeaderChecksum(block: Buffer): void {
  const storedOctal = readNullTerminatedString(block, 148, 8).trim();
  if (!/^[0-7]+$/.test(storedOctal)) {
    throw new StudioError("RECOVERY_MATERIAL_INVALID", "备份包损坏：Tar 头部校验和格式非法");
  }
  const expected = Number.parseInt(storedOctal, 8);
  let unsignedSum = 0;
  for (let i = 0; i < 512; i++) {
    unsignedSum += i >= 148 && i < 156 ? 0x20 : (block[i] ?? 0);
  }
  if (unsignedSum !== expected) {
    throw new StudioError("RECOVERY_MATERIAL_INVALID", "备份包损坏：Tar 头部校验和不匹配");
  }
}

function parsePaxPathAttribute(payload: Buffer): string | null {
  const text = payload.toString("utf8");
  let cursor = 0;
  while (cursor < text.length) {
    const spaceIdx = text.indexOf(" ", cursor);
    if (spaceIdx < 0) break;
    const lenStr = text.slice(cursor, spaceIdx);
    const recordByteLen = Number.parseInt(lenStr, 10);
    if (!Number.isFinite(recordByteLen) || recordByteLen <= 0) break;
    const remainingBuf = Buffer.from(text.slice(cursor), "utf8");
    const recText = remainingBuf.subarray(0, recordByteLen).toString("utf8");
    const body = recText.slice(lenStr.length + 1).replace(/\n$/, "");
    const eqIdx = body.indexOf("=");
    if (eqIdx > 0 && body.slice(0, eqIdx) === "path") {
      return body.slice(eqIdx + 1);
    }
    cursor += recText.length;
  }
  return null;
}

/**
 * Safely unpack `.skillstudio-backup.tar.gz` into an isolated staging directory while rejecting:
 * - corrupted gzip/tar streams or truncated blocks
 * - any symlink, hardlink, FIFO, or device tar entry
 * - any path traversal (`..`), absolute path, or entry outside `backup-root/`
 */
function unpackTarGzSafeToStaging(archivePath: string, stagingExtractedRoot: string): string[] {
  if (!fs.existsSync(archivePath)) {
    throw new StudioError("NOT_FOUND", `未找到离线备份包文件: "${archivePath}"`);
  }

  let tarBuf: Buffer;
  try {
    tarBuf = zlib.gunzipSync(fs.readFileSync(archivePath));
  } catch (error) {
    throw new StudioError(
      "RECOVERY_MATERIAL_INVALID",
      `备份包损坏或格式非法（Gzip 解压失败）: "${archivePath}"`,
      { cause: error },
    );
  }

  if (tarBuf.byteLength === 0 || tarBuf.byteLength % 512 !== 0) {
    throw new StudioError("RECOVERY_MATERIAL_INVALID", "备份包损坏：Tar 数据块长度不完整");
  }

  const extractedRelPaths: string[] = [];
  let offset = 0;
  let pendingPaxPath: string | null = null;
  let pendingGnuLongPath: string | null = null;

  while (offset + 512 <= tarBuf.byteLength) {
    const header = tarBuf.subarray(offset, offset + 512);
    offset += 512;

    if (isZeroBlock(header)) {
      break;
    }

    verifyTarHeaderChecksum(header);

    const typeByte = header[156] ?? 0;
    const typeflag = typeByte === 0 ? "0" : String.fromCharCode(typeByte);
    const sizeBytes = parseOctalField(header, 124, 12);
    const paddedSize = Math.ceil(sizeBytes / 512) * 512;

    if (offset + paddedSize > tarBuf.byteLength) {
      throw new StudioError("RECOVERY_MATERIAL_INVALID", "备份包损坏：文件数据块被截断");
    }

    const payload = tarBuf.subarray(offset, offset + sizeBytes);
    offset += paddedSize;

    if (typeflag === "x") {
      pendingPaxPath = parsePaxPathAttribute(payload);
      continue;
    }
    if (typeflag === "g") {
      continue;
    }
    if (typeflag === "L") {
      pendingGnuLongPath = payload.toString("utf8").replace(/\0+$/, "");
      continue;
    }

    const namePart = readNullTerminatedString(header, 0, 100);
    const prefixPart = readNullTerminatedString(header, 345, 155);
    const rawEntryPath =
      pendingPaxPath ?? pendingGnuLongPath ?? (prefixPart ? `${prefixPart}/${namePart}` : namePart);
    pendingPaxPath = null;
    pendingGnuLongPath = null;

    if (typeflag === "2" || typeflag === "1") {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `备份包安全阻断：禁止包含符号链接或硬链接条目 "${rawEntryPath}"`,
      );
    }

    const normalizedPosix = rawEntryPath.replace(/\\/g, "/").replace(/\/+$/, "");
    if (
      normalizedPosix !== BACKUP_ARCHIVE_ROOT_PREFIX &&
      !normalizedPosix.startsWith(`${BACKUP_ARCHIVE_ROOT_PREFIX}/`)
    ) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `备份包安全阻断：条目越出 "${BACKUP_ARCHIVE_ROOT_PREFIX}/" 根前缀: "${rawEntryPath}"`,
      );
    }

    if (typeflag === "5" || normalizedPosix === BACKUP_ARCHIVE_ROOT_PREFIX) {
      if (normalizedPosix !== BACKUP_ARCHIVE_ROOT_PREFIX) {
        const relDir = assertSafeRelativePath(
          normalizedPosix.slice(BACKUP_ARCHIVE_ROOT_PREFIX.length + 1),
        );
        fs.mkdirSync(resolveSafeChildPath(stagingExtractedRoot, relDir), { recursive: true });
      }
      continue;
    }

    if (typeflag !== "0") {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `备份包安全阻断：不支持的 Tar 条目类型 "${typeflag}" ("${rawEntryPath}")`,
      );
    }

    const relFile = assertSafeRelativePath(
      normalizedPosix.slice(BACKUP_ARCHIVE_ROOT_PREFIX.length + 1),
    );
    const destFile = resolveSafeChildPath(stagingExtractedRoot, relFile);
    fs.mkdirSync(path.dirname(destFile), { recursive: true });
    fs.writeFileSync(destFile, payload);
    extractedRelPaths.push(relFile);
  }

  return extractedRelPaths;
}

function verifyExtractedBackupRoot(
  extractedRoot: string,
  extractedRelPaths: readonly string[],
): { manifest: BackupManifest; previousEnablements: PreviousEnablementHint[] } {
  const manifestPath = path.join(extractedRoot, BACKUP_MANIFEST_REL_PATH);
  if (!fs.existsSync(manifestPath)) {
    throw new StudioError(
      "RECOVERY_MATERIAL_INVALID",
      "备份包损坏：缺少顶层校验清单 backup-manifest.json",
    );
  }

  let manifest: BackupManifest;
  try {
    manifest = BackupManifestSchema.parse(JSON.parse(fs.readFileSync(manifestPath, "utf8")));
  } catch (error) {
    throw new StudioError(
      "RECOVERY_MATERIAL_INVALID",
      `备份包校验清单 Schema 不合法: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  const nonManifestActual = new Set(
    extractedRelPaths.filter((rel) => rel !== BACKUP_MANIFEST_REL_PATH),
  );
  const expectedByPath = new Map<string, BackupFileIntegrityEntry>();
  for (const entry of manifest.files) {
    const safeRel = assertSafeRelativePath(entry.path);
    expectedByPath.set(safeRel, entry);
  }

  for (const [relPath, expected] of expectedByPath.entries()) {
    const fullPath = resolveSafeChildPath(extractedRoot, relPath);
    if (!fs.existsSync(fullPath)) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `备份包完整性核验失败：缺少清单声明文件 "${relPath}"`,
      );
    }
    const content = fs.readFileSync(fullPath);
    if (content.byteLength !== expected.sizeBytes) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `备份包完整性核验失败：文件 "${relPath}" 字节数不匹配（期望 ${expected.sizeBytes}，实际 ${content.byteLength}）`,
      );
    }
    const actualSha = computeSha256Hex(content);
    if (actualSha !== expected.sha256) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `备份包完整性核验失败：文件 "${relPath}" SHA-256 摘要不匹配（期望 ${expected.sha256.slice(0, 12)}，实际 ${actualSha.slice(0, 12)}）`,
      );
    }
    nonManifestActual.delete(relPath);
  }

  if (nonManifestActual.size > 0) {
    throw new StudioError(
      "RECOVERY_MATERIAL_INVALID",
      `备份包完整性核验失败：包含未经清单签名的额外文件 [${[...nonManifestActual].join(", ")}]`,
    );
  }

  const hintsPath = path.join(extractedRoot, "host-hints", "previous-enablements.json");
  let previousEnablements: PreviousEnablementHint[] = [];
  if (fs.existsSync(hintsPath)) {
    try {
      const parsedHints = PreviousEnablementsFileSchema.parse(
        JSON.parse(fs.readFileSync(hintsPath, "utf8")),
      );
      previousEnablements = parsedHints.enablements;
    } catch (error) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `备份包 previous-enablements.json 校验失败: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  return { manifest, previousEnablements };
}

/**
 * Validate inner L1/L2/L3 schemas and snapshot/revision `treeSha256` inside `staging`
 * BEFORE `executeRestore` touches any live directory (`AC-25`).
 */
function verifyStagedSemanticAndTreeIntegrity(extractedRoot: string): void {
  const stagedLibDir = path.join(extractedRoot, "library");
  const stagedManagedDir = path.join(extractedRoot, "managed-store");
  const stagedPersonalDir = path.join(extractedRoot, "personal");

  let stagedAssets: ReturnType<typeof readLibraryAssetsFile>;
  let stagedLocks: ReturnType<typeof readCollectionsLockFile>;
  try {
    readLibraryManifest(stagedLibDir);
    readSourcesFile(stagedLibDir);
    stagedAssets = readLibraryAssetsFile(stagedLibDir);
    stagedLocks = readCollectionsLockFile(stagedLibDir);

    for (const [fileName, schema] of [
      ["personal-metadata.json", PersonalMetadataSchema],
      ["review-records.json", ReviewRecordSchema],
      ["workflow-bindings.json", WorkflowBindingSchema],
    ] as const) {
      const p = path.join(stagedPersonalDir, fileName);
      if (fs.existsSync(p)) {
        const raw = JSON.parse(fs.readFileSync(p, "utf8")) as { items?: unknown[] };
        for (const item of raw.items ?? []) {
          schema.parse(item);
        }
      }
    }
  } catch (error) {
    throw new StudioError(
      "RECOVERY_MATERIAL_INVALID",
      `备份包内部清单校验失败: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  for (const asset of stagedAssets.assets) {
    if (asset.kind !== "external") {
      const stagedSnapVersions = path.join(
        stagedManagedDir,
        "snapshots",
        asset.assetId,
        "versions",
      );
      if (fs.existsSync(stagedSnapVersions)) {
        const snapDirs = fs
          .readdirSync(stagedSnapVersions, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name);
        for (const snapId of snapDirs) {
          const metaPath = path.join(stagedSnapVersions, snapId, "snapshot.meta.json");
          const snapSkillDir = path.join(stagedSnapVersions, snapId, asset.skillName);
          if (!fs.existsSync(metaPath) || !fs.existsSync(path.join(snapSkillDir, "SKILL.md"))) {
            throw new StudioError(
              "RECOVERY_MATERIAL_INVALID",
              `备份包内部快照材料不完整: ${asset.assetId}@${snapId}`,
            );
          }
          const meta = StableSnapshotSchema.parse(JSON.parse(fs.readFileSync(metaPath, "utf8")));
          if (computeDirectoryTreeSha256(snapSkillDir) !== meta.treeSha256) {
            throw new StudioError(
              "RECOVERY_MATERIAL_INVALID",
              `备份包内部快照目录摘要与 snapshot.meta.json 不匹配: ${asset.assetId}@${snapId}`,
            );
          }
        }
      }
      if (asset.activeStableSnapshotId) {
        const activeSkillMd = path.join(
          stagedSnapVersions,
          asset.activeStableSnapshotId,
          asset.skillName,
          "SKILL.md",
        );
        if (!fs.existsSync(activeSkillMd)) {
          throw new StudioError(
            "RECOVERY_MATERIAL_INVALID",
            `备份包缺少当前生效快照目录: ${asset.assetId}@${asset.activeStableSnapshotId}`,
          );
        }
      }
    } else {
      const lock = stagedLocks.entries.find((l) => l.assetId === asset.assetId);
      const stagedExtRevs = path.join(stagedManagedDir, "external", asset.assetId, "revisions");
      if (fs.existsSync(stagedExtRevs)) {
        const revDirs = fs
          .readdirSync(stagedExtRevs, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name);
        for (const revSha of revDirs) {
          const revSkillDir = path.join(stagedExtRevs, revSha, asset.skillName);
          if (
            !fs.existsSync(path.join(revSkillDir, "SKILL.md")) ||
            computeDirectoryTreeSha256(revSkillDir) !== revSha
          ) {
            throw new StudioError(
              "RECOVERY_MATERIAL_INVALID",
              `备份包内部第三方受管版本摘要不匹配: ${asset.assetId}@${revSha.slice(0, 12)}`,
            );
          }
        }
        if (
          lock &&
          !fs.existsSync(
            path.join(stagedExtRevs, lock.lockedTreeSha256, asset.skillName, "SKILL.md"),
          )
        ) {
          throw new StudioError(
            "RECOVERY_MATERIAL_INVALID",
            `备份包缺少锁定的当前生效第三方版本: ${asset.assetId}@${lock.lockedTreeSha256.slice(0, 12)}`,
          );
        }
      }
    }
  }
}

function sanitizeWorkflowJsonUrlsIfPresent(skillDir: string): void {
  for (const fileName of ["workflow.spec.json", "skill-workflow.json"]) {
    const filePath = path.join(skillDir, fileName);
    if (!fs.existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
      if (Array.isArray(parsed.portableDependencies)) {
        parsed.portableDependencies = parsed.portableDependencies.map((dep) => {
          if (
            dep &&
            typeof dep === "object" &&
            typeof (dep as { sourceHint?: unknown }).sourceHint === "string"
          ) {
            const d = dep as Record<string, unknown>;
            return { ...d, sourceHint: stripUrlCredentials(String(d.sourceHint)) };
          }
          return dep;
        });
        writeJsonAtomicSync(filePath, parsed);
      }
    } catch {
      // Leave non-JSON untouched; secret scanner will catch any leaked credentials
    }
  }
}

/**
 * Export a complete, self-contained, zero-credential `.skillstudio-backup.tar.gz` archive (`AC-25`, `FR-020`, `T054`).
 * - Strips inline URL credentials (`https://user:pass@...` -> `https://...`).
 * - Runs a blocking regex secret scan over every staged file before writing the archive.
 * - Includes full L1 manifests & source dirs, L2 external revisions & stable snapshots, L3 personal metadata/reviews/bindings, and `previous-enablements.json` hints.
 */
export function exportOfflineBackup(
  ctx: StudioEngineContext,
  input: { archivePath: string; nowIso?: string },
): ExportOfflineBackupResult {
  const library = ctx.resolveEffectiveLibrary({ requireActive: true });
  if (!library) {
    throw new StudioError("NO_ACTIVE_LIBRARY", "当前尚未激活任何个人资产库");
  }
  const rawOut = input.archivePath.trim();
  if (!rawOut) {
    throw new StudioError("INVALID_ARGUMENT", "备份导出必须指定目标文件路径");
  }
  const archivePath = path.resolve(rawOut);
  const exportedAt = input.nowIso ?? new Date().toISOString();

  const staging = ctx.managedStore.createStagingWorkspace("backup-export");
  try {
    const backupRoot = path.join(staging.dir, BACKUP_ARCHIVE_ROOT_PREFIX);
    const stagedLibDir = path.join(backupRoot, "library");
    const stagedManagedDir = path.join(backupRoot, "managed-store");
    const stagedPersonalDir = path.join(backupRoot, "personal");
    const stagedHintsDir = path.join(backupRoot, "host-hints");
    for (const d of [stagedLibDir, stagedManagedDir, stagedPersonalDir, stagedHintsDir]) {
      fs.mkdirSync(d, { recursive: true });
    }

    // 1. L1 manifests with automatic URL credential stripping
    const libManifest = readLibraryManifest(library.rootPath);
    writeLibraryManifest(stagedLibDir, libManifest);

    const sourcesFile = readSourcesFile(library.rootPath);
    writeSourcesFile(stagedLibDir, {
      ...sourcesFile,
      sources: sourcesFile.sources.map((s) => ({
        ...s,
        locator: stripUrlCredentials(s.locator),
      })),
    });

    const assetsFile = readLibraryAssetsFile(library.rootPath);
    const sanitizedAssets = assetsFile.assets.map((asset) => ({
      ...asset,
      ...(asset.upstreamOrigin
        ? {
            upstreamOrigin: {
              ...asset.upstreamOrigin,
              ...(asset.upstreamOrigin.repoUrl
                ? { repoUrl: stripUrlCredentials(asset.upstreamOrigin.repoUrl) }
                : {}),
            },
          }
        : {}),
      ...(asset.portableDependencies
        ? {
            portableDependencies: asset.portableDependencies.map((slot) => ({
              ...slot,
              ...(slot.sourceHint ? { sourceHint: stripUrlCredentials(slot.sourceHint) } : {}),
            })),
          }
        : {}),
    }));
    writeLibraryAssetsFile(stagedLibDir, {
      ...assetsFile,
      assets: sanitizedAssets,
    });

    const locksFile = readCollectionsLockFile(library.rootPath);
    writeCollectionsLockFile(stagedLibDir, {
      ...locksFile,
      entries: locksFile.entries.map((entry) => ({
        ...entry,
        repoUrlOrPath: stripUrlCredentials(entry.repoUrlOrPath),
      })),
    });

    const presetsFile = readPresetsFile(library.rootPath);
    if (presetsFile.presets.length > 0) {
      writePresetsFile(stagedLibDir, presetsFile);
    }

    // Copy L1 source directories & L2 immutable revisions/snapshots for all library assets
    const backupExclude = new Set([".git", ".DS_Store"]);
    for (const asset of sanitizedAssets) {
      if (asset.kind !== "external") {
        const srcDir = resolveLibrarySourceAssetDir(library.rootPath, asset);
        if (fs.existsSync(srcDir)) {
          const dstDir = resolveSafeChildPath(stagedLibDir, asset.sourceRef);
          copyDirectorySafeSync(srcDir, dstDir, { excludeNames: backupExclude });
          sanitizeWorkflowJsonUrlsIfPresent(dstDir);
        }

        const snapVersionsDir = path.join(
          ctx.managedStore.getSnapshotAssetRoot(asset.assetId),
          "versions",
        );
        if (fs.existsSync(snapVersionsDir)) {
          const dstVersions = path.join(stagedManagedDir, "snapshots", asset.assetId, "versions");
          copyDirectorySafeSync(snapVersionsDir, dstVersions, { excludeNames: backupExclude });
        }
      } else {
        const extRevisionsDir = path.join(
          ctx.managedStore.getExternalAssetRoot(asset.assetId),
          "revisions",
        );
        if (fs.existsSync(extRevisionsDir)) {
          const dstRevisions = path.join(stagedManagedDir, "external", asset.assetId, "revisions");
          copyDirectorySafeSync(extRevisionsDir, dstRevisions, { excludeNames: backupExclude });
        }
      }
    }

    // 3. L3 Personal metadata, review records & workflow bindings (whitelisted business JSON only, zero settings/tokens)
    const store = ctx.getExistingSqliteStoreOrNull();
    const assetIdSet = new Set(sanitizedAssets.map((a) => a.assetId));
    const personalMetadata = (store?.listPersonalMetadataByLibrary(library.libraryId) ?? []).filter(
      (m) => assetIdSet.has(m.assetId),
    );
    const reviewMap = store?.listReviewRecordsByAssetIds([...assetIdSet]) ?? new Map();
    const reviewRecords = [...reviewMap.values()].sort((a, b) =>
      a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0,
    );
    const workflowBindings = (store?.listWorkflowBindingsByLibrary(library.libraryId) ?? []).filter(
      (b) => assetIdSet.has(b.workflowAssetId),
    );

    writeJsonAtomicSync(path.join(stagedPersonalDir, "personal-metadata.json"), {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      items: personalMetadata,
    });
    writeJsonAtomicSync(path.join(stagedPersonalDir, "review-records.json"), {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      items: reviewRecords,
    });
    writeJsonAtomicSync(path.join(stagedPersonalDir, "workflow-bindings.json"), {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      items: workflowBindings,
    });

    // 4. L4 Host enablement reference hints (for cross-machine restore wizard only)
    const scan = scanInstallations(ctx, { allTargets: true });
    const previousEnablements: PreviousEnablementHint[] = scan.evaluations
      .filter(
        (ev) =>
          ev.ownership === "managed-active-library" &&
          ev.managedAssetId !== null &&
          assetIdSet.has(ev.managedAssetId),
      )
      .map((ev) => ({
        assetId: ev.managedAssetId as string,
        skillName: ev.skillName,
        hostId: ev.hostId,
        scope: ev.scope,
        projectPath: ev.projectPath,
        mode: ev.managedMode ?? "stable",
      }));

    writeJsonAtomicSync(path.join(stagedHintsDir, "previous-enablements.json"), {
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      exportedAt,
      enablements: previousEnablements,
    });

    // 5. Walk all staged payload files: run blocking secret scan + compute SHA-256 integrity manifest
    const files: BackupFileIntegrityEntry[] = [];
    function scanAndHashDir(currentDir: string, relPrefix: string): void {
      const entries = fs
        .readdirSync(currentDir, { withFileTypes: true })
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const entry of entries) {
        const full = path.join(currentDir, entry.name);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        const stat = fs.lstatSync(full);
        if (stat.isDirectory()) {
          scanAndHashDir(full, rel);
        } else if (stat.isFile()) {
          const buf = fs.readFileSync(full);
          scanBufferForSecrets(rel, buf);
          files.push({
            path: rel,
            sizeBytes: buf.byteLength,
            sha256: computeSha256Hex(buf),
          });
        }
      }
    }
    scanAndHashDir(backupRoot, "");

    const manifest = BackupManifestSchema.parse({
      schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
      exportedAt,
      sourceLibraryId: library.libraryId,
      sourceLibraryName: libManifest.name,
      assetCount: sanitizedAssets.length,
      files,
    });

    writeJsonAtomicSync(path.join(backupRoot, BACKUP_MANIFEST_REL_PATH), manifest, [
      "schemaVersion",
      "exportedAt",
      "sourceLibraryId",
      "sourceLibraryName",
      "assetCount",
      "files",
    ]);

    if (ctx.dryRun) {
      return {
        exported: false,
        archivePath,
        manifest,
        previousEnablements,
      };
    }

    const compressed = packDirectoryToTarGz(backupRoot, BACKUP_ARCHIVE_ROOT_PREFIX);
    writeFileAtomicSync(archivePath, compressed);

    ctx.withWriteLockSync(() => {
      ctx.sqliteStore.appendOperationLog({
        libraryId: library.libraryId,
        operation: "backup:export",
        targetId: archivePath,
        status: "ok",
        summary: `导出无凭据完整离线备份包 (${sanitizedAssets.length} 项资产, ${files.length} 个校验文件)`,
        nowIso: exportedAt,
      });
    });

    return {
      exported: true,
      archivePath,
      manifest,
      previousEnablements,
    };
  } finally {
    staging.cleanup();
  }
}

/**
 * Pure read-only verification & inspection of an offline backup archive (`T054`, `T056`).
 */
export function inspectOfflineBackup(
  ctx: StudioEngineContext,
  input: { archivePath: string },
): InspectOfflineBackupResult {
  const archivePath = path.resolve(input.archivePath.trim());
  const staging = ctx.managedStore.createStagingWorkspace("backup-inspect");
  try {
    const extractedRoot = path.join(staging.dir, "extracted");
    fs.mkdirSync(extractedRoot, { recursive: true });
    const extractedPaths = unpackTarGzSafeToStaging(archivePath, extractedRoot);
    const verified = verifyExtractedBackupRoot(extractedRoot, extractedPaths);
    verifyStagedSemanticAndTreeIntegrity(extractedRoot);
    return {
      archivePath,
      manifest: verified.manifest,
      previousEnablements: verified.previousEnablements,
    };
  } finally {
    staging.cleanup();
  }
}

async function materializeExactLockRevision(
  ctx: StudioEngineContext,
  lock: ExternalCollectionLock,
): Promise<string> {
  const simulatedFailure = ctx.env.SKILL_STUDIO_SIMULATE_UPSTREAM_FAILURE?.trim();
  if (simulatedFailure) {
    throw new StudioError(
      "UPSTREAM_UNREACHABLE",
      `按锁恢复失败：上游来源不可达 (${simulatedFailure}): "${lock.repoUrlOrPath}"`,
    );
  }

  const rawLocator = lock.repoUrlOrPath.trim();
  if (!rawLocator || rawLocator.startsWith("-") || rawLocator.includes("\0")) {
    throw new StudioError("INVALID_ARGUMENT", `非法的锁定仓库地址: "${lock.repoUrlOrPath}"`);
  }
  if (lock.lockedCommitSha !== null && !/^[0-9a-f]{7,64}$/i.test(lock.lockedCommitSha.trim())) {
    throw new StudioError("INVALID_ARGUMENT", `非法的锁定提交哈希: "${lock.lockedCommitSha}"`);
  }

  let effectiveLocator: string;
  if (lock.sourceType === "github") {
    const parsedGh = parseSourceLocator(rawLocator);
    if (parsedGh.type !== "github") {
      throw new StudioError("INVALID_ARGUMENT", `无效的 GitHub 锁定仓库地址: "${rawLocator}"`);
    }
    effectiveLocator = parsedGh.locator;
  } else {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawLocator)) {
      throw new StudioError("INVALID_ARGUMENT", `本地锁定来源不支持远端协议地址: "${rawLocator}"`);
    }
    effectiveLocator = path.resolve(rawLocator);
  }

  // Case 1: Non-Git local directory source
  if (lock.sourceType === "local" && !isGitRepositoryDir(effectiveLocator)) {
    if (!fs.existsSync(effectiveLocator)) {
      throw new StudioError(
        "UPSTREAM_UNREACHABLE",
        `按锁恢复失败：本地上游目录不存在 "${effectiveLocator}"`,
      );
    }
    const subDir =
      lock.skillSubPath === "."
        ? effectiveLocator
        : resolveSafeChildPath(effectiveLocator, lock.skillSubPath);
    if (!fs.existsSync(path.join(subDir, "SKILL.md"))) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `按锁恢复失败：上游目录缺少 "${lock.skillSubPath}/SKILL.md"`,
      );
    }
    const actualSha = computeDirectoryTreeSha256(subDir);
    if (actualSha !== lock.lockedTreeSha256) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `按版本锁精确恢复阻断：资产 "${lock.skillName}" 当前源摘要 (${actualSha.slice(0, 12)}) 与锁定摘要 (${lock.lockedTreeSha256.slice(0, 12)}) 不符，严禁静默替换为未核实最新版`,
      );
    }
    return ctx.managedStore.stageAndCommitExternalRevision(lock.assetId, lock.skillName, subDir, {
      commitSha: null,
    }).currentLinkPath;
  }

  // Case 2: Git repository (local Git repo or GitHub remote)
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-studio-lock-restore-"));
  const cloneDir = path.join(tempRoot, "repo");
  try {
    const credential =
      lock.sourceType === "github"
        ? await resolveGitHubCredential(ctx)
        : { method: "anonymous" as const, token: null };

    const cloneCfg = buildHardenedGitCloneConfig({
      sourceType: lock.sourceType,
      locator: effectiveLocator,
      cloneDir,
      baseEnv: ctx.env,
      homeDir: ctx.homeDir,
      token: credential.token,
      shallow: false,
    });

    const cloneRes = await execFileSafe("git", cloneCfg.args, {
      env: cloneCfg.env,
      timeoutMs: 30_000,
    });

    if (cloneRes.exitCode !== 0) {
      const cleanErr = redactSensitiveTokens(`${cloneRes.stderr}\n${cloneRes.stdout}`.trim(), [
        credential.token,
      ]);
      throw new StudioError(
        "UPSTREAM_UNREACHABLE",
        `按锁恢复无法拉取上游仓库 "${lock.repoUrlOrPath}": ${cleanErr}`,
      );
    }

    if (lock.lockedCommitSha) {
      const checkoutRes = await execFileSafe(
        "git",
        ["-C", cloneDir, "checkout", "--detach", lock.lockedCommitSha],
        {
          env: { ...ctx.env, HOME: ctx.homeDir, GIT_TERMINAL_PROMPT: "0" },
          timeoutMs: 10_000,
        },
      );
      if (checkoutRes.exitCode !== 0) {
        throw new StudioError(
          "RECOVERY_MATERIAL_INVALID",
          `按版本锁精确恢复阻断：上游历史中找不到锁定提交 "${lock.lockedCommitSha}"，严禁静默替换为最新版`,
        );
      }
    }

    const subDir =
      lock.skillSubPath === "." ? cloneDir : resolveSafeChildPath(cloneDir, lock.skillSubPath);
    if (!fs.existsSync(path.join(subDir, "SKILL.md"))) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `按版本锁恢复阻断：锁定提交缺少子路径 "${lock.skillSubPath}/SKILL.md"`,
      );
    }

    const actualSha = computeDirectoryTreeSha256(subDir);
    if (actualSha !== lock.lockedTreeSha256) {
      throw new StudioError(
        "RECOVERY_MATERIAL_INVALID",
        `按版本锁精确恢复阻断：资产 "${lock.skillName}" 内容摘要 (${actualSha.slice(0, 12)}) 与锁定摘要 (${lock.lockedTreeSha256.slice(0, 12)}) 不一致`,
      );
    }

    return ctx.managedStore.stageAndCommitExternalRevision(lock.assetId, lock.skillName, subDir, {
      commitSha: lock.lockedCommitSha,
    }).currentLinkPath;
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function resolveRestoreTargetLibraryDir(
  ctx: StudioEngineContext,
  explicitTargetDir?: string,
): string {
  if (explicitTargetDir && explicitTargetDir.trim().length > 0) {
    return normalizeRealPath(explicitTargetDir.trim());
  }
  if (ctx.explicitLibraryDir) {
    return ctx.explicitLibraryDir;
  }
  const active = ctx.resolveEffectiveLibrary({ requireActive: false });
  if (active) {
    return active.rootPath;
  }
  throw new StudioError(
    "NO_ACTIVE_LIBRARY",
    "当前尚未激活目标资产库，请传入 --library <dir> 或在恢复向导中指定目标资产库目录",
  );
}

/**
 * Pure read-only restore planner verifying archive SHA-256 integrity or lock file entries before any mutation (`AC-25`, `FR-020`).
 */
export async function planRestore(
  ctx: StudioEngineContext,
  input: RestoreRequestInput,
): Promise<RestorePlan> {
  const hasArchive = Boolean(input.archivePath && input.archivePath.trim().length > 0);
  const fromLock = input.fromLock ?? false;

  if ((hasArchive && fromLock) || (!hasArchive && !fromLock)) {
    throw new StudioError(
      "INVALID_ARGUMENT",
      "恢复操作必须二选一指定离线备份包 (`--from <archive>`) 或按版本锁恢复 (`--from-lock`)",
    );
  }

  const rebindHosts = input.rebindHosts ?? false;

  if (fromLock) {
    const library = ctx.resolveEffectiveLibrary({ requireActive: true });
    if (!library) {
      throw new StudioError("NO_ACTIVE_LIBRARY", "按锁恢复需要已激活的目标资产库");
    }
    const locksFile = readCollectionsLockFile(library.rootPath);
    const requestedSet =
      input.assetIds && input.assetIds.length > 0 ? new Set(input.assetIds) : null;
    const selectedLocks = requestedSet
      ? locksFile.entries.filter((e) => requestedSet.has(e.assetId))
      : locksFile.entries;

    if (requestedSet) {
      for (const reqId of requestedSet) {
        if (!selectedLocks.some((l) => l.assetId === reqId)) {
          throw new StudioError("NOT_FOUND", `collections.lock.json 中未找到资产锁记录: ${reqId}`);
        }
      }
    }

    const targetAssetIds = selectedLocks.map((l) => l.assetId);
    const planDigest = computePlanDigest({
      mode: "from-lock",
      targetLibraryDir: library.rootPath,
      sourceLibraryId: library.libraryId,
      targetAssetIds,
      locks: selectedLocks.map((l) => ({
        assetId: l.assetId,
        lockedCommitSha: l.lockedCommitSha,
        lockedTreeSha256: l.lockedTreeSha256,
      })),
    });

    return {
      mode: "from-lock",
      archivePath: null,
      targetLibraryDir: library.rootPath,
      sourceLibraryId: library.libraryId,
      targetAssetIds,
      rebindHosts: false,
      requiresHostReconfirmation: false,
      previousEnablements: [],
      warnings: [],
      planDigest,
    };
  }

  const archivePath = path.resolve((input.archivePath ?? "").trim());
  const targetLibraryDir = resolveRestoreTargetLibraryDir(ctx, input.targetLibraryDir);
  const staging = ctx.managedStore.createStagingWorkspace("restore-plan");
  try {
    const extractedRoot = path.join(staging.dir, "extracted");
    fs.mkdirSync(extractedRoot, { recursive: true });
    const extractedPaths = unpackTarGzSafeToStaging(archivePath, extractedRoot);
    const verified = verifyExtractedBackupRoot(extractedRoot, extractedPaths);
    verifyStagedSemanticAndTreeIntegrity(extractedRoot);

    const stagedAssetsFile = readLibraryAssetsFile(path.join(extractedRoot, "library"));
    const requestedIds =
      input.assetIds && input.assetIds.length > 0 ? [...new Set(input.assetIds)] : null;

    if (!requestedIds) {
      const existingReg =
        ctx.getExistingSqliteStoreOrNull()?.getLibraryById(verified.manifest.sourceLibraryId) ??
        null;
      if (
        existingReg &&
        fs.existsSync(existingReg.rootPath) &&
        normalizeRealPath(existingReg.rootPath) !== normalizeRealPath(targetLibraryDir)
      ) {
        throw new StudioError(
          "CONFLICT_BLOCKED",
          `全量恢复冲突阻断：源资产库 (${verified.manifest.sourceLibraryId}) 已在本机路径 "${existingReg.rootPath}" 登记并存在，拒绝全量克隆覆盖至另一路径 "${targetLibraryDir}"`,
        );
      }
    }

    if (requestedIds) {
      for (const id of requestedIds) {
        if (!stagedAssetsFile.assets.some((a) => a.assetId === id)) {
          throw new StudioError("NOT_FOUND", `备份包中未找到指定恢复的资产: ${id}`);
        }
      }
    }

    const targetAssetIds = requestedIds ?? stagedAssetsFile.assets.map((a) => a.assetId);
    const mode = requestedIds ? "archive-selective" : "archive-full";
    const relevantHints = verified.previousEnablements.filter((h) =>
      targetAssetIds.includes(h.assetId as AssetId),
    );
    const warnings: string[] = [];
    if (relevantHints.length > 0 && !rebindHosts) {
      warnings.push(
        `备份包记录了原设备 ${relevantHints.length} 条宿主启用记录；按换机安全策略，本次仅恢复资产库与个人知识，宿主目录保持 0 写入（确认目标宿主后方可重新建立链接）`,
      );
    }

    const planDigest = computePlanDigest({
      mode,
      archivePath,
      manifestSha: computeSha256Hex(
        fs.readFileSync(path.join(extractedRoot, BACKUP_MANIFEST_REL_PATH)),
      ),
      targetLibraryDir,
      targetAssetIds,
      rebindHosts,
      rebindTargets: input.rebindTargets ?? [],
    });

    return {
      mode,
      archivePath,
      targetLibraryDir,
      sourceLibraryId: verified.manifest.sourceLibraryId,
      targetAssetIds,
      rebindHosts,
      requiresHostReconfirmation: relevantHints.length > 0 && !rebindHosts,
      previousEnablements: relevantHints,
      warnings,
      planDigest,
    };
  } finally {
    staging.cleanup();
  }
}

/**
 * Execute verified offline archive restore (full or single-asset selective) or exact lock restore (`AC-25`, `FR-020`, `T054`).
 * - Verifies every file SHA-256 & byte size in `staging/restore-<opId>` BEFORE touching live files (0 bytes overwritten on corruption).
 * - Leaves all host directories with 0 writes unless `rebindHosts` is explicitly confirmed.
 */
export async function executeRestore(
  ctx: StudioEngineContext,
  input: RestoreRequestInput & { readonly planDigest?: string; readonly nowIso?: string },
): Promise<ExecuteRestoreResult> {
  const currentPlan = await planRestore(ctx, input);

  if (input.planDigest !== undefined && input.planDigest !== currentPlan.planDigest) {
    throw new StudioError(
      "PLAN_DIGEST_MISMATCH",
      "恢复预览计划已过期（备份包或目标状态已变化），请重新预览并确认",
      {
        details: {
          expectedPlanDigest: currentPlan.planDigest,
          receivedPlanDigest: input.planDigest,
        },
      },
    );
  }

  if (ctx.dryRun) {
    return {
      restored: false,
      plan: currentPlan,
      restoredAssetIds: [],
      reboundHostInstallPaths: [],
    };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  if (currentPlan.mode === "from-lock") {
    const library = ctx.resolveEffectiveLibrary({ requireActive: true });
    if (!library) {
      throw new StudioError("NO_ACTIVE_LIBRARY", "按锁恢复需要已激活的目标资产库");
    }
    const locksFile = readCollectionsLockFile(library.rootPath);
    const targetSet = new Set(currentPlan.targetAssetIds);
    const locksToRestore = locksFile.entries.filter((l) => targetSet.has(l.assetId));

    const restoredAssetIds: AssetId[] = [];
    for (const lock of locksToRestore) {
      await materializeExactLockRevision(ctx, lock);
      restoredAssetIds.push(lock.assetId);
    }

    ctx.withWriteLockSync(() => {
      ctx.sqliteStore.appendOperationLog({
        libraryId: library.libraryId,
        operation: "backup:restoreFromLock",
        targetId: library.libraryId,
        status: "ok",
        summary: `按 collections.lock.json 精确恢复 ${restoredAssetIds.length} 项第三方受管资产`,
        nowIso,
      });
    });

    return {
      restored: true,
      plan: currentPlan,
      restoredAssetIds,
      reboundHostInstallPaths: [],
    };
  }

  const archivePath = currentPlan.archivePath;
  if (!archivePath) {
    throw new StudioError("INVALID_ARGUMENT", "缺少离线备份包路径");
  }

  const staging = ctx.managedStore.createStagingWorkspace("restore");
  try {
    const extractedRoot = path.join(staging.dir, "extracted");
    fs.mkdirSync(extractedRoot, { recursive: true });
    const extractedPaths = unpackTarGzSafeToStaging(archivePath, extractedRoot);
    verifyExtractedBackupRoot(extractedRoot, extractedPaths);
    verifyStagedSemanticAndTreeIntegrity(extractedRoot);

    const stagedLibDir = path.join(extractedRoot, "library");
    const stagedManagedDir = path.join(extractedRoot, "managed-store");
    const stagedPersonalDir = path.join(extractedRoot, "personal");

    const stagedManifest = readLibraryManifest(stagedLibDir);
    const stagedSources = readSourcesFile(stagedLibDir);
    const stagedAssets = readLibraryAssetsFile(stagedLibDir);
    const stagedLocks = readCollectionsLockFile(stagedLibDir);
    const stagedPresets = readPresetsFile(stagedLibDir);

    const rawPersonalMeta = JSON.parse(
      fs.readFileSync(path.join(stagedPersonalDir, "personal-metadata.json"), "utf8"),
    ) as { items?: unknown[] };
    const rawReviews = JSON.parse(
      fs.readFileSync(path.join(stagedPersonalDir, "review-records.json"), "utf8"),
    ) as { items?: unknown[] };
    const rawBindings = JSON.parse(
      fs.readFileSync(path.join(stagedPersonalDir, "workflow-bindings.json"), "utf8"),
    ) as { items?: unknown[] };

    const parsedPersonalMeta: PersonalMetadata[] = (rawPersonalMeta.items ?? []).map((item) =>
      PersonalMetadataSchema.parse(item),
    );
    const parsedReviews: ReviewRecord[] = (rawReviews.items ?? []).map((item) =>
      ReviewRecordSchema.parse(item),
    );
    const parsedBindings: WorkflowBinding[] = (rawBindings.items ?? []).map((item) =>
      WorkflowBindingSchema.parse(item),
    );

    const targetDir = currentPlan.targetLibraryDir;
    const selectedSet = new Set(currentPlan.targetAssetIds);
    const backupExclude = new Set([".git", ".DS_Store"]);

    const restoredAssetIds = ctx.withWriteLockSync(() => {
      fs.mkdirSync(targetDir, { recursive: true });
      const effectiveLibraryManifest = hasLibraryManifest(targetDir)
        ? readLibraryManifest(targetDir)
        : stagedManifest;

      if (currentPlan.mode === "archive-full" || !hasLibraryManifest(targetDir)) {
        writeLibraryManifest(targetDir, stagedManifest);
        writeSourcesFile(targetDir, stagedSources);
        if (stagedPresets.presets.length > 0) {
          writePresetsFile(targetDir, stagedPresets);
        }
      } else {
        // Selective restore merges missing sources
        const existingSources = readSourcesFile(targetDir);
        const byId = new Map(existingSources.sources.map((s) => [s.sourceId, s]));
        for (const s of stagedSources.sources) {
          if (!byId.has(s.sourceId)) {
            byId.set(s.sourceId, s);
          }
        }
        writeSourcesFile(targetDir, {
          schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
          sources: [...byId.values()],
        });
      }

      const activeLibraryId =
        currentPlan.mode === "archive-full"
          ? stagedManifest.libraryId
          : effectiveLibraryManifest.libraryId;

      const existingAssetsFile =
        currentPlan.mode === "archive-selective" && hasLibraryManifest(targetDir)
          ? readLibraryAssetsFile(targetDir)
          : {
              schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
              defaultUpdatePolicy: stagedAssets.defaultUpdatePolicy,
              assets: [],
            };
      const existingLocksFile =
        currentPlan.mode === "archive-selective" && hasLibraryManifest(targetDir)
          ? readCollectionsLockFile(targetDir)
          : {
              schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
              entries: [],
            };

      const mergedAssetsById = new Map(existingAssetsFile.assets.map((a) => [a.assetId, a]));
      const mergedLocksByAssetId = new Map(existingLocksFile.entries.map((l) => [l.assetId, l]));

      const assetsToRestore = stagedAssets.assets.filter((a) => selectedSet.has(a.assetId));

      for (const asset of assetsToRestore) {
        if (asset.kind !== "external") {
          const stagedSrc = resolveSafeChildPath(stagedLibDir, asset.sourceRef);
          let effectiveSourceRef = asset.sourceRef;
          if (currentPlan.mode === "archive-selective") {
            const existingSameId = existingAssetsFile.assets.find(
              (a) => a.assetId === asset.assetId,
            );
            if (existingSameId && existingSameId.kind !== "external") {
              effectiveSourceRef = existingSameId.sourceRef;
            } else {
              const candidateDest = resolveSafeChildPath(targetDir, asset.sourceRef);
              const occupiedByOther =
                [...mergedAssetsById.values()].some(
                  (other) => other.assetId !== asset.assetId && other.sourceRef === asset.sourceRef,
                ) || fs.existsSync(candidateDest);
              if (occupiedByOther) {
                effectiveSourceRef = allocateSourceAssetRelativePath(
                  [...mergedAssetsById.values()],
                  asset.assetId,
                  asset.skillName,
                );
              }
            }
          }

          const effectiveAsset =
            effectiveSourceRef === asset.sourceRef
              ? asset
              : { ...asset, sourceRef: effectiveSourceRef };
          mergedAssetsById.set(asset.assetId, effectiveAsset);

          const destSrc = resolveSafeChildPath(targetDir, effectiveSourceRef);
          if (fs.existsSync(stagedSrc)) {
            fs.rmSync(destSrc, { recursive: true, force: true });
            copyDirectorySafeSync(stagedSrc, destSrc, { excludeNames: backupExclude });
          }

          const stagedSnapVersions = path.join(
            stagedManagedDir,
            "snapshots",
            asset.assetId,
            "versions",
          );
          if (fs.existsSync(stagedSnapVersions)) {
            const destSnapVersions = path.join(
              ctx.managedStore.getSnapshotAssetRoot(asset.assetId),
              "versions",
            );
            fs.rmSync(ctx.managedStore.getSnapshotAssetRoot(asset.assetId), {
              recursive: true,
              force: true,
            });
            copyDirectorySafeSync(stagedSnapVersions, destSnapVersions, {
              excludeNames: backupExclude,
            });
            // Verify every restored snapshot's treeSha256 and reconstruct `current` pointer
            const snapDirs = fs
              .readdirSync(destSnapVersions, { withFileTypes: true })
              .filter((d) => d.isDirectory())
              .map((d) => d.name);
            for (const snapId of snapDirs) {
              const meta = StableSnapshotSchema.parse(
                JSON.parse(
                  fs.readFileSync(
                    ctx.managedStore.getSnapshotMetaPath(asset.assetId, snapId as SnapshotId),
                    "utf8",
                  ),
                ),
              );
              const snapSkillDir = ctx.managedStore.getSnapshotVersionSkillDir(
                asset.assetId,
                snapId as SnapshotId,
                asset.skillName,
              );
              if (computeDirectoryTreeSha256(snapSkillDir) !== meta.treeSha256) {
                throw new StudioError(
                  "RECOVERY_MATERIAL_INVALID",
                  `恢复后快照目录摘要核验不匹配: ${asset.assetId}@${snapId}`,
                );
              }
            }
            if (asset.activeStableSnapshotId) {
              ctx.managedStore.switchSnapshotCurrentVersion(
                asset.assetId,
                asset.skillName,
                asset.activeStableSnapshotId,
              );
            }
          }
        } else {
          mergedAssetsById.set(asset.assetId, asset);
          const lock = stagedLocks.entries.find((l) => l.assetId === asset.assetId);
          if (lock) {
            mergedLocksByAssetId.set(asset.assetId, lock);
          }
          const stagedExtRevs = path.join(stagedManagedDir, "external", asset.assetId, "revisions");
          if (fs.existsSync(stagedExtRevs)) {
            const destExtRevs = path.join(
              ctx.managedStore.getExternalAssetRoot(asset.assetId),
              "revisions",
            );
            fs.rmSync(ctx.managedStore.getExternalAssetRoot(asset.assetId), {
              recursive: true,
              force: true,
            });
            copyDirectorySafeSync(stagedExtRevs, destExtRevs, { excludeNames: backupExclude });
            if (lock) {
              ctx.managedStore.switchExternalCurrentRevision(
                asset.assetId,
                asset.skillName,
                lock.lockedTreeSha256,
              );
            }
          }
        }
      }

      writeLibraryAssetsFile(targetDir, {
        schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
        defaultUpdatePolicy: existingAssetsFile.defaultUpdatePolicy,
        assets: [...mergedAssetsById.values()],
      });
      writeCollectionsLockFile(targetDir, {
        schemaVersion: SKILL_STUDIO_SCHEMA_VERSION,
        entries: [...mergedLocksByAssetId.values()],
      });

      const finalManifest = readLibraryManifest(targetDir);
      ctx.sqliteStore.registerLibrary({
        libraryId: finalManifest.libraryId,
        rootPath: targetDir,
        displayName: finalManifest.name,
        activate: true,
        isGitRepo: isGitRepositoryDir(targetDir),
        nowIso,
      });

      for (const meta of parsedPersonalMeta) {
        if (selectedSet.has(meta.assetId)) {
          ctx.sqliteStore.upsertPersonalMetadata({
            ...meta,
            libraryId: activeLibraryId,
          });
        }
      }
      for (const rev of parsedReviews) {
        if (selectedSet.has(rev.assetId)) {
          ctx.sqliteStore.upsertReviewRecord(rev);
        }
      }
      for (const binding of parsedBindings) {
        if (selectedSet.has(binding.workflowAssetId)) {
          ctx.sqliteStore.upsertWorkflowBinding({
            ...binding,
            libraryId: activeLibraryId,
          });
        }
      }

      ctx.sqliteStore.appendOperationLog({
        libraryId: activeLibraryId,
        operation: "backup:executeRestore",
        targetId: archivePath,
        status: "ok",
        summary: `从离线备份包恢复 ${assetsToRestore.length} 项资产至 "${targetDir}" (rebindHosts=${String(currentPlan.rebindHosts)})`,
        nowIso,
      });

      return assetsToRestore.map((a) => a.assetId);
    });

    const reboundHostInstallPaths: string[] = [];
    if (currentPlan.rebindHosts && currentPlan.previousEnablements.length > 0) {
      const allowedHostFilter =
        input.rebindTargets && input.rebindTargets.length > 0 ? new Set(input.rebindTargets) : null;

      for (const hint of currentPlan.previousEnablements) {
        if (allowedHostFilter && !allowedHostFilter.has(hint.hostId)) {
          continue;
        }
        if (hint.scope === "project" && (!hint.projectPath || !fs.existsSync(hint.projectPath))) {
          continue;
        }
        const enReq = {
          action: "enable" as const,
          assetId: hint.assetId as AssetId,
          targets: [hint.hostId],
          scope: hint.scope as StudioHostScope,
          ...(hint.scope === "project" && hint.projectPath ? { projectDir: hint.projectPath } : {}),
          mode: hint.mode,
        };
        const enPlan = planEnablement(ctx, enReq);
        if (enPlan.canExecute) {
          const enRes = executeEnablement(ctx, {
            ...enReq,
            planDigest: enPlan.planDigest,
            nowIso,
          });
          reboundHostInstallPaths.push(...enRes.changedInstallPaths);
        }
      }
    }

    return {
      restored: true,
      plan: currentPlan,
      restoredAssetIds,
      reboundHostInstallPaths,
    };
  } finally {
    staging.cleanup();
  }
}

export async function restoreFromLock(
  ctx: StudioEngineContext,
  input: { assetIds?: readonly AssetId[]; planDigest?: string; nowIso?: string } = {},
): Promise<ExecuteRestoreResult> {
  const plan = await planRestore(ctx, {
    fromLock: true,
    ...(input.assetIds ? { assetIds: input.assetIds } : {}),
  });
  return await executeRestore(ctx, {
    fromLock: true,
    ...(input.assetIds ? { assetIds: input.assetIds } : {}),
    planDigest: input.planDigest ?? plan.planDigest,
    ...(input.nowIso ? { nowIso: input.nowIso } : {}),
  });
}
