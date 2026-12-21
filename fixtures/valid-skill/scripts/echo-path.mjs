import path from "node:path";

export function normalizeDisplayPath(inputPath) {
  return path.posix.normalize(inputPath.replaceAll("\\", "/"));
}
