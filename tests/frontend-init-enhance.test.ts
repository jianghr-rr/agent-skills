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
  inheritance: { lockfileConflict: boolean; formatting?: boolean };
  apps: Array<{
    app: string;
    framework: string;
    hasCtaJson: boolean;
    inherited: { formatting: boolean; ciWorkflow: boolean };
    findings: Array<{ id: string; status: string }>;
  }>;
}

interface EnhanceOut {
  ok: boolean;
  status: string;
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
});
