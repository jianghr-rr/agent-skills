/**
 * Zero-dependency public environment contract reader.
 * Client code may ONLY read explicitly public-prefixed keys.
 */
const PUBLIC_PREFIXES = ["NEXT_PUBLIC_", "VITE_", "NUXT_PUBLIC_", "PUBLIC_"] as const;

export function readPublicEnv(
  key: string,
  source: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
  fallback?: string,
): string {
  const isPublicKey = PUBLIC_PREFIXES.some((prefix) => key.startsWith(prefix));
  if (!isPublicKey) {
    throw new Error(`客户端禁止读取非公开环境变量键: ${key}`);
  }
  const value = source[key]?.trim();
  if (value) return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`缺少必填公开环境变量: ${key}`);
}
