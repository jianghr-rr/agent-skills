import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface StudioSandboxHostDirs {
  readonly codex: string;
  readonly claude: string;
  readonly antigravity: string;
  readonly agents: string;
}

export interface StudioSandboxEnv extends NodeJS.ProcessEnv {
  readonly HOME: string;
  readonly SKILL_STUDIO_HOME_DIR: string;
  readonly SKILL_STUDIO_APPDATA_DIR: string;
  readonly SKILL_STUDIO_KEYCHAIN_PROVIDER: "memory";
}

export interface RealHomeSnapshotEntry {
  readonly targetPath: string;
  readonly exists: boolean;
  readonly entries: readonly string[];
}

export interface StudioSandbox {
  readonly rootDir: string;
  readonly homeDir: string;
  readonly appDataDir: string;
  readonly workspaceDir: string;
  readonly hostDirs: StudioSandboxHostDirs;
  readonly env: StudioSandboxEnv;
  toElectronLaunchEnv(baseEnv?: NodeJS.ProcessEnv): Record<string, string>;
  createTempDir(label: string): string;
  createProjectDir(name: string): string;
  writeSampleSkill(
    parentDir: string,
    skillName: string,
    options?: {
      description?: string;
      body?: string;
      extraFiles?: Readonly<Record<string, string>>;
    },
  ): string;
  assertRealHomeUntouched(): void;
  cleanup(): void;
}

function resolveDeepestExistingPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const trailing: string[] = [];
  let current = resolved;

  while (true) {
    if (fs.existsSync(current)) {
      const real = fs.realpathSync(current);
      return trailing.length === 0 ? real : path.join(real, ...trailing.reverse());
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return resolved;
    }
    trailing.push(path.basename(current));
    current = parent;
  }
}

function isSameOrInside(candidatePath: string, containerPath: string): boolean {
  const normalizedCandidate = resolveDeepestExistingPath(candidatePath);
  const normalizedContainer = resolveDeepestExistingPath(containerPath);
  if (normalizedCandidate === normalizedContainer) {
    return true;
  }
  const rel = path.relative(normalizedContainer, normalizedCandidate);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Guard asserting that a sandbox path never points at or inside the developer's real os.homedir().
 */
export function assertIsolatedFromRealHome(
  candidatePath: string,
  realHomeDir = os.homedir(),
): void {
  if (!realHomeDir || realHomeDir.trim().length === 0) {
    throw new Error("无法确定真实用户主目录 (os.homedir())，拒绝启动测试沙箱");
  }
  if (isSameOrInside(candidatePath, realHomeDir)) {
    throw new Error(
      `安全阻断：测试目标路径 "${candidatePath}" 位于开发者真实主目录 "${realHomeDir}" 内，已中止执行`,
    );
  }
}

function snapshotRealHomeHostDirs(realHomeDir: string): RealHomeSnapshotEntry[] {
  const protectedTargets = [
    path.join(realHomeDir, ".codex", "skills"),
    path.join(realHomeDir, ".claude", "skills"),
    path.join(realHomeDir, ".agents", "skills"),
    path.join(realHomeDir, ".gemini", "config", "skills"),
    path.join(realHomeDir, ".gemini", "config", "skills.json"),
  ];

  return protectedTargets.map((targetPath) => {
    const stat = fs.lstatSync(targetPath, { throwIfNoEntry: false });
    if (!stat) {
      return { targetPath, exists: false, entries: [] };
    }
    if (stat.isDirectory()) {
      const entries = fs
        .readdirSync(targetPath)
        .sort()
        .map((entry) => {
          const entryPath = path.join(targetPath, entry);
          const entryStat = fs.lstatSync(entryPath);
          const linkTarget = entryStat.isSymbolicLink() ? fs.readlinkSync(entryPath) : "";
          return `${entry}:${Math.trunc(entryStat.mtimeMs)}:${linkTarget}`;
        });
      return { targetPath, exists: true, entries };
    }
    return {
      targetPath,
      exists: true,
      entries: [`file:${Math.trunc(stat.mtimeMs)}:${stat.size}`],
    };
  });
}

export function createStudioSandbox(prefix = "skill-studio-test-"): StudioSandbox {
  const realHomeDir = os.homedir();
  const rootDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  const homeDir = path.join(rootDir, "home");
  const appDataDir = path.join(rootDir, "appdata");
  const workspaceDir = path.join(rootDir, "workspace");

  assertIsolatedFromRealHome(rootDir, realHomeDir);
  assertIsolatedFromRealHome(homeDir, realHomeDir);
  assertIsolatedFromRealHome(appDataDir, realHomeDir);

  const hostDirs: StudioSandboxHostDirs = {
    codex: path.join(homeDir, ".codex", "skills"),
    claude: path.join(homeDir, ".claude", "skills"),
    antigravity: path.join(homeDir, ".gemini", "config", "skills"),
    agents: path.join(homeDir, ".agents", "skills"),
  };

  for (const dir of [
    homeDir,
    appDataDir,
    workspaceDir,
    hostDirs.codex,
    hostDirs.claude,
    hostDirs.antigravity,
    hostDirs.agents,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const initialRealHomeSnapshot = snapshotRealHomeHostDirs(realHomeDir);

  const env: StudioSandboxEnv = {
    HOME: homeDir,
    SKILL_STUDIO_HOME_DIR: homeDir,
    SKILL_STUDIO_APPDATA_DIR: appDataDir,
    SKILL_STUDIO_KEYCHAIN_PROVIDER: "memory",
  };

  return {
    rootDir,
    homeDir,
    appDataDir,
    workspaceDir,
    hostDirs,
    env,
    toElectronLaunchEnv(baseEnv: NodeJS.ProcessEnv = process.env): Record<string, string> {
      const merged: Record<string, string> = {};
      for (const [key, value] of Object.entries(baseEnv)) {
        if (typeof value === "string") {
          merged[key] = value;
        }
      }
      merged.HOME = homeDir;
      merged.SKILL_STUDIO_HOME_DIR = homeDir;
      merged.SKILL_STUDIO_APPDATA_DIR = appDataDir;
      merged.SKILL_STUDIO_KEYCHAIN_PROVIDER = "memory";
      return merged;
    },
    createTempDir(label: string): string {
      const target = path.join(workspaceDir, label);
      assertIsolatedFromRealHome(target, realHomeDir);
      fs.mkdirSync(target, { recursive: true });
      return target;
    },
    createProjectDir(name: string): string {
      const projectDir = path.join(workspaceDir, "projects", name);
      assertIsolatedFromRealHome(projectDir, realHomeDir);
      fs.mkdirSync(projectDir, { recursive: true });
      return projectDir;
    },
    writeSampleSkill(parentDir, skillName, options = {}): string {
      const skillDir = path.join(parentDir, skillName);
      assertIsolatedFromRealHome(skillDir, realHomeDir);
      fs.mkdirSync(skillDir, { recursive: true });
      const description =
        options.description ?? `Reusable ${skillName} workflow for structured engineering tasks.`;
      const body = options.body ?? `# ${skillName}\n\nFollow the ${skillName} workflow.\n`;
      const content = `---\nname: ${skillName}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}`;
      fs.writeFileSync(path.join(skillDir, "SKILL.md"), content, "utf8");
      if (options.extraFiles) {
        for (const [relPath, fileContent] of Object.entries(options.extraFiles)) {
          const fullFilePath = path.join(skillDir, relPath);
          fs.mkdirSync(path.dirname(fullFilePath), { recursive: true });
          fs.writeFileSync(fullFilePath, fileContent, "utf8");
        }
      }
      return skillDir;
    },
    assertRealHomeUntouched(): void {
      const afterSnapshot = snapshotRealHomeHostDirs(realHomeDir);
      if (JSON.stringify(afterSnapshot) !== JSON.stringify(initialRealHomeSnapshot)) {
        throw new Error("检测到真实用户全局宿主目录在测试期间发生变化，违反真实环境零污染红线");
      }
    },
    cleanup(): void {
      assertIsolatedFromRealHome(rootDir, realHomeDir);
      fs.rmSync(rootDir, { recursive: true, force: true });
    },
  };
}
