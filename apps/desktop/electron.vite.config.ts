import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

const DESKTOP_ROOT = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  main: {
    resolve: {
      alias: {
        "@skill-studio/shared": path.resolve(DESKTOP_ROOT, "../../packages/shared/src/index.ts"),
        "@skill-studio/engine": path.resolve(DESKTOP_ROOT, "../../packages/engine/src/index.ts"),
      },
    },
    build: {
      externalizeDeps: {
        exclude: ["@skill-studio/shared", "@skill-studio/engine", "zod", "yaml"],
      },
      rollupOptions: {
        external: ["electron", /^node:/],
      },
    },
  },
  preload: {
    resolve: {
      alias: {
        "@skill-studio/shared/ipc-channels": path.resolve(
          DESKTOP_ROOT,
          "../../packages/shared/src/ipc-channels.ts",
        ),
        "@skill-studio/shared": path.resolve(DESKTOP_ROOT, "../../packages/shared/src/index.ts"),
      },
    },
    build: {
      externalizeDeps: {
        exclude: ["@skill-studio/shared", "zod"],
      },
      rollupOptions: {
        external: ["electron"],
        output: {
          format: "cjs",
          entryFileNames: "[name].cjs",
        },
      },
    },
  },
  renderer: {
    root: path.resolve(DESKTOP_ROOT, "src/renderer"),
    resolve: {
      alias: {
        "@skill-studio/shared": path.resolve(DESKTOP_ROOT, "../../packages/shared/src/index.ts"),
      },
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(DESKTOP_ROOT, "src/renderer/index.html"),
        },
      },
    },
  },
});
