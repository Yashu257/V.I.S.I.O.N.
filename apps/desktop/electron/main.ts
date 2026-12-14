import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { app, BrowserWindow, ipcMain, Menu, nativeImage, screen, Tray } from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_PORT = Number(process.env.PORT ?? 3927);
const API_URL = `http://127.0.0.1:${API_PORT}`;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let apiProcess: ChildProcess | null = null;
let voiceProcess: ChildProcess | null = null;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  console.log('[VISION Electron] Another instance is already running; exiting second instance.');
  app.quit();
}

function getRepoRoot(): string {
  // In packaged mode, resourcesPath holds bundled services; in dev, walk up from dist-electron
  if (app.isPackaged) {
    return process.resourcesPath;
  }
  return path.resolve(__dirname, '..', '..', '..');
}

async function isUrlHealthy(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

async function startBackendServices(): Promise<void> {
  const root = getRepoRoot();

  // Start API service if not already running externally
  const apiAlreadyUp = await isUrlHealthy(`${API_URL}/api/v1/health`);
  if (!apiAlreadyUp) {
    const apiEntry = app.isPackaged
      ? path.join(root, 'services', 'api', 'dist', 'index.js')
      : path.join(root, 'services', 'api', 'dist', 'index.js');

    if (fs.existsSync(apiEntry)) {
      apiProcess = spawn(process.execPath, [apiEntry], {
        cwd: root,
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          PORT: String(API_PORT),
        },
        stdio: 'ignore',
        windowsHide: true,
      });

      apiProcess.on('exit', () => {
        apiProcess = null;
        if (!isQuitting) {
          setTimeout(() => void startBackendServices(), 3000);
        }
      });
    }
  }

  // Start Python voice service if .venv exists and not already running
  const voiceHealthy = await isUrlHealthy('http://127.0.0.1:3928/health');
  if (!voiceHealthy) {
    const voiceDir = path.join(root, 'services', 'voice');
    const venvPython = path.join(voiceDir, '.venv', 'Scripts', 'python.exe');
    if (fs.existsSync(venvPython)) {
      voiceProcess = spawn(
        venvPython,
        ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '3928'],
        {
          cwd: voiceDir,
          stdio: 'ignore',
          windowsHide: true,
        }
      );
      voiceProcess.on('exit', () => {
        voiceProcess = null;
      });
    }
  }
}

function stopBackendServices(): void {
  if (apiProcess && !apiProcess.killed) {
    apiProcess.kill();
    apiProcess = null;
  }
  if (voiceProcess && !voiceProcess.killed) {
    voiceProcess.kill();
    voiceProcess = null;
  }
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createTrayIcon(): Electron.NativeImage {
  // Generate a 32x32 RGBA PNG warm amber-gold orb icon (nativeImage SVG data URLs are empty on Windows)
  const size = 32;
  const raw = Buffer.alloc((1 + size * 4) * size);
  const center = (size - 1) / 2;
  const radius = 13;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (1 + size * 4);
    raw[rowOffset] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      const dx = x - center;
      const dy = y - center;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const px = rowOffset + 1 + x * 4;
      if (dist <= radius) {
        const t = dist / radius;
        const alpha = dist > radius - 1 ? Math.max(0, Math.round((radius - dist) * 255)) : 255;
        raw[px] = Math.round(253 - t * (253 - 180));     // R
        raw[px + 1] = Math.round(230 - t * (230 - 83));  // G
        raw[px + 2] = Math.round(138 - t * (138 - 9));   // B
        raw[px + 3] = alpha;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);

  const image = nativeImage.createFromBuffer(png);
  if (image.isEmpty()) {
    console.warn('[VISION Electron] Tray icon image is empty.');
  }
  return image;
}

function formatNativeHwnd(win: BrowserWindow): string {
  try {
    const buf = win.getNativeWindowHandle();
    if (buf.length >= 8) {
      return `0x${buf.readBigUInt64LE(0).toString(16)}`;
    }
    if (buf.length >= 4) {
      return `0x${buf.readUInt32LE(0).toString(16)}`;
    }
    return buf.toString('hex');
  } catch (err) {
    return `error:${err instanceof Error ? err.message : String(err)}`;
  }
}

function ensureWindowOnVisibleDisplay(win: BrowserWindow): void {
  const bounds = win.getBounds();
  const displays = screen.getAllDisplays();
  const isOnAnyDisplay = displays.some((d) => {
    const wa = d.workArea;
    return (
      bounds.x + bounds.width > wa.x + 60 &&
      bounds.x < wa.x + wa.width - 60 &&
      bounds.y + bounds.height > wa.y + 60 &&
      bounds.y < wa.y + wa.height - 60
    );
  });

  if (!isOnAnyDisplay || bounds.width < 400 || bounds.height < 300) {
    const wa = screen.getPrimaryDisplay().workArea;
    const width = Math.min(1120, Math.max(820, wa.width - 80));
    const height = Math.min(760, Math.max(620, wa.height - 80));
    const x = Math.round(wa.x + (wa.width - width) / 2);
    const y = Math.round(wa.y + (wa.height - height) / 2);
    win.setBounds({ x, y, width, height });
    console.log('[VISION Electron] Reset off-screen/invalid window bounds to primary display:', {
      x,
      y,
      width,
      height,
    });
  }
}

function logWindowDiagnostics(stage: string, win: BrowserWindow | null): void {
  if (!win) {
    console.log(`[VISION Electron:${stage}] mainWindow is null`);
    return;
  }
  if (win.isDestroyed()) {
    console.log(`[VISION Electron:${stage}]`, { isDestroyed: true });
    return;
  }
  console.log(`[VISION Electron:${stage}]`, {
    isDestroyed: false,
    isVisible: win.isVisible(),
    isMinimized: win.isMinimized(),
    bounds: win.getBounds(),
    title: win.getTitle(),
    hwnd: formatNativeHwnd(win),
    webContentsIsLoading: win.webContents.isLoading(),
    webContentsURL: win.webContents.getURL(),
  });
}

function recoverAndShowMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    console.log('[VISION Electron] Main window missing or destroyed; recreating.');
    createWindow(true);
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  ensureWindowOnVisibleDisplay(mainWindow);
  mainWindow.setSkipTaskbar(false);

  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.moveTop();
  mainWindow.focus();
  logWindowDiagnostics('recovered', mainWindow);
}

function showAndFocusMainWindow(): void {
  recoverAndShowMainWindow();
}

function createTray(): void {
  if (tray) return;
  tray = new Tray(createTrayIcon());
  tray.setToolTip('VISION — Five Intelligences. One Conscious Experience.');

  const menu = Menu.buildFromTemplate([
    {
      label: 'Open VISION',
      click: () => {
        showAndFocusMainWindow();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit VISION',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('click', () => {
    showAndFocusMainWindow();
  });
  tray.on('double-click', () => {
    showAndFocusMainWindow();
  });
}

function createWindow(forceShow = false): void {
  const startMinimized = !forceShow && process.argv.includes('--minimized');
  const preloadPath = path.join(__dirname, 'preload.js');
  const rendererHtmlPath = path.join(__dirname, '..', 'dist-renderer', 'index.html');

  console.log('[VISION Electron] Creating BrowserWindow', {
    startMinimized,
    preloadPath,
    preloadExists: fs.existsSync(preloadPath),
    rendererHtmlPath,
    rendererExists: fs.existsSync(rendererHtmlPath),
  });

  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 820,
    minHeight: 620,
    show: !startMinimized,
    backgroundColor: '#FAF9F6',
    title: 'VISION',
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  logWindowDiagnostics('after-create', mainWindow);

  mainWindow.on('show', () => console.log('[VISION Diag] Event: show'));
  mainWindow.on('hide', () => console.log('[VISION Diag] Event: hide'));
  mainWindow.on('minimize', () => console.log('[VISION Diag] Event: minimize'));
  mainWindow.on('restore', () => console.log('[VISION Diag] Event: restore'));
  mainWindow.on('closed', () => {
    console.log('[VISION Diag] Event: closed');
    mainWindow = null;
  });

  mainWindow.once('ready-to-show', () => {
    console.log('[VISION Electron] Window ready-to-show.');
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!startMinimized) {
        recoverAndShowMainWindow();
      } else {
        logWindowDiagnostics('ready-minimized', mainWindow);
      }
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    console.log('[VISION Electron] Renderer finished loading.');
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      console.error('[VISION Renderer]', { level, message, line, sourceId });
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error('[VISION Electron] Renderer failed to load:', {
      errorCode,
      errorDescription,
      validatedURL,
    });
  });

  mainWindow.webContents.on('preload-error', (_event, preloadFile, error) => {
    console.error('[VISION Electron] Preload error:', { preloadFile, error });
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[VISION Electron] Renderer process gone:', details);
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    console.log('[VISION Electron] Loading dev server URL:', devServerUrl);
    mainWindow.loadURL(devServerUrl).catch((err) => {
      console.error('[VISION Electron] loadURL failed:', err);
    });
  } else {
    console.log('[VISION Electron] Loading renderer file:', rendererHtmlPath);
    mainWindow.loadFile(rendererHtmlPath).catch((err) => {
      console.error('[VISION Electron] loadFile failed:', err);
    });
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
      console.log('[VISION Electron] Window hidden to system tray.');
    }
  });
}

if (gotLock) {
  app.on('second-instance', () => {
    console.log('[VISION Electron] second-instance event received; restoring window.');
    showAndFocusMainWindow();
  });

  app.whenReady()
    .then(() => {
      console.log('[VISION Electron] App ready.');
      app.setAppUserModelId('com.vision.assistant');
      createTray();
      createWindow();
      void startBackendServices().catch((err) => {
        console.error('[VISION Electron] Failed to start backend services:', err);
      });
    })
    .catch((err) => {
      console.error('[VISION Electron] Fatal startup error in app.whenReady():', err);
    });
}

app.on('before-quit', () => {
  isQuitting = true;
  stopBackendServices();
});

// IPC handlers
ipcMain.handle('vision:get-api-url', () => API_URL);

ipcMain.handle('vision:get-service-status', async () => {
  const [apiReady, voiceReady] = await Promise.all([
    isUrlHealthy(`${API_URL}/api/v1/health`),
    isUrlHealthy('http://127.0.0.1:3928/health'),
  ]);
  return { apiReady, voiceReady };
});

ipcMain.handle('vision:get-startup', () => {
  const settings = app.getLoginItemSettings();
  return settings.openAtLogin;
});

ipcMain.handle('vision:set-startup', (_event, enabled: boolean) => {
  app.setLoginItemSettings({
    openAtLogin: enabled,
    args: ['--minimized'],
  });
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('vision:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('vision:hide-to-tray', () => {
  mainWindow?.hide();
});
