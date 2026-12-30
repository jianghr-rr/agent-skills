import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { StudioError } from "@skill-studio/shared";
import { assertSafeRelativePath, resolveSafeChildPath, writeFileAtomicSync } from "./fs-atomic.js";

const ZIP_LOCAL_FILE_HEADER_SIG = 0x04034b50;
const ZIP_CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_UTF8_FLAG = 0x0800;
const ZIP_ENCRYPTED_FLAG = 0x0001;
const ZIP_METHOD_STORE = 0;
const ZIP_METHOD_DEFLATE = 8;

export const DEFAULT_MAX_ZIP_ENTRIES = 2000;
export const DEFAULT_MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MiB

export interface ZipWriteEntryInput {
  readonly relativePath: string;
  readonly data: Buffer | string;
}

export interface ExtractedZipFileSummary {
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly crc32: number;
}

export interface SafeZipExtractOptions {
  readonly maxEntries?: number;
  readonly maxTotalUncompressedBytes?: number;
}

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.byteLength; i++) {
    const byte = buffer[i] ?? 0;
    const lookup = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = lookup ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function normalizeZipEntryPath(rawPath: string): string {
  if (rawPath.includes("\0")) {
    throw new StudioError("VALIDATION_FAILED", "压缩包路径安全拦截：文件名不得包含空字节");
  }
  const unified = rawPath.replace(/\\/g, "/").trim();
  if (
    unified.length === 0 ||
    unified.startsWith("/") ||
    /^[A-Za-z]:/.test(unified) ||
    unified.split("/").some((seg) => seg === ".." || seg === ".")
  ) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `压缩包路径安全拦截：禁止包含越界或绝对路径条目 "${rawPath}"`,
    );
  }
  const safeOsRel = assertSafeRelativePath(unified);
  return safeOsRel.split(path.sep).join("/");
}

/**
 * Create a deterministic standard PKZIP archive Buffer using pure Node.js `node:zlib`.
 */
export function createZipArchiveBuffer(entries: readonly ZipWriteEntryInput[]): Buffer {
  const normalized = entries
    .map((entry) => ({
      posixPath: normalizeZipEntryPath(entry.relativePath),
      rawData: Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8"),
    }))
    .sort((a, b) => (a.posixPath < b.posixPath ? -1 : a.posixPath > b.posixPath ? 1 : 0));

  const seen = new Set<string>();
  for (const item of normalized) {
    if (seen.has(item.posixPath)) {
      throw new StudioError(
        "VALIDATION_FAILED",
        `压缩包导出冲突：存在重复文件条目 "${item.posixPath}"`,
      );
    }
    seen.add(item.posixPath);
  }

  if (normalized.length > 0xffff) {
    throw new StudioError("VALIDATION_FAILED", "单个分享压缩包文件总数不得超过 65535 个");
  }

  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let localOffset = 0;

  // Deterministic DOS date/time: 2026-01-01 00:00:00
  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const item of normalized) {
    const nameBuf = Buffer.from(item.posixPath, "utf8");
    const uncompressedSize = item.rawData.byteLength;
    const crc = computeCrc32(item.rawData);
    const useDeflate = uncompressedSize > 0;
    const method = useDeflate ? ZIP_METHOD_DEFLATE : ZIP_METHOD_STORE;
    const compressedData = useDeflate
      ? zlib.deflateRawSync(item.rawData, { level: 6 })
      : item.rawData;
    const compressedSize = compressedData.byteLength;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(ZIP_LOCAL_FILE_HEADER_SIG, 0);
    localHeader.writeUInt16LE(20, 4); // version needed 2.0
    localHeader.writeUInt16LE(ZIP_UTF8_FLAG, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressedSize, 18);
    localHeader.writeUInt32LE(uncompressedSize, 22);
    localHeader.writeUInt16LE(nameBuf.byteLength, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localChunks.push(localHeader, nameBuf, compressedData);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(ZIP_CENTRAL_DIR_HEADER_SIG, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // Unix 2.0
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(ZIP_UTF8_FLAG, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressedSize, 20);
    centralHeader.writeUInt32LE(uncompressedSize, 24);
    centralHeader.writeUInt16LE(nameBuf.byteLength, 28);
    centralHeader.writeUInt16LE(0, 30); // extra
    centralHeader.writeUInt16LE(0, 32); // comment
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file 0644
    centralHeader.writeUInt32LE(localOffset, 42);

    centralChunks.push(centralHeader, nameBuf);
    localOffset += localHeader.byteLength + nameBuf.byteLength + compressedSize;
  }

  const centralDirBuffer = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(ZIP_EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(normalized.length, 8);
  eocd.writeUInt16LE(normalized.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.byteLength, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuffer, eocd]);
}

export function writeZipArchiveSync(
  outputZipPath: string,
  entries: readonly ZipWriteEntryInput[],
): Buffer {
  const zipBuffer = createZipArchiveBuffer(entries);
  writeFileAtomicSync(path.resolve(outputZipPath), zipBuffer);
  return zipBuffer;
}

function findEndOfCentralDirectoryOffset(buf: Buffer): number {
  if (buf.byteLength < 22) {
    throw new StudioError("VALIDATION_FAILED", "不是有效的 .zip 压缩包（文件体积过小或已损坏）");
  }
  const minOffset = Math.max(0, buf.byteLength - 22 - 0xffff);
  for (let offset = buf.byteLength - 22; offset >= minOffset; offset--) {
    if (buf.readUInt32LE(offset) === ZIP_EOCD_SIG) {
      const commentLen = buf.readUInt16LE(offset + 20);
      if (offset + 22 + commentLen === buf.byteLength) {
        return offset;
      }
    }
  }
  throw new StudioError("VALIDATION_FAILED", "无法识别该 .zip 压缩包结构（未找到目录结尾签名）");
}

/**
 * Safely inspect and extract a `.zip` archive into `destDir`, blocking Zip-Slip (`..` / absolute paths),
 * symlink entries, encrypted entries, and decompression bombs.
 */
export function extractZipArchiveSafeSync(
  zipFilePathOrBuffer: string | Buffer,
  destDir: string,
  options: SafeZipExtractOptions = {},
): ExtractedZipFileSummary[] {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ZIP_ENTRIES;
  const maxTotalBytes = options.maxTotalUncompressedBytes ?? DEFAULT_MAX_ZIP_UNCOMPRESSED_BYTES;

  const buf = Buffer.isBuffer(zipFilePathOrBuffer)
    ? zipFilePathOrBuffer
    : (() => {
        const resolved = path.resolve(zipFilePathOrBuffer);
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
          throw new StudioError("NOT_FOUND", `未找到待导入的 .zip 文件: "${resolved}"`);
        }
        return fs.readFileSync(resolved);
      })();

  const eocdOffset = findEndOfCentralDirectoryOffset(buf);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buf.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0xffff || centralDirOffset === 0xffffffff) {
    throw new StudioError("VALIDATION_FAILED", "暂不支持超大 Zip64 格式的技能压缩包");
  }
  if (totalEntries > maxEntries) {
    throw new StudioError(
      "VALIDATION_FAILED",
      `压缩包安全拦截：包含文件条目数 (${totalEntries}) 超过安全上限 (${maxEntries})`,
    );
  }
  if (centralDirOffset + centralDirSize > eocdOffset) {
    throw new StudioError("VALIDATION_FAILED", "压缩包目录索引已损坏，无法安全解压");
  }

  const resolvedDestDir = path.resolve(destDir);
  fs.mkdirSync(resolvedDestDir, { recursive: true });

  const extracted: ExtractedZipFileSummary[] = [];
  let cursor = centralDirOffset;
  let accumulatedBytes = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > eocdOffset || buf.readUInt32LE(cursor) !== ZIP_CENTRAL_DIR_HEADER_SIG) {
      throw new StudioError("VALIDATION_FAILED", "压缩包中央目录记录损坏，已停止导入");
    }

    const versionMadeBy = buf.readUInt16LE(cursor + 4);
    const flags = buf.readUInt16LE(cursor + 8);
    const method = buf.readUInt16LE(cursor + 10);
    const expectedCrc = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const expectedUncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const externalAttrs = buf.readUInt32LE(cursor + 38);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const recordEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (recordEnd > eocdOffset) {
      throw new StudioError("VALIDATION_FAILED", "压缩包文件名索引越界，已停止导入");
    }

    if ((flags & ZIP_ENCRYPTED_FLAG) !== 0) {
      throw new StudioError("VALIDATION_FAILED", "不支持导入加密的 .zip 压缩包");
    }

    const rawName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor = recordEnd;

    // Reject Unix symlink entries (S_IFLNK = 0o120000)
    const hostOs = (versionMadeBy >>> 8) & 0xff;
    if (hostOs === 3) {
      const unixFileType = (externalAttrs >>> 16) & 0o170000;
      if (unixFileType === 0o120000) {
        throw new StudioError(
          "VALIDATION_FAILED",
          `压缩包安全拦截：禁止导入符号链接条目 "${rawName}"`,
        );
      }
    }

    const trimmedTrailingSlash = rawName.endsWith("/") ? rawName.slice(0, -1) : rawName;
    if (trimmedTrailingSlash.length === 0) {
      continue;
    }

    // Validate safe path even on directory records so malicious directory names are caught
    const safePosixPath = normalizeZipEntryPath(trimmedTrailingSlash);
    if (rawName.endsWith("/")) {
      const dirTarget = resolveSafeChildPath(resolvedDestDir, safePosixPath);
      fs.mkdirSync(dirTarget, { recursive: true });
      continue;
    }

    if (accumulatedBytes + expectedUncompressedSize > maxTotalBytes) {
      throw new StudioError(
        "VALIDATION_FAILED",
        `压缩包安全拦截：解压总大小超过 ${Math.round(maxTotalBytes / (1024 * 1024))}MB 安全上限`,
      );
    }

    if (
      localHeaderOffset + 30 > centralDirOffset ||
      buf.readUInt32LE(localHeaderOffset) !== ZIP_LOCAL_FILE_HEADER_SIG
    ) {
      throw new StudioError("VALIDATION_FAILED", `压缩包本地文件头损坏: "${safePosixPath}"`);
    }

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > centralDirOffset) {
      throw new StudioError("VALIDATION_FAILED", `压缩包数据块越界: "${safePosixPath}"`);
    }

    const compressedSlice = buf.subarray(dataStart, dataEnd);
    const remainingBudget = maxTotalBytes - accumulatedBytes;
    let uncompressed: Buffer;

    if (method === ZIP_METHOD_STORE) {
      uncompressed = Buffer.from(compressedSlice);
    } else if (method === ZIP_METHOD_DEFLATE) {
      try {
        uncompressed = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: remainingBudget,
        });
      } catch (error) {
        throw new StudioError(
          "VALIDATION_FAILED",
          `压缩包文件解压失败或超出大小上限 ("${safePosixPath}"): ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error },
        );
      }
    } else {
      throw new StudioError(
        "VALIDATION_FAILED",
        `压缩包使用了不支持的压缩算法 (method=${method}): "${safePosixPath}"`,
      );
    }

    if (uncompressed.byteLength !== expectedUncompressedSize) {
      throw new StudioError("VALIDATION_FAILED", `压缩包文件大小校验不匹配: "${safePosixPath}"`);
    }

    const actualCrc = computeCrc32(uncompressed);
    if (actualCrc !== expectedCrc) {
      throw new StudioError(
        "VALIDATION_FAILED",
        `压缩包文件完整性 (CRC-32) 校验失败: "${safePosixPath}"`,
      );
    }

    accumulatedBytes += uncompressed.byteLength;
    const targetFilePath = resolveSafeChildPath(resolvedDestDir, safePosixPath);
    writeFileAtomicSync(targetFilePath, uncompressed);
    extracted.push({
      relativePath: safePosixPath,
      sizeBytes: uncompressed.byteLength,
      crc32: actualCrc,
    });
  }

  return extracted;
}
