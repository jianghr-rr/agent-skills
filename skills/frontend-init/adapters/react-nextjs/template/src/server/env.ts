/**
 * Server-only runtime environment boundary.
 * Client modules must never import from src/server/* (enforced by G02 check-boundaries).
 */
export function readRequiredServerEnv(key: string): string {
  if (typeof window !== "undefined") {
    throw new Error(`服务端环境变量 "${key}" 禁止在浏览器环境中读取`);
  }
  const value = process.env[key]?.trim();
  if (!value) {
    throw new Error(`缺少必填服务端环境变量: ${key}`);
  }
  return value;
}

export function getAppMetadata(): { name: string; version: string } {
  return {
    name: "__APP_NAME__",
    version: process.env.npm_package_version ?? "0.1.0",
  };
}
