import { z } from "zod";

const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ULID_BODY_REGEX = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

export const ID_PREFIXES = ["lib", "ast", "src", "snap", "lck", "prs"] as const;
export type IdPrefix = (typeof ID_PREFIXES)[number];

export type LibraryId = `lib_${string}`;
export type AssetId = `ast_${string}`;
export type SourceId = `src_${string}`;
export type SnapshotId = `snap_${string}`;
export type LockEntryId = `lck_${string}`;
export type PresetId = `prs_${string}`;

export type PrefixedIdMap = {
  lib: LibraryId;
  ast: AssetId;
  src: SourceId;
  snap: SnapshotId;
  lck: LockEntryId;
  prs: PresetId;
};

let lastTimestampMs = -1;
let lastRandomChars: number[] = [];

function encodeTime48Bit(timestampMs: number): string {
  if (!Number.isInteger(timestampMs) || timestampMs < 0 || timestampMs > 0xffffffffffff) {
    throw new RangeError(`Invalid ULID timestamp: ${timestampMs}`);
  }
  let remaining = timestampMs;
  const chars = new Array<string>(10);
  for (let i = 9; i >= 0; i--) {
    const mod = remaining % 32;
    chars[i] = CROCKFORD_ALPHABET[mod] ?? "0";
    remaining = Math.floor(remaining / 32);
  }
  return chars.join("");
}

function randomBase32Values16(): number[] {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  // Pack 80 bits (10 bytes) into sixteen 5-bit values (0..31)
  const b0 = bytes[0] ?? 0;
  const b1 = bytes[1] ?? 0;
  const b2 = bytes[2] ?? 0;
  const b3 = bytes[3] ?? 0;
  const b4 = bytes[4] ?? 0;
  const b5 = bytes[5] ?? 0;
  const b6 = bytes[6] ?? 0;
  const b7 = bytes[7] ?? 0;
  const b8 = bytes[8] ?? 0;
  const b9 = bytes[9] ?? 0;

  return [
    (b0 >> 3) & 31,
    ((b0 & 7) << 2) | ((b1 >> 6) & 3),
    (b1 >> 1) & 31,
    ((b1 & 1) << 4) | ((b2 >> 4) & 15),
    ((b2 & 15) << 1) | ((b3 >> 7) & 1),
    (b3 >> 2) & 31,
    ((b3 & 3) << 3) | ((b4 >> 5) & 7),
    b4 & 31,
    (b5 >> 3) & 31,
    ((b5 & 7) << 2) | ((b6 >> 6) & 3),
    (b6 >> 1) & 31,
    ((b6 & 1) << 4) | ((b7 >> 4) & 15),
    ((b7 & 15) << 1) | ((b8 >> 7) & 1),
    (b8 >> 2) & 31,
    ((b8 & 3) << 3) | ((b9 >> 5) & 7),
    b9 & 31,
  ];
}

function incrementBase32Values(values: readonly number[]): number[] {
  const next = [...values];
  for (let i = next.length - 1; i >= 0; i--) {
    const current = next[i] ?? 0;
    if (current < 31) {
      next[i] = current + 1;
      return next;
    }
    next[i] = 0;
  }
  throw new Error("ULID monotonic randomness overflow within same millisecond");
}

export function generateUlid(nowMs = Date.now()): string {
  const timePart = encodeTime48Bit(nowMs);
  let randomValues: number[];
  if (nowMs === lastTimestampMs && lastRandomChars.length === 16) {
    randomValues = incrementBase32Values(lastRandomChars);
  } else {
    randomValues = randomBase32Values16();
    lastTimestampMs = nowMs;
  }
  lastRandomChars = randomValues;
  const randomPart = randomValues.map((idx) => CROCKFORD_ALPHABET[idx] ?? "0").join("");
  return `${timePart}${randomPart}`;
}

export function isValidUlid(value: string): boolean {
  return ULID_BODY_REGEX.test(value);
}

export function isValidPrefixedId<P extends IdPrefix>(
  prefix: P,
  value: string,
): value is PrefixedIdMap[P] {
  if (!value.startsWith(`${prefix}_`)) {
    return false;
  }
  return isValidUlid(value.slice(prefix.length + 1));
}

export function createPrefixedId<P extends IdPrefix>(prefix: P, nowMs?: number): PrefixedIdMap[P] {
  return `${prefix}_${generateUlid(nowMs)}` as PrefixedIdMap[P];
}

export function createLibraryId(nowMs?: number): LibraryId {
  return createPrefixedId("lib", nowMs);
}

export function createAssetId(nowMs?: number): AssetId {
  return createPrefixedId("ast", nowMs);
}

export function createSourceId(nowMs?: number): SourceId {
  return createPrefixedId("src", nowMs);
}

export function createSnapshotId(nowMs?: number): SnapshotId {
  return createPrefixedId("snap", nowMs);
}

export function createLockEntryId(nowMs?: number): LockEntryId {
  return createPrefixedId("lck", nowMs);
}

export function createPresetId(nowMs?: number): PresetId {
  return createPrefixedId("prs", nowMs);
}

function makePrefixedIdSchema<P extends IdPrefix>(prefix: P) {
  const pattern = new RegExp(`^${prefix}_[0-7][0-9A-HJKMNP-TV-Z]{25}$`);
  return z
    .string()
    .regex(pattern, `ID 必须符合 ${prefix}_<26位大写Crockford-Base32-ULID> 格式`)
    .transform((val) => val as PrefixedIdMap[P]);
}

export const LibraryIdSchema = makePrefixedIdSchema("lib");
export const AssetIdSchema = makePrefixedIdSchema("ast");
export const SourceIdSchema = makePrefixedIdSchema("src");
export const SnapshotIdSchema = makePrefixedIdSchema("snap");
export const LockEntryIdSchema = makePrefixedIdSchema("lck");
export const PresetIdSchema = makePrefixedIdSchema("prs");
