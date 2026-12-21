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
}

interface CreateOut {
  ok: boolean;
  status: string;
  baseline?: Record<string, string>;
  errors?: Array<{ code: string; message: string }>;
}

interface BoundaryOut {
  ok: boolean;
  checkedFiles: number;
  violations: Array<{ rule: string; chain: string; message: string }>;
}

interface DistOut {
  ok: boolean;
  errors: string[];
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
});
