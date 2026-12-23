import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_ROOT = path.join(REPO_ROOT, "skills", "frontend-init");
const AUDIT_SCRIPT = path.join(SKILL_ROOT, "scripts", "audit.mjs");
const ENHANCE_SCRIPT = path.join(SKILL_ROOT, "scripts", "enhance.mjs");

function runJson<T>(scriptPath: string, args: string[]): { status: number; data: T } {
  const proc = spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: "utf8",
    shell: false,
  });
  const text = (proc.stdout || proc.stderr || "").trim();
  return { status: proc.status ?? 1, data: JSON.parse(text) as T };
}

function snapshotTree(rootDir: string): Record<string, string> {
  const result: Record<string, string> = {};
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = path.relative(rootDir, full).replaceAll(path.sep, "/");
        result[rel] = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
      }
    }
  }
  walk(rootDir);
  return result;
}

interface AuditOut {
  ok: boolean;
  selectionRequired: boolean;
  availableApps: string[];
  inheritance: {
    lockfileConflict: boolean;
    formatting?: boolean;
    rootPackageManager?: string | null;
    toolchains?: {
      formatters: string[];
      linters: string[];
      deadCode: string[];
      gitHooks: string[];
    };
  };
  apps: Array<{
    app: string;
    framework: string;
    preset: string;
    runtime: string;
    routerStyle: string | null;
    hasCtaJson: boolean;
    inherited: { formatting: boolean; lint: boolean; ciWorkflow: boolean };
    toolchains: {
      formatters: string[];
      linters: string[];
      deadCode: string[];
      gitHooks: string[];
    };
    diagnostics: Array<{
      code: string;
      severity: string;
      area: string;
      gate: string;
      file: string;
      symbol: string;
      message: string;
    }>;
    findings: Array<{ id: string; status: string; note?: string }>;
    gates: Record<string, { status: string }>;
  }>;
}

interface EnhanceOut {
  ok: boolean;
  status: string;
  modules?: string[];
  plannedFiles?: string[];
  changedFiles?: string[];
  addedScripts?: string[];
  conflicts?: Array<{ target: string; reason: string }>;
  runtimeStatus?: string;
  mergeGateStatus?: string;
}

interface CompareOut {
  ok: boolean;
  comparable: boolean;
  blocked?: boolean;
  added?: Array<{ symbol: string }>;
  legacy?: Array<{ symbol: string }>;
  fixed?: Array<{ symbol: string }>;
  expiredWaivers?: unknown[];
  nonExemptibleHits?: unknown[];
  budgetRegressed?: boolean;
}

describe("frontend-init (006 audit, enhance & fingerprint baseline diff)", () => {
  let tmpRoot = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fi-enhance-"));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function createMixedMonorepo(): string {
    const root = path.join(tmpRoot, "mono");
    fs.mkdirSync(path.join(root, "apps/vue-shop/src"), { recursive: true });
    fs.mkdirSync(path.join(root, "apps/react-admin/src"), { recursive: true });
    fs.mkdirSync(path.join(root, ".github/workflows"), { recursive: true });
    fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n", "utf8");
    fs.writeFileSync(path.join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");
    fs.writeFileSync(path.join(root, "biome.json"), "{}\n", "utf8");
    fs.writeFileSync(path.join(root, "tsconfig.base.json"), "{}\n", "utf8");
    fs.writeFileSync(path.join(root, ".github/workflows/ci.yml"), "name: CI\n", "utf8");
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "mono" }), "utf8");

    fs.writeFileSync(
      path.join(root, "apps/vue-shop/package.json"),
      JSON.stringify({
        name: "vue-shop",
        dependencies: { vue: "^3.5.0" },
        devDependencies: { vite: "^8.0.0", "vue-tsc": "^3.0.0" },
        scripts: { build: "vue-tsc && vite build" },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(root, "apps/vue-shop/src/App.vue"),
      "<template><div /></template>\n",
      "utf8",
    );

    fs.writeFileSync(
      path.join(root, "apps/react-admin/package.json"),
      JSON.stringify({
        name: "react-admin",
        dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
        devDependencies: { vite: "^8.0.0" },
        scripts: { test: "vitest run --passWithNoTests" },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(root, "apps/react-admin/src/App.tsx"),
      "export function App() { return null; }\n",
      "utf8",
    );

    return root;
  }

  it("audits mixed monorepo read-only without .cta.json, detects inheritance, and flags passWithNoTests", () => {
    const mono = createMixedMonorepo();
    const before = snapshotTree(mono);

    const res = runJson<AuditOut>(AUDIT_SCRIPT, [mono]);
    expect(res.status).toBe(0);
    expect(res.data.selectionRequired).toBe(true);
    expect(res.data.availableApps).toEqual(["apps/react-admin", "apps/vue-shop"]);

    const vue = res.data.apps.find((a) => a.app === "apps/vue-shop");
    const react = res.data.apps.find((a) => a.app === "apps/react-admin");
    expect(vue?.framework).toBe("vue");
    expect(vue?.hasCtaJson).toBe(false);
    expect(vue?.inherited.formatting).toBe(true);
    expect(vue?.inherited.ciWorkflow).toBe(true);
    expect(react?.framework).toBe("react");
    expect(react?.findings.find((f) => f.id === "W07")?.status).toBe("missing");

    expect(snapshotTree(mono)).toEqual(before);
  });

  it("requires explicit --app, enforces bidirectional isolation, supports idempotent rerun, and keeps honest statuses", () => {
    const mono = createMixedMonorepo();
    const beforeAll = snapshotTree(mono);

    // Ambiguous target refused with zero writes
    const ambiguous = runJson<EnhanceOut>(ENHANCE_SCRIPT, [mono]);
    expect(ambiguous.status).toBe(1);
    expect(ambiguous.data.status).toBe("selection-required");
    expect(snapshotTree(mono)).toEqual(beforeAll);

    // Enhance only Vue app
    const vueEnh = runJson<EnhanceOut>(ENHANCE_SCRIPT, [mono, "--app=apps/vue-shop"]);
    expect(vueEnh.status).toBe(0);
    expect(vueEnh.data.status).toBe("enhanced");
    expect(vueEnh.data.runtimeStatus).toBe("配置已补，运行待核实");
    expect(vueEnh.data.mergeGateStatus).toBe("强制合并检查未核实");

    const afterVue = snapshotTree(mono);
    for (const [rel, hash] of Object.entries(beforeAll)) {
      if (!rel.startsWith("apps/vue-shop/")) {
        expect(afterVue[rel]).toBe(hash);
      }
    }

    // Second run is a zero-change no-op
    const vueRerun = runJson<EnhanceOut>(ENHANCE_SCRIPT, [mono, "--app=apps/vue-shop"]);
    expect(vueRerun.status).toBe(0);
    expect(vueRerun.data.status).toBe("noop-up-to-date");
    expect(snapshotTree(mono)).toEqual(afterVue);

    // Enhance only React app leaves Vue app, root configs, and lockfile untouched
    const reactEnh = runJson<EnhanceOut>(ENHANCE_SCRIPT, [mono, "--app=apps/react-admin"]);
    expect(reactEnh.status).toBe(0);
    const afterReact = snapshotTree(mono);
    for (const [rel, hash] of Object.entries(afterVue)) {
      if (!rel.startsWith("apps/react-admin/")) {
        expect(afterReact[rel]).toBe(hash);
      }
    }
  });

  it("aborts entire enhance batch on script conflict or conflicting lockfiles with zero writes", () => {
    const appDir = path.join(tmpRoot, "conflict-app");
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(path.join(appDir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");
    fs.writeFileSync(
      path.join(appDir, "package.json"),
      JSON.stringify({
        name: "conflict-app",
        dependencies: { react: "^19.0.0" },
        scripts: { "check:boundaries": "node custom-boundary.mjs" },
      }),
      "utf8",
    );
    const before = snapshotTree(appDir);

    const scriptConflict = runJson<EnhanceOut>(ENHANCE_SCRIPT, [appDir]);
    expect(scriptConflict.status).toBe(1);
    expect(scriptConflict.data.status).toBe("conflict");
    expect(snapshotTree(appDir)).toEqual(before);

    // Add second lockfile -> read-only lockfile conflict
    fs.writeFileSync(path.join(appDir, "package-lock.json"), "{}\n", "utf8");
    const lockConflict = runJson<EnhanceOut>(ENHANCE_SCRIPT, [appDir]);
    expect(lockConflict.status).toBe(1);
    expect(lockConflict.data.status).toBe("read-only-conflict");
  });

  it("performs fingerprint baseline diffing and blocks new issues, non-comparable baselines, expired waivers, non-exemptibles, and budget regressions", () => {
    const basePath = path.join(tmpRoot, "baseline.json");
    const candPath = path.join(tmpRoot, "candidate.json");

    fs.writeFileSync(
      basePath,
      JSON.stringify({
        trusted: true,
        ruleVersion: "1.0.0",
        scope: "apps/web",
        metricMethod: "gzip-9",
        initialJsGzipBytes: 410_000,
        issues: [
          { rule: "G02", app: "apps/web", file: "src/shared/a.ts", symbol: "edge-A" },
          { rule: "G02", app: "apps/web", file: "src/shared/b.ts", symbol: "edge-B" },
        ],
      }),
      "utf8",
    );
    fs.writeFileSync(
      candPath,
      JSON.stringify({
        ruleVersion: "1.0.0",
        scope: "apps/web",
        metricMethod: "gzip-9",
        initialJsGzipBytes: 415_000,
        issues: [
          { rule: "G02", app: "apps/web", file: "src/shared/a.ts", symbol: "edge-A" },
          { rule: "G02", app: "apps/web", file: "src/shared/c.ts", symbol: "edge-C" },
        ],
      }),
      "utf8",
    );

    const diff = runJson<CompareOut>(AUDIT_SCRIPT, [
      "--compare",
      `--baseline=${basePath}`,
      `--candidate=${candPath}`,
    ]);
    expect(diff.status).toBe(1);
    expect(diff.data.comparable).toBe(true);
    expect(diff.data.blocked).toBe(true);
    expect(diff.data.legacy?.map((i) => i.symbol)).toEqual(["edge-A"]);
    expect(diff.data.added?.map((i) => i.symbol)).toEqual(["edge-C"]);
    expect(diff.data.fixed?.map((i) => i.symbol)).toEqual(["edge-B"]);
    expect(diff.data.budgetRegressed).toBe(true);

    // Non-comparable metric method
    fs.writeFileSync(
      candPath,
      JSON.stringify({
        ruleVersion: "1.0.0",
        scope: "apps/web",
        metricMethod: "brotli",
        issues: [],
      }),
      "utf8",
    );
    const badScope = runJson<CompareOut>(AUDIT_SCRIPT, [
      "--compare",
      `--baseline=${basePath}`,
      `--candidate=${candPath}`,
    ]);
    expect(badScope.status).toBe(1);
    expect(badScope.data.comparable).toBe(false);

    // Expired waiver & non-exemptible G05
    fs.writeFileSync(
      basePath,
      JSON.stringify({
        trusted: true,
        ruleVersion: "1.0.0",
        scope: "apps/web",
        metricMethod: "gzip-9",
        waivers: [
          {
            rule: "G06",
            app: "apps/web",
            file: "dist/app.js",
            symbol: "chunk",
            expiresAt: "2020-01-01T00:00:00Z",
          },
          {
            rule: "G05",
            app: "apps/web",
            file: "dist/app.js",
            symbol: "sentinel",
            expiresAt: "2099-01-01T00:00:00Z",
          },
        ],
        issues: [],
      }),
      "utf8",
    );
    fs.writeFileSync(
      candPath,
      JSON.stringify({
        ruleVersion: "1.0.0",
        scope: "apps/web",
        metricMethod: "gzip-9",
        issues: [{ rule: "G05", app: "apps/web", file: "dist/app.js", symbol: "sentinel" }],
      }),
      "utf8",
    );
    const blockedRes = runJson<CompareOut>(AUDIT_SCRIPT, [
      "--compare",
      `--baseline=${basePath}`,
      `--candidate=${candPath}`,
    ]);
    expect(blockedRes.status).toBe(1);
    expect(blockedRes.data.expiredWaivers?.length).toBe(1);
    expect(blockedRes.data.nonExemptibleHits?.length).toBe(1);
  });

  it("accurately audits Next.js, TanStack Start, Nuxt, legacy/modern toolchains, and 5 anti-patterns with zero writes and strict redaction", () => {
    const mono = path.join(tmpRoot, "modern-mono");
    fs.mkdirSync(path.join(mono, "apps/next-portal/src/app"), { recursive: true });
    fs.mkdirSync(path.join(mono, "apps/start-web/src"), { recursive: true });
    fs.mkdirSync(path.join(mono, "apps/nuxt-docs"), { recursive: true });
    fs.mkdirSync(path.join(mono, ".husky"), { recursive: true });
    fs.mkdirSync(path.join(mono, ".github/workflows"), { recursive: true });

    fs.writeFileSync(path.join(mono, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n", "utf8");
    fs.writeFileSync(path.join(mono, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");
    fs.writeFileSync(path.join(mono, ".prettierrc.js"), "module.exports = {};\n", "utf8");
    fs.writeFileSync(path.join(mono, "tsconfig.base.json"), "{}\n", "utf8");
    fs.writeFileSync(path.join(mono, ".github/workflows/ci.yml"), "name: CI\n", "utf8");
    fs.writeFileSync(
      path.join(mono, "package.json"),
      JSON.stringify({
        name: "modern-mono",
        packageManager: "pnpm@11.5.2",
        scripts: { test: 'echo "Error: no test specified" && exit 1' },
      }),
      "utf8",
    );

    // 1. Next.js App Router app with legacy .eslintrc.cjs + real anti-patterns
    fs.writeFileSync(
      path.join(mono, "apps/next-portal/package.json"),
      JSON.stringify({
        name: "next-portal",
        packageManager: "pnpm@7.11.0",
        dependencies: { next: "15.3.2", react: "^19.0.0", "react-dom": "^19.0.0", zod: "latest" },
        scripts: { dev: "next dev", build: "next build" },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(mono, "apps/next-portal/.eslintrc.cjs"),
      "module.exports = { root: true };\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(mono, "apps/next-portal/next.config.mjs"),
      [
        "const nextConfig = {",
        "  typescript: { ignoreBuildErrors: true },",
        "  eslint: { ignoreDuringBuilds: true },",
        "};",
        "export default nextConfig;",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(mono, "apps/next-portal/.env.example"),
      "NEXT_PUBLIC_API_SECRET=super-secret-value-never-print\nDATABASE_URL=postgres://placeholder\n",
      "utf8",
    );

    // 2. TanStack Start app with modern Rust toolchain (Oxlint + Oxfmt + Knip + Lefthook) and commented-out next config check N/A
    fs.writeFileSync(
      path.join(mono, "apps/start-web/package.json"),
      JSON.stringify({
        name: "start-web",
        dependencies: {
          react: "^19.0.0",
          "react-dom": "^19.0.0",
          "@tanstack/react-start": "^1.168.0",
        },
        devDependencies: { vite: "^8.0.0", oxlint: "^1.0.0", oxfmt: "^1.0.0", knip: "^5.0.0" },
        scripts: { dev: "vite dev", build: "vite build", test: "vitest run" },
      }),
      "utf8",
    );
    fs.writeFileSync(path.join(mono, "apps/start-web/lefthook.yml"), "pre-commit:\n", "utf8");

    // 3. Nuxt app (Vue web) + shared library packages that must NOT be misclassified as frontend apps
    fs.mkdirSync(path.join(mono, "packages/eslint-config-bases"), { recursive: true });
    fs.mkdirSync(path.join(mono, "packages/ts-utils"), { recursive: true });
    fs.writeFileSync(
      path.join(mono, "packages/eslint-config-bases/package.json"),
      JSON.stringify({ name: "@org/eslint-config-bases", devDependencies: { react: "^19.0.0" } }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(mono, "packages/ts-utils/package.json"),
      JSON.stringify({ name: "@org/ts-utils", devDependencies: { vite: "^8.0.0" } }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(mono, "apps/nuxt-docs/package.json"),
      JSON.stringify({
        name: "nuxt-docs",
        dependencies: { vue: "^3.5.0", nuxt: "^3.16.0" },
        devDependencies: { "vue-tsc": "^3.0.0" },
        scripts: { build: "nuxt build", test: "vitest run" },
      }),
      "utf8",
    );

    const before = snapshotTree(mono);
    const res = runJson<AuditOut>(AUDIT_SCRIPT, [mono]);
    expect(res.status).toBe(0);
    expect(snapshotTree(mono)).toEqual(before);
    expect(res.data.availableApps).toEqual([
      "apps/next-portal",
      "apps/nuxt-docs",
      "apps/start-web",
    ]);

    const nextApp = res.data.apps.find((a) => a.app === "apps/next-portal");
    const startApp = res.data.apps.find((a) => a.app === "apps/start-web");
    const nuxtApp = res.data.apps.find((a) => a.app === "apps/nuxt-docs");

    expect(nextApp?.framework).toBe("react");
    expect(nextApp?.preset).toBe("web");
    expect(nextApp?.runtime).toBe("nextjs");
    expect(nextApp?.routerStyle).toBe("app-router");
    expect(nextApp?.inherited.formatting).toBe(true);
    expect(nextApp?.inherited.lint).toBe(true);
    expect(nextApp?.toolchains.formatters).toContain("prettier");
    expect(nextApp?.toolchains.linters).toContain("eslint");
    expect(nextApp?.toolchains.gitHooks).toContain("husky");

    const nextCodes = new Set(nextApp?.diagnostics.map((d) => d.code));
    expect(nextCodes.has("NEXT_IGNORE_BUILD_ERRORS")).toBe(true);
    expect(nextCodes.has("NEXT_IGNORE_ESLINT_DURING_BUILDS")).toBe(true);
    expect(nextCodes.has("SUBPACKAGE_PACKAGE_MANAGER_DRIFT")).toBe(true);
    expect(nextCodes.has("FLOATING_LATEST_DEPENDENCY")).toBe(true);
    expect(nextCodes.has("PLACEHOLDER_TEST_SCRIPT")).toBe(true);
    expect(nextCodes.has("ENV_PUBLIC_SECRET_KEY")).toBe(true);
    expect(nextApp?.findings.find((f) => f.id === "W01")?.status).toBe("conflict");
    expect(nextApp?.findings.find((f) => f.id === "W06")?.status).toBe("conflict");
    expect(nextApp?.findings.find((f) => f.id === "W07")?.status).toBe("conflict");
    expect(nextApp?.gates.G03?.status).toBe("conflict");
    expect(nextApp?.gates.G04?.status).toBe("missing");
    expect(nextApp?.gates.G05?.status).toBe("conflict");
    // Secret value after '=' must NEVER leak into audit output
    expect(JSON.stringify(res.data)).not.toContain("super-secret-value-never-print");

    expect(startApp?.preset).toBe("web");
    expect(startApp?.runtime).toBe("tanstack-start");
    expect(startApp?.toolchains.linters).toContain("oxlint");
    expect(startApp?.toolchains.formatters).toContain("oxfmt");
    expect(startApp?.toolchains.deadCode).toContain("knip");
    expect(startApp?.toolchains.gitHooks).toContain("lefthook");
    expect(startApp?.diagnostics.some((d) => d.code === "ENV_EXAMPLE_MISSING")).toBe(true);
    expect(startApp?.findings.find((f) => f.id === "W06")?.status).toBe("unverified");

    expect(nuxtApp?.framework).toBe("vue");
    expect(nuxtApp?.preset).toBe("web");
    expect(nuxtApp?.runtime).toBe("nuxt");

    // 4. Verify commented-out ignoreBuildErrors does NOT false-positive
    const commentApp = path.join(tmpRoot, "comment-only-next");
    fs.mkdirSync(path.join(commentApp, "app"), { recursive: true });
    fs.writeFileSync(path.join(commentApp, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");
    fs.writeFileSync(path.join(commentApp, "tsconfig.json"), "{}\n", "utf8");
    fs.writeFileSync(path.join(commentApp, "biome.json"), "{}\n", "utf8");
    fs.writeFileSync(
      path.join(commentApp, "package.json"),
      JSON.stringify({
        name: "comment-only-next",
        dependencies: { next: "15.3.2", react: "^19.0.0" },
        scripts: { build: "next build", test: "vitest run" },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(commentApp, "next.config.mjs"),
      [
        "export default {",
        "  // typescript: { ignoreBuildErrors: true },",
        "  /* eslint: { ignoreDuringBuilds: true }, */",
        "  output: 'standalone',",
        "};",
      ].join("\n"),
      "utf8",
    );
    const commentAudit = runJson<AuditOut>(AUDIT_SCRIPT, [commentApp]);
    expect(commentAudit.status).toBe(0);
    expect(commentAudit.data.apps[0]?.diagnostics.map((d) => d.code)).not.toContain(
      "NEXT_IGNORE_BUILD_ERRORS",
    );
    expect(commentAudit.data.apps[0]?.diagnostics.map((d) => d.code)).not.toContain(
      "NEXT_IGNORE_ESLINT_DURING_BUILDS",
    );
    expect(commentAudit.data.apps[0]?.findings.find((f) => f.id === "W06")?.status).toBe(
      "unverified",
    );

    // 5. Runtime-aware enhance writes precise check:dist for Next.js and TanStack Start with cross-app isolation
    const nextEnh = runJson<EnhanceOut>(ENHANCE_SCRIPT, [mono, "--app=apps/next-portal"]);
    expect(nextEnh.status).toBe(0);
    expect(nextEnh.data.status).toBe("enhanced");
    const nextPkgAfter = JSON.parse(
      fs.readFileSync(path.join(mono, "apps/next-portal/package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(nextPkgAfter.scripts["check:dist"]).toBe(
      "node scripts/check-dist.mjs --dist-dir=.next/static --ssr-client",
    );
    // Idempotent rerun
    const nextRerun = runJson<EnhanceOut>(ENHANCE_SCRIPT, [mono, "--app=apps/next-portal"]);
    expect(nextRerun.status).toBe(0);
    expect(nextRerun.data.status).toBe("noop-up-to-date");

    // Adjacent start-web still untouched before enhancing it
    const afterNextEnh = snapshotTree(mono);
    for (const [rel, hash] of Object.entries(before)) {
      if (!rel.startsWith("apps/next-portal/")) {
        expect(afterNextEnh[rel]).toBe(hash);
      }
    }

    const startEnh = runJson<EnhanceOut>(ENHANCE_SCRIPT, [mono, "--app=apps/start-web"]);
    expect(startEnh.status).toBe(0);
    const startPkgAfter = JSON.parse(
      fs.readFileSync(path.join(mono, "apps/start-web/package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(startPkgAfter.scripts["check:dist"]).toBe(
      "node scripts/check-dist.mjs --dist-dir=dist/client --ssr-client",
    );
  });

  it("supports modular enhance (--modules=agents,ci,hooks,env) with single-app isolation, idempotence, and invalid module rejection", () => {
    const mono = createMixedMonorepo();
    const beforeAll = snapshotTree(mono);

    // 1. Invalid module name fails with zero writes
    const invalidMod = runJson<EnhanceOut>(ENHANCE_SCRIPT, [
      mono,
      "--app=apps/vue-shop",
      "--modules=agents,unknown-mod",
    ]);
    expect(invalidMod.status).toBe(1);
    expect(invalidMod.data.status).toBe("invalid-module");
    expect(snapshotTree(mono)).toEqual(beforeAll);

    // 2. Dry-run preview for optional modules only (without touching package.json core scripts)
    const dry = runJson<EnhanceOut>(ENHANCE_SCRIPT, [
      mono,
      "--app=apps/vue-shop",
      "--modules=agents,ci,hooks,env",
      "--dry-run",
    ]);
    expect(dry.status).toBe(0);
    expect(dry.data.status).toBe("dry-run");
    expect(dry.data.plannedFiles).toEqual([
      "AGENTS.md",
      "engineering/ci-workflow.yml",
      "lefthook.yml",
      ".env.example",
      "src/shared/env.ts",
    ]);
    expect(snapshotTree(mono)).toEqual(beforeAll);

    // 3. Apply modules in multi-app monorepo -> strictly scoped inside apps/vue-shop/
    const applied = runJson<EnhanceOut>(ENHANCE_SCRIPT, [
      mono,
      "--app=apps/vue-shop",
      "--modules=agents,ci,hooks,env",
    ]);
    expect(applied.status).toBe(0);
    expect(applied.data.status).toBe("enhanced");
    expect(fs.existsSync(path.join(mono, "apps/vue-shop/AGENTS.md"))).toBe(true);
    expect(fs.existsSync(path.join(mono, "apps/vue-shop/engineering/ci-workflow.yml"))).toBe(true);
    expect(fs.existsSync(path.join(mono, "apps/vue-shop/lefthook.yml"))).toBe(true);
    expect(fs.existsSync(path.join(mono, "apps/vue-shop/.env.example"))).toBe(true);
    expect(fs.existsSync(path.join(mono, "apps/vue-shop/src/shared/env.ts"))).toBe(true);

    const afterApply = snapshotTree(mono);
    for (const [rel, hash] of Object.entries(beforeAll)) {
      if (!rel.startsWith("apps/vue-shop/")) {
        expect(afterApply[rel]).toBe(hash);
      }
    }

    // 4. Second run is noop-up-to-date
    const rerun = runJson<EnhanceOut>(ENHANCE_SCRIPT, [
      mono,
      "--app=apps/vue-shop",
      "--modules=agents,ci,hooks,env",
    ]);
    expect(rerun.status).toBe(0);
    expect(rerun.data.status).toBe("noop-up-to-date");
    expect(snapshotTree(mono)).toEqual(afterApply);

    // 5. Single-app repo writes CI to .github/workflows/frontend-quality.yml
    const single = path.join(tmpRoot, "single-react");
    fs.mkdirSync(path.join(single, "src"), { recursive: true });
    fs.writeFileSync(path.join(single, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");
    fs.writeFileSync(
      path.join(single, "package.json"),
      JSON.stringify({ name: "single-react", dependencies: { react: "^19.0.0" } }),
      "utf8",
    );
    const singleCi = runJson<EnhanceOut>(ENHANCE_SCRIPT, [single, "--modules=ci"]);
    expect(singleCi.status).toBe(0);
    expect(fs.existsSync(path.join(single, ".github/workflows/frontend-quality.yml"))).toBe(true);
  });
});
