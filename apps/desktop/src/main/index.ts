import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createStudioEngineContext,
  readAssetFileTree,
  type StudioEngineContext,
} from "@skill-studio/engine";
import {
  IpcPickDirectoryRequestSchema,
  IpcPickFileRequestSchema,
  IpcSaveFileRequestSchema,
  IpcShellOpenPathRequestSchema,
  StudioError,
} from "@skill-studio/shared";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { registerFoundationsV2Handlers } from "./ipc/foundations-v2-handlers.js";
import { registerUs1LibraryHandlers } from "./ipc/us1-library-handlers.js";
import { registerUs2SourceEnableHandlers } from "./ipc/us2-source-enable-handlers.js";
import { registerUs3UpdateHandlers } from "./ipc/us3-update-handlers.js";
import { registerUs4AuthoringHandlers } from "./ipc/us4-authoring-handlers.js";
import { registerUs5ExternalHandlers } from "./ipc/us5-external-handlers.js";
import { registerUs6DoctorBackupHandlers } from "./ipc/us6-doctor-backup-handlers.js";
import { registerUs7WorkflowHandlers } from "./ipc/us7-workflow-handlers.js";
import { registerUs8GitHandlers } from "./ipc/us8-git-handlers.js";
import { StudioIpcRouter } from "./ipc-router.js";
import { RuntimeUpdateScheduler } from "./scheduler.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));

let engineContext: StudioEngineContext | null = null;
let mainWindow: BrowserWindow | null = null;
let runtimeScheduler: RuntimeUpdateScheduler | null = null;

function getEngineContext(): StudioEngineContext {
  if (!engineContext) {
    engineContext = createStudioEngineContext({ env: process.env });
  }
  return engineContext;
}

function createRouter(): StudioIpcRouter {
  const router = new StudioIpcRouter(getEngineContext);

  registerUs1LibraryHandlers(router);
  registerUs2SourceEnableHandlers(router);
  registerUs3UpdateHandlers(router);
  registerUs4AuthoringHandlers(router);
  registerUs5ExternalHandlers(router);
  registerUs6DoctorBackupHandlers(router, {
    onPreferencesUpdated: () => {
      runtimeScheduler?.start();
    },
  });
  registerUs7WorkflowHandlers(router);
  registerUs8GitHandlers(router);
  registerFoundationsV2Handlers(router);

  router.register("dialog:pickFile", IpcPickFileRequestSchema, async (_ctx, payload) => {
    const testOverrideFile = process.env.SKILL_STUDIO_TEST_PICK_FILE;
    if (testOverrideFile && testOverrideFile.trim().length > 0) {
      return { canceled: false, filePath: testOverrideFile.trim() };
    }
    const options = {
      ...(payload?.title ? { title: payload.title } : {}),
      ...(payload?.defaultPath ? { defaultPath: payload.defaultPath } : {}),
      ...(payload?.filters ? { filters: payload.filters } : {}),
      properties: ["openFile" as const],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) {
      return { canceled: true, filePath: null };
    }
    return { canceled: false, filePath: result.filePaths[0] };
  });

  router.register("dialog:saveFile", IpcSaveFileRequestSchema, async (_ctx, payload) => {
    const testOverrideSave = process.env.SKILL_STUDIO_TEST_SAVE_FILE;
    if (testOverrideSave && testOverrideSave.trim().length > 0) {
      return { canceled: false, filePath: testOverrideSave.trim() };
    }
    const options = {
      ...(payload?.title ? { title: payload.title } : {}),
      ...(payload?.defaultPath ? { defaultPath: payload.defaultPath } : {}),
      ...(payload?.filters ? { filters: payload.filters } : {}),
    };
    const result = mainWindow
      ? await dialog.showSaveDialog(mainWindow, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) {
      return { canceled: true, filePath: null };
    }
    return { canceled: false, filePath: result.filePath };
  });

  router.register("dialog:pickDirectory", IpcPickDirectoryRequestSchema, async (_ctx, payload) => {
    const testOverrideDir = process.env.SKILL_STUDIO_TEST_PICK_DIR;
    if (testOverrideDir && testOverrideDir.trim().length > 0) {
      return { canceled: false, directoryPath: testOverrideDir.trim() };
    }
    const properties: Array<"openDirectory" | "createDirectory"> = ["openDirectory"];
    if (payload?.allowCreate !== false) {
      properties.push("createDirectory");
    }
    const options = {
      ...(payload?.title ? { title: payload.title } : {}),
      ...(payload?.defaultPath ? { defaultPath: payload.defaultPath } : {}),
      properties,
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) {
      return { canceled: true, directoryPath: null };
    }
    return { canceled: false, directoryPath: result.filePaths[0] };
  });

  router.register("shell:openPath", IpcShellOpenPathRequestSchema, async (ctx, payload) => {
    const targetPath = payload.assetId
      ? readAssetFileTree(ctx, { assetId: payload.assetId }).rootDir
      : (payload.path ?? "");
    if (!targetPath || !fs.existsSync(targetPath)) {
      throw new StudioError("NOT_FOUND", `路径不存在，无法打开: "${targetPath}"`);
    }
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      const errMsg = await shell.openPath(targetPath);
      if (errMsg) {
        throw new StudioError("INTERNAL_ERROR", `打开目录失败: ${errMsg}`);
      }
    } else {
      shell.showItemInFolder(targetPath);
    }
    return { opened: true, path: targetPath };
  });

  return router;
}

function createMainWindow(): BrowserWindow {
  const isMac = process.platform === "darwin";
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: "Skill Studio",
    backgroundColor: "#0e1015",
    ...(isMac
      ? {
          titleBarStyle: "hiddenInset" as const,
          trafficLightPosition: { x: 16, y: 16 },
        }
      : {}),
    show: true,
    webPreferences: {
      preload: path.join(CURRENT_DIR, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl) {
    void win.loadURL(rendererUrl);
  } else {
    void win.loadFile(path.join(CURRENT_DIR, "../renderer/index.html"));
  }

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

void app.whenReady().then(() => {
  const router = createRouter();
  router.bindToElectronIpcMain(ipcMain);
  mainWindow = createMainWindow();
  runtimeScheduler = new RuntimeUpdateScheduler(getEngineContext);
  runtimeScheduler.start();
});

app.on("window-all-closed", () => {
  runtimeScheduler?.stop();
  runtimeScheduler = null;
  app.quit();
});

app.on("will-quit", () => {
  runtimeScheduler?.stop();
  runtimeScheduler = null;
  engineContext?.close();
  engineContext = null;
});
