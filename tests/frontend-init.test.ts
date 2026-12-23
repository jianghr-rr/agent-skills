import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_ROOT = path.join(REPO_ROOT, "skills", "frontend-init");
const PLAN_SCRIPT = path.join(SKILL_ROOT, "scripts", "plan.mjs");
const CREATE_SCRIPT = path.join(SKILL_ROOT, "scripts", "create.mjs");
const BOUNDARIES_SCRIPT = path.join(
  SKILL_ROOT,
  "assets",
  "shared",
  "scripts",
  "check-boundaries.mjs",
);
const DIST_SCRIPT = path.join(SKILL_ROOT, "assets", "shared", "scripts", "check-dist.mjs");
const REHEARSE_SCRIPT = path.join(
  SKILL_ROOT,
  "assets",
  "shared",
  "scripts",
  "release-rehearse.mjs",
);

function runJson<T>(scriptPath: string, args: string[]): { status: number; data: T } {
  const proc = spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: "utf8",
    shell: false,
  });
  const text = (proc.stdout || proc.stderr || "").trim();
  const data = JSON.parse(text) as T;
  return { status: proc.status ?? 1, data };
}

interface PlanOut {
  ok: boolean;
  errors: Array<{ code: string; message: string }>;
  request?: {
    name: string;
    framework: string;
    preset: string;
    adapter?: string;
    workspace?: boolean;
  };
  workspace?: {
    enabled: boolean;
    workspaceRoot: string | null;
    rootPackageManager: string | null;
    usedPorts: number[];
    allocatedPort: number | null;
  };
  adapter?: { id: string; runtime?: string } | null;
  alternativeAdapters?: string[];
  upstreamArgs?: string[];
}

interface CreateOut {
  ok: boolean;
  status: string;
  baseline?: Record<string, string>;
  workspace?: { enabled: boolean; allocatedPort: number | null };
  nextSteps?: string[];
  errors?: Array<{ code: string; message: string }>;
}

interface BoundaryOut {
  ok: boolean;
  checkedFiles: number;
  violations: Array<{ rule: string; chain: string; message: string }>;
}

interface DistOut {
  ok: boolean;
  mode?: string;
  errors: string[];
  initialJsGzipBytes?: number;
  routes?: Array<{ id: string; initialJsGzipBytes: number; maxChunkGzipBytes: number }>;
  baselineWritten?: boolean;
  artifactDigest: string | null;
}

interface RehearseOut {
  ok: boolean;
  failedStage?: string;
  finalDigest?: string;
}

describe("frontend-init (005 create & portable gates via real Node CLI)", () => {
  let tmpRoot = "";

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fi-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("rejects missing framework, invalid name, path traversal, symlink target, non-empty dir, and vue+web", () => {
    const missingFw = runJson<PlanOut>(PLAN_SCRIPT, ["--name=atlas", `--allowed-root=${tmpRoot}`]);
    expect(missingFw.status).toBe(1);
    expect(missingFw.data.errors.some((e) => e.code === "MISSING_FRAMEWORK")).toBe(true);

    const vueWeb = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=atlas",
      "--framework=vue",
      "--preset=web",
      `--allowed-root=${tmpRoot}`,
    ]);
    expect(vueWeb.status).toBe(1);
    expect(vueWeb.data.errors.some((e) => e.code === "UNSUPPORTED_COMBINATION")).toBe(true);
    expect(fs.existsSync(path.join(tmpRoot, "atlas"))).toBe(false);

    const traversal = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=../escape",
      "--framework=react",
      `--allowed-root=${tmpRoot}`,
    ]);
    expect(traversal.status).toBe(1);

    const nonEmptyDir = path.join(tmpRoot, "existing-app");
    fs.mkdirSync(nonEmptyDir, { recursive: true });
    fs.writeFileSync(path.join(nonEmptyDir, "README.md"), "keep me", "utf8");
    const nonEmptyPlan = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=existing-app",
      "--framework=react",
      `--allowed-root=${tmpRoot}`,
    ]);
    expect(nonEmptyPlan.status).toBe(1);
    expect(nonEmptyPlan.data.errors.some((e) => e.code === "TARGET_NON_EMPTY")).toBe(true);

    const realOutside = path.join(tmpRoot, "outside");
    fs.mkdirSync(realOutside, { recursive: true });
    fs.symlinkSync(realOutside, path.join(tmpRoot, "sym-app"), "dir");
    const symlinkPlan = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=sym-app",
      "--framework=vue",
      `--allowed-root=${tmpRoot}`,
    ]);
    expect(symlinkPlan.status).toBe(1);
    expect(symlinkPlan.data.errors.some((e) => e.code === "TARGET_SYMLINK_FORBIDDEN")).toBe(true);
  });

  it("creates isolated react-vite and vue-vite overlays with idempotent rerun, dry-run, and lock protection", () => {
    const dry = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=dry-app",
      "--framework=react",
      `--allowed-root=${tmpRoot}`,
      "--dry-run",
    ]);
    expect(dry.status).toBe(0);
    expect(dry.data.status).toBe("dry-run");
    expect(fs.existsSync(path.join(tmpRoot, "dry-app"))).toBe(false);

    const lockPath = path.join(tmpRoot, ".locked-app.frontend-init.lock");
    fs.writeFileSync(lockPath, "99999\n", "utf8");
    const locked = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=locked-app",
      "--framework=react",
      `--allowed-root=${tmpRoot}`,
      "--skip-upstream",
    ]);
    expect(locked.status).toBe(1);
    expect(locked.data.status).toBe("conflict");
    fs.unlinkSync(lockPath);

    const reactRes = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=atlas-react",
      "--framework=react",
      `--allowed-root=${tmpRoot}`,
      "--skip-upstream",
    ]);
    expect(reactRes.status).toBe(0);
    expect(reactRes.data.status).toBe("generated");
    expect(reactRes.data.baseline?.W01).toBe("unverified");

    const reactDir = path.join(tmpRoot, "atlas-react");
    expect(fs.existsSync(path.join(reactDir, "src/App.tsx"))).toBe(true);
    expect(fs.existsSync(path.join(reactDir, "src/app/ErrorBoundary.tsx"))).toBe(true);
    expect(fs.existsSync(path.join(reactDir, "src/shared/observability.ts"))).toBe(true);
    expect(fs.existsSync(path.join(reactDir, "src/pages/HomePage.tsx"))).toBe(true);
    expect(fs.existsSync(path.join(reactDir, "scripts/check-boundaries.mjs"))).toBe(true);
    expect(fs.readFileSync(path.join(reactDir, "src/app/theme.ts"), "utf8")).toContain(
      "atlas-react:theme",
    );

    const reactRerun = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=atlas-react",
      "--framework=react",
      `--allowed-root=${tmpRoot}`,
      "--skip-upstream",
    ]);
    expect(reactRerun.status).toBe(0);
    expect(reactRerun.data.status).toBe("noop-identical");

    fs.writeFileSync(path.join(reactDir, "src/pages/HomePage.tsx"), "// user edit\n", "utf8");
    const reactConflict = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=atlas-react",
      "--framework=react",
      `--allowed-root=${tmpRoot}`,
      "--skip-upstream",
    ]);
    expect(reactConflict.status).toBe(1);
    expect(reactConflict.data.status).toBe("conflict");
    expect(fs.readFileSync(path.join(reactDir, "src/pages/HomePage.tsx"), "utf8")).toBe(
      "// user edit\n",
    );

    const vueRes = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=atlas-vue",
      "--framework=vue",
      `--allowed-root=${tmpRoot}`,
      "--skip-upstream",
    ]);
    expect(vueRes.status).toBe(0);
    const vueDir = path.join(tmpRoot, "atlas-vue");
    expect(fs.existsSync(path.join(vueDir, "src/App.vue"))).toBe(true);
    expect(fs.existsSync(path.join(vueDir, "src/pages/HomePage.vue"))).toBe(true);
    expect(fs.existsSync(path.join(vueDir, "src/features/sample/SampleCard.vue"))).toBe(true);

    // Run the DELIVERED boundary checker inside each generated project (detached from Skill!)
    expect(
      runJson<BoundaryOut>(path.join(reactDir, "scripts/check-boundaries.mjs"), [
        reactDir,
        "--json",
      ]).data.ok,
    ).toBe(true);
    expect(
      runJson<BoundaryOut>(path.join(vueDir, "scripts/check-boundaries.mjs"), [vueDir, "--json"])
        .data.ok,
    ).toBe(true);
  });

  it("enforces G02 layer direction, alias resolution, cross-feature isolation, server boundary, cycles, and Vue SFCs", () => {
    const appDir = path.join(tmpRoot, "boundary-app");
    fs.mkdirSync(path.join(appDir, "src/shared"), { recursive: true });
    fs.mkdirSync(path.join(appDir, "src/features/orders/internal"), { recursive: true });
    fs.mkdirSync(path.join(appDir, "src/features/cart"), { recursive: true });
    fs.mkdirSync(path.join(appDir, "src/pages"), { recursive: true });
    fs.mkdirSync(path.join(appDir, "src/server"), { recursive: true });
    fs.writeFileSync(
      path.join(appDir, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { paths: { "@/*": ["src/*"] } } }),
      "utf8",
    );

    fs.writeFileSync(
      path.join(appDir, "src/features/orders/internal/tax.ts"),
      "export const tax = 1;\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(appDir, "src/features/orders/index.ts"),
      'export { tax } from "./internal/tax";\n',
      "utf8",
    );
    fs.writeFileSync(path.join(appDir, "src/server/db.ts"), "export const secret = 1;\n", "utf8");
    fs.writeFileSync(
      path.join(appDir, "src/shared/price.ts"),
      'import { tax } from "@/features/orders/internal/tax";\nexport const p = tax;\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(appDir, "src/features/cart/index.ts"),
      'import { tax } from "../orders/internal/tax";\nexport const c = tax;\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(appDir, "src/pages/Bad.vue"),
      '<script setup lang="ts">\nimport { secret } from "../server/db";\nvoid secret;\n</script>\n<template><div /></template>\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(appDir, "src/shared/a.ts"),
      'import { b } from "./b";\nexport const a = () => b;\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(appDir, "src/shared/b.ts"),
      'import { a } from "./a";\nexport const b = () => a;\n',
      "utf8",
    );

    const res = runJson<BoundaryOut>(BOUNDARIES_SCRIPT, [appDir, "--json"]);
    expect(res.status).toBe(1);
    const rules = new Set(res.data.violations.map((v) => v.rule));
    expect(rules.has("G02-layer-direction")).toBe(true);
    expect(rules.has("G02-cross-feature-deep-import")).toBe(true);
    expect(rules.has("G02-client-to-server")).toBe(true);
    expect(rules.has("G02-runtime-cycle")).toBe(true);
  });

  it("enforces G06 dist budget, blocks public source maps and secret sentinels, and writes SHA-256 manifest", () => {
    const appDir = path.join(tmpRoot, "dist-app");
    fs.mkdirSync(path.join(appDir, "dist/assets"), { recursive: true });
    fs.writeFileSync(
      path.join(appDir, "dist/index.html"),
      '<link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/app.js"></script>',
      "utf8",
    );
    fs.writeFileSync(path.join(appDir, "dist/assets/app.js"), "console.info('ok');\n", "utf8");
    fs.writeFileSync(path.join(appDir, "dist/assets/app.css"), "body{margin:0}\n", "utf8");

    const clean = runJson<DistOut>(DIST_SCRIPT, [
      appDir,
      "--sentinels=TOP_SECRET_SENTINEL_XYZ",
      "--json",
    ]);
    expect(clean.status).toBe(0);
    expect(clean.data.ok).toBe(true);
    expect(clean.data.artifactDigest).toBeTruthy();
    expect(fs.existsSync(path.join(appDir, "release-manifest.json"))).toBe(true);

    fs.writeFileSync(path.join(appDir, "dist/assets/app.js.map"), "{}", "utf8");
    const bigRandom = crypto.randomBytes(270_000).toString("base64");
    fs.writeFileSync(
      path.join(appDir, "dist/assets/app.js"),
      `const x = "TOP_SECRET_SENTINEL_XYZ";\n/*${bigRandom}*/`,
      "utf8",
    );

    const bad = runJson<DistOut>(DIST_SCRIPT, [
      appDir,
      "--sentinels=TOP_SECRET_SENTINEL_XYZ",
      "--json",
    ]);
    expect(bad.status).toBe(1);
    expect(bad.data.errors.some((e) => e.includes("调试映射"))).toBe(true);
    expect(bad.data.errors.some((e) => e.includes("敏感哨兵"))).toBe(true);
    expect(bad.data.errors.some((e) => e.includes("JS gzip 超预算"))).toBe(true);
  });

  it("performs G08-G10 local A->B->A rollback rehearsal and blocks tampered artifacts before switch", () => {
    const dirA = path.join(tmpRoot, "release-a");
    const dirB = path.join(tmpRoot, "release-b");
    const active = path.join(tmpRoot, "active");
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    fs.writeFileSync(path.join(dirA, "index.html"), "<h1>A</h1>", "utf8");
    fs.writeFileSync(path.join(dirB, "index.html"), "<h1>B</h1>", "utf8");

    const okRes = runJson<RehearseOut>(REHEARSE_SCRIPT, [
      `--artifact-a=${dirA}`,
      `--artifact-b=${dirB}`,
      `--active=${active}`,
    ]);
    expect(okRes.status).toBe(0);
    expect(okRes.data.ok).toBe(true);
    const digestA = okRes.data.finalDigest;
    expect(fs.realpathSync(active)).toBe(fs.realpathSync(dirA));

    const manifestB = runJson<RehearseOut>(REHEARSE_SCRIPT, [
      `--artifact-a=${dirA}`,
      `--artifact-b=${dirB}`,
      `--active=${active}`,
      `--digest-a=${digestA}`,
    ]);
    expect(manifestB.status).toBe(0);

    // Record clean B digest first via check-dist helper? Here we pass an explicit stale digest B
    const tamperedRes = runJson<RehearseOut>(REHEARSE_SCRIPT, [
      `--artifact-a=${dirA}`,
      `--artifact-b=${dirB}`,
      `--active=${active}`,
      `--digest-a=${digestA}`,
      "--digest-b=0000000000000000000000000000000000000000000000000000000000000000",
    ]);
    expect(tamperedRes.status).toBe(1);
    expect(tamperedRes.data.failedStage).toBe("G08-verify-B");
    expect(fs.realpathSync(active)).toBe(fs.realpathSync(dirA));
  });

  it("supports G06 --ssr-client mode without index.html and still blocks public maps", () => {
    const ssrDir = path.join(tmpRoot, "ssr-app");
    fs.mkdirSync(path.join(ssrDir, "dist/client/assets"), { recursive: true });
    fs.writeFileSync(path.join(ssrDir, "dist/client/assets/index.js"), "console.info('ssr');\n");
    fs.writeFileSync(path.join(ssrDir, "dist/client/assets/styles.css"), "body{}\n");

    const okRes = runJson<DistOut>(DIST_SCRIPT, [
      ssrDir,
      "--dist-dir=dist/client",
      "--ssr-client",
      "--json",
    ]);
    expect(okRes.status).toBe(0);
    expect(okRes.data.ok).toBe(true);
    expect(okRes.data.artifactDigest).toBeTruthy();

    fs.writeFileSync(path.join(ssrDir, "dist/client/assets/index.js.map"), "{}");
    const badRes = runJson<DistOut>(DIST_SCRIPT, [
      ssrDir,
      "--dist-dir=dist/client",
      "--ssr-client",
      "--json",
    ]);
    expect(badRes.status).toBe(1);
    expect(badRes.data.errors.some((e) => e.includes("调试映射"))).toBe(true);
  });

  it("supports react-nextjs adapter via --adapter, enforces mismatch rejection, keeps react+web default compat, and passes detached G02/G06 checks", () => {
    // 1. Default react + web stays react-start (backward compatible) and advertises react-nextjs
    const defaultWebPlan = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=portal-start",
      "--framework=react",
      "--preset=web",
      `--allowed-root=${tmpRoot}`,
    ]);
    expect(defaultWebPlan.status).toBe(0);
    expect(defaultWebPlan.data.adapter?.id).toBe("react-start");
    expect(defaultWebPlan.data.alternativeAdapters).toEqual(["react-nextjs"]);

    // 2. Explicit --adapter=react-nextjs derives react + web automatically
    const nextPlan = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=portal-next",
      "--adapter=react-nextjs",
      `--allowed-root=${tmpRoot}`,
    ]);
    expect(nextPlan.status).toBe(0);
    expect(nextPlan.data.adapter?.id).toBe("react-nextjs");
    expect(nextPlan.data.adapter?.runtime).toBe("nextjs");
    expect(nextPlan.data.request?.framework).toBe("react");
    expect(nextPlan.data.request?.preset).toBe("web");
    expect(nextPlan.data.upstreamArgs?.[0]).toContain("create-next-app@");

    // 3. Mismatched framework/preset + --adapter=react-nextjs rejected with zero writes
    const mismatchFw = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=bad-next",
      "--framework=vue",
      "--adapter=react-nextjs",
      `--allowed-root=${tmpRoot}`,
    ]);
    expect(mismatchFw.status).toBe(1);
    expect(mismatchFw.data.errors.some((e) => e.code === "ADAPTER_MISMATCH")).toBe(true);

    const mismatchPreset = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=bad-next-spa",
      "--preset=spa",
      "--adapter=react-nextjs",
      `--allowed-root=${tmpRoot}`,
    ]);
    expect(mismatchPreset.status).toBe(1);
    expect(mismatchPreset.data.errors.some((e) => e.code === "ADAPTER_MISMATCH")).toBe(true);

    // 4. Create react-nextjs offline overlay, verify idempotence, conflict protection, and detached G02/G06
    const created = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=portal-next",
      "--adapter=react-nextjs",
      `--allowed-root=${tmpRoot}`,
      "--skip-upstream",
    ]);
    expect(created.status).toBe(0);
    expect(created.data.status).toBe("generated");

    const nextDir = path.join(tmpRoot, "portal-next");
    expect(fs.existsSync(path.join(nextDir, "src/app/api/v1/ping/route.ts"))).toBe(true);
    expect(fs.existsSync(path.join(nextDir, "src/app/api/health/route.ts"))).toBe(true);
    expect(fs.existsSync(path.join(nextDir, "src/app/api/info/route.ts"))).toBe(true);
    expect(fs.existsSync(path.join(nextDir, "src/app/error.tsx"))).toBe(true);
    expect(fs.existsSync(path.join(nextDir, "src/app/not-found.tsx"))).toBe(true);
    expect(fs.existsSync(path.join(nextDir, "src/shared/contracts.ts"))).toBe(true);
    expect(fs.existsSync(path.join(nextDir, "src/server/env.ts"))).toBe(true);

    const pkg = JSON.parse(fs.readFileSync(path.join(nextDir, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts["check:dist"]).toBe(
      "node scripts/check-dist.mjs --dist-dir=.next/static --ssr-client",
    );

    const rerun = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=portal-next",
      "--adapter=react-nextjs",
      `--allowed-root=${tmpRoot}`,
      "--skip-upstream",
    ]);
    expect(rerun.status).toBe(0);
    expect(rerun.data.status).toBe("noop-identical");

    // Detached G02 check passes on generated project
    const boundaryOk = runJson<BoundaryOut>(path.join(nextDir, "scripts/check-boundaries.mjs"), [
      nextDir,
      "--json",
    ]);
    expect(boundaryOk.status).toBe(0);
    expect(boundaryOk.data.ok).toBe(true);

    // Detached G06 check against simulated .next/static passes
    fs.mkdirSync(path.join(nextDir, ".next/static/chunks"), { recursive: true });
    fs.writeFileSync(
      path.join(nextDir, ".next/static/chunks/main.js"),
      "console.info('next-ok');\n",
      "utf8",
    );
    const distOk = runJson<DistOut>(path.join(nextDir, "scripts/check-dist.mjs"), [
      nextDir,
      "--dist-dir=.next/static",
      "--ssr-client",
      "--json",
    ]);
    expect(distOk.status).toBe(0);
    expect(distOk.data.ok).toBe(true);

    // Introducing a client -> src/server import is caught by detached G02
    fs.writeFileSync(
      path.join(nextDir, "src/app/bad-client.tsx"),
      'import { readRequiredServerEnv } from "@/server/env";\nexport const x = readRequiredServerEnv;\n',
      "utf8",
    );
    const boundaryFail = runJson<BoundaryOut>(path.join(nextDir, "scripts/check-boundaries.mjs"), [
      nextDir,
      "--json",
    ]);
    expect(boundaryFail.status).toBe(1);
    expect(boundaryFail.data.violations.some((v) => v.rule === "G02-client-to-server")).toBe(true);
  });

  it("supports G02 package.json#imports (#/*), direct anti-barrel mode, Next.js root layout, and app/api server entries", () => {
    // 1. #/* subpath imports + entryMode: "direct"
    const directApp = path.join(tmpRoot, "direct-subpath-app");
    fs.mkdirSync(path.join(directApp, "engineering"), { recursive: true });
    fs.mkdirSync(path.join(directApp, "src/shared"), { recursive: true });
    fs.mkdirSync(path.join(directApp, "src/features/orders"), { recursive: true });
    fs.mkdirSync(path.join(directApp, "src/features/cart"), { recursive: true });
    fs.mkdirSync(path.join(directApp, "src/pages"), { recursive: true });
    fs.writeFileSync(
      path.join(directApp, "package.json"),
      JSON.stringify({ name: "direct-app", imports: { "#/*": { default: "./src/*" } } }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(directApp, "engineering/policy.json"),
      JSON.stringify({ boundaries: { entryMode: "direct" } }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(directApp, "src/shared/format.ts"),
      "export const fmt = 1;\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(directApp, "src/features/orders/OrderCard.tsx"),
      'import { fmt } from "#/shared/format";\nexport const OrderCard = () => fmt;\n',
      "utf8",
    );
    // In direct mode, pages -> features/orders/OrderCard.tsx is allowed without index.ts barrel
    fs.writeFileSync(
      path.join(directApp, "src/pages/OrdersPage.tsx"),
      'import { OrderCard } from "#/features/orders/OrderCard";\nexport const p = OrderCard;\n',
      "utf8",
    );
    const directOk = runJson<BoundaryOut>(BOUNDARIES_SCRIPT, [directApp, "--json"]);
    expect(directOk.status).toBe(0);
    expect(directOk.data.ok).toBe(true);

    // Cross-feature import is still blocked in direct mode
    fs.writeFileSync(
      path.join(directApp, "src/features/cart/CartPanel.tsx"),
      'import { OrderCard } from "#/features/orders/OrderCard";\nexport const c = OrderCard;\n',
      "utf8",
    );
    const directCrossFail = runJson<BoundaryOut>(BOUNDARIES_SCRIPT, [directApp, "--json"]);
    expect(directCrossFail.status).toBe(1);
    expect(directCrossFail.data.violations.some((v) => v.rule === "G02-cross-feature-import")).toBe(
      true,
    );

    // 2. Next.js root layout (no src/) + layerAliases + app/api server entry allowed
    const nextRootApp = path.join(tmpRoot, "next-root-layout");
    fs.mkdirSync(path.join(nextRootApp, "engineering"), { recursive: true });
    fs.mkdirSync(path.join(nextRootApp, "app/api/v1/ping"), { recursive: true });
    fs.mkdirSync(path.join(nextRootApp, "lib"), { recursive: true });
    fs.mkdirSync(path.join(nextRootApp, "server"), { recursive: true });
    fs.writeFileSync(
      path.join(nextRootApp, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { paths: { "@/*": ["./*"] } } }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(nextRootApp, "engineering/policy.json"),
      JSON.stringify({
        boundaries: {
          layerAliases: { lib: "shared" },
          serverEntryPatterns: ["app/api/"],
        },
      }),
      "utf8",
    );
    fs.writeFileSync(path.join(nextRootApp, "next.config.ts"), "export default {};\n", "utf8");
    fs.writeFileSync(path.join(nextRootApp, "lib/util.ts"), "export const u = 1;\n", "utf8");
    fs.writeFileSync(path.join(nextRootApp, "server/secret.ts"), "export const s = 2;\n", "utf8");
    fs.writeFileSync(
      path.join(nextRootApp, "app/api/v1/ping/route.ts"),
      'import { s } from "@/server/secret";\nimport { u } from "@/lib/util";\nexport const GET = () => s + u;\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(nextRootApp, "app/page.tsx"),
      'import { u } from "@/lib/util";\nexport default function Home() { return u; }\n',
      "utf8",
    );

    const rootOk = runJson<BoundaryOut>(BOUNDARIES_SCRIPT, [nextRootApp, "--json"]);
    expect(rootOk.status).toBe(0);
    expect(rootOk.data.ok).toBe(true);

    // Ordinary client page importing server/ is still blocked
    fs.writeFileSync(
      path.join(nextRootApp, "app/page.tsx"),
      'import { s } from "@/server/secret";\nexport default function Home() { return s; }\n',
      "utf8",
    );
    const rootFail = runJson<BoundaryOut>(BOUNDARIES_SCRIPT, [nextRootApp, "--json"]);
    expect(rootFail.status).toBe(1);
    expect(rootFail.data.violations.some((v) => v.rule === "G02-client-to-server")).toBe(true);
  });

  it("supports G06 per-leaf-route preloads budgets and bundle-baseline ratchet blocking regressions and unregistered routes", () => {
    const appDir = path.join(tmpRoot, "route-ratchet-app");
    fs.mkdirSync(path.join(appDir, "dist/client/assets"), { recursive: true });
    fs.mkdirSync(path.join(appDir, "engineering"), { recursive: true });
    fs.writeFileSync(
      path.join(appDir, "engineering/policy.json"),
      JSON.stringify({
        budgets: {
          initialJsGzipBytes: 256000,
          initialCssGzipBytes: 61440,
          maxChunkGzipBytes: 153600,
          ratchetSlackBytes: 1024,
          allowPublicSourceMaps: false,
        },
      }),
      "utf8",
    );

    // Three lazy routes each ~110KB gzip (total ~330KB > 256KB if naively summed, but each leaf route <= 256KB!)
    const chunkA = `/*${crypto.randomBytes(105_000).toString("base64")}*/`;
    const chunkB = `/*${crypto.randomBytes(105_000).toString("base64")}*/`;
    const chunkC = `/*${crypto.randomBytes(105_000).toString("base64")}*/`;
    fs.writeFileSync(
      path.join(appDir, "dist/client/assets/root.js"),
      "console.info('root');\n",
      "utf8",
    );
    fs.writeFileSync(path.join(appDir, "dist/client/assets/root.css"), "body{margin:0}\n", "utf8");
    fs.writeFileSync(path.join(appDir, "dist/client/assets/home.js"), chunkA, "utf8");
    fs.writeFileSync(path.join(appDir, "dist/client/assets/editor.js"), chunkB, "utf8");
    fs.writeFileSync(path.join(appDir, "dist/client/assets/settings.js"), chunkC, "utf8");

    const manifestPath = path.join(appDir, "engineering/route-manifest.json");
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        routes: {
          __root__: {
            preloads: ["/assets/root.js", "/assets/root.css"],
            children: ["/", "/editor", "/settings", "/api/health"],
          },
          "/": { preloads: ["/assets/home.js"] },
          "/editor": { preloads: ["/assets/editor.js"] },
          "/settings": { preloads: ["/assets/settings.js"] },
          "/api/health": { preloads: [] },
        },
      }),
      "utf8",
    );

    // 1. Per-route mode passes & writes baseline (API route excluded)
    const writeBase = runJson<DistOut>(DIST_SCRIPT, [
      appDir,
      "--dist-dir=dist/client",
      "--ssr-client",
      "--write-baseline",
      "--json",
    ]);
    expect(writeBase.status).toBe(0);
    expect(writeBase.data.mode).toBe("routes");
    expect(writeBase.data.baselineWritten).toBe(true);
    expect(writeBase.data.routes?.map((r) => r.id).sort()).toEqual(["/", "/editor", "/settings"]);

    // 2. Ratchet passes when unchanged
    const ratchetOk = runJson<DistOut>(DIST_SCRIPT, [
      appDir,
      "--dist-dir=dist/client",
      "--ssr-client",
      "--ratchet",
      "--json",
    ]);
    expect(ratchetOk.status).toBe(0);
    expect(ratchetOk.data.ok).toBe(true);

    // 3. Adding an unregistered leaf route fails ratchet
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        routes: {
          __root__: {
            preloads: ["/assets/root.js", "/assets/root.css"],
            children: ["/", "/editor", "/settings", "/new-page"],
          },
          "/": { preloads: ["/assets/home.js"] },
          "/editor": { preloads: ["/assets/editor.js"] },
          "/settings": { preloads: ["/assets/settings.js"] },
          "/new-page": { preloads: ["/assets/root.js"] },
        },
      }),
      "utf8",
    );
    const newRouteFail = runJson<DistOut>(DIST_SCRIPT, [
      appDir,
      "--dist-dir=dist/client",
      "--ssr-client",
      "--ratchet",
      "--json",
    ]);
    expect(newRouteFail.status).toBe(1);
    expect(newRouteFail.data.errors.some((e) => e.includes("/new-page"))).toBe(true);

    // 4. Route regression > slackBytes fails ratchet
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        routes: {
          __root__: {
            preloads: ["/assets/root.js", "/assets/root.css"],
            children: ["/", "/editor", "/settings"],
          },
          "/": { preloads: ["/assets/home.js"] },
          "/editor": { preloads: ["/assets/editor.js"] },
          "/settings": { preloads: ["/assets/settings.js"] },
        },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(appDir, "dist/client/assets/home.js"),
      `${chunkA}/*${crypto.randomBytes(5_000).toString("base64")}*/`,
      "utf8",
    );
    const regressFail = runJson<DistOut>(DIST_SCRIPT, [
      appDir,
      "--dist-dir=dist/client",
      "--ssr-client",
      "--ratchet",
      "--json",
    ]);
    expect(regressFail.status).toBe(1);
    expect(regressFail.data.errors.some((e) => e.includes("首屏 JS"))).toBe(true);
  });

  it("supports --workspace monorepo subapp creation with port collision avoidance, conflict rejection, and packageManager cleanup", () => {
    // 1. --workspace outside any workspace fails with WORKSPACE_ROOT_NOT_FOUND
    const isolatedDir = path.join(tmpRoot, "no-workspace");
    fs.mkdirSync(isolatedDir, { recursive: true });
    const noWs = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=orphan-app",
      "--adapter=react-nextjs",
      "--workspace",
      `--allowed-root=${isolatedDir}`,
    ]);
    expect(noWs.status).toBe(1);
    expect(noWs.data.errors.some((e) => e.code === "WORKSPACE_ROOT_NOT_FOUND")).toBe(true);

    // 2. Real monorepo fixture with existing app occupying port 3000
    const mono = path.join(tmpRoot, "team-mono");
    const appsDir = path.join(mono, "apps");
    fs.mkdirSync(path.join(appsDir, "existing-web"), { recursive: true });
    fs.writeFileSync(path.join(mono, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n", "utf8");
    fs.writeFileSync(
      path.join(mono, "package.json"),
      JSON.stringify({ name: "team-mono", packageManager: "pnpm@11.5.2" }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(appsDir, "existing-web/package.json"),
      JSON.stringify({ name: "existing-web", scripts: { dev: "next dev" } }),
      "utf8",
    );

    // Explicit occupied port -> PORT_CONFLICT
    const portConflict = runJson<PlanOut>(PLAN_SCRIPT, [
      "--name=new-portal",
      "--adapter=react-nextjs",
      "--workspace",
      "--port=3000",
      `--allowed-root=${appsDir}`,
    ]);
    expect(portConflict.status).toBe(1);
    expect(portConflict.data.errors.some((e) => e.code === "PORT_CONFLICT")).toBe(true);

    // Auto-allocated non-conflicting port (3001) + workspace cleanup
    const created = runJson<CreateOut>(CREATE_SCRIPT, [
      "--name=new-portal",
      "--adapter=react-nextjs",
      "--workspace",
      `--allowed-root=${appsDir}`,
      "--skip-upstream",
    ]);
    expect(created.status).toBe(0);
    expect(created.data.status).toBe("generated");
    expect(created.data.workspace?.allocatedPort).toBe(3001);
    expect(created.data.nextSteps?.some((s) => s.includes("--filter new-portal"))).toBe(true);

    const newPkg = JSON.parse(
      fs.readFileSync(path.join(appsDir, "new-portal/package.json"), "utf8"),
    ) as { packageManager?: string; scripts: Record<string, string> };
    expect(newPkg.packageManager).toBeUndefined();
    expect(newPkg.scripts.dev).toBe("next dev -p 3001");
    expect(fs.existsSync(path.join(appsDir, "new-portal/pnpm-lock.yaml"))).toBe(false);
    expect(fs.existsSync(path.join(appsDir, "new-portal/.git"))).toBe(false);
  });
});
