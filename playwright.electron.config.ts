import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/studio-e2e",
  testMatch: "**/*.spec.ts",
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
});
