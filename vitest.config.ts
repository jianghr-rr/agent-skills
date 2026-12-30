import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@skill-studio/shared/ipc-channels": path.join(
        ROOT_DIR,
        "packages/shared/src/ipc-channels.ts",
      ),
      "@skill-studio/shared": path.join(ROOT_DIR, "packages/shared/src/index.ts"),
      "@skill-studio/engine": path.join(ROOT_DIR, "packages/engine/src/index.ts"),
      "@skill-studio/cli": path.join(ROOT_DIR, "packages/cli/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    passWithNoTests: false,
    testTimeout: 15_000,
  },
});
