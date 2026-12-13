import { app, BrowserWindow, ipcMain, nativeImage, session, shell, type Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { HotkeyManager } from './hotkey';
import { createAppTray } from './tray';
import type { LeadOverlayState } from './types';

app.setAppUserModelId('com.cueroom.desktop');

const profileArg = process.argv.find((arg) => arg.startsWith('--profile='));
const profileName = profileArg?.slice('--profile='.length).trim();
if (profileName) {
  app.setPath('userData', `${app.getPath('userData')}-${profileName}`);
}

const allowMulti = process.env.CUEROOM_ALLOW_MULTI === '1' || Boolean(profileName);
if (!allowMulti) {
  const gotTheLock = app.requestSingleInstanceLock();
  if (!gotTheLock) {
    app.quit();
  }
}

let mainWindow: BrowserWindow | null = null;
let leadWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let hotkeyManager: HotkeyManager | null = null;
let isQuitting = false;
let latestLeadState: LeadOverlayState | null = null;

function getRendererEntryUrl(hashRoute?: string): { url?: string; file?: string; hash?: string } {
  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    return { url: hashRoute ? `${devServerUrl}#${hashRoute}` : devServerUrl };
  }
  return {
    file: path.join(__dirname, '../dist/index.html'),
    hash: hashRoute,
  };
}

function createMainWindow(): void {
  const iconPath = path.join(__dirname, '../build/icon.png');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 860,
    minHeight: 620,
    backgroundColor: '#020617',
    title: 'CueRoom',
    icon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const entry = getRendererEntryUrl();
  if (entry.url) {
    mainWindow.loadURL(entry.url);
  } else if (entry.file) {
    mainWindow.loadFile(entry.file);
  }

  // Minimize to tray instead of quitting when closing the main window
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createOrFocusLeadWindow(): void {
  if (leadWindow && !leadWindow.isDestroyed()) {
    leadWindow.show();
    leadWindow.focus();
    return;
  }

  leadWindow = new BrowserWindow({
    width: 780,
    height: 260,
    minWidth: 380,
    minHeight: 140,
    frame: false,
    alwaysOnTop: true,
    resizable: true,
    movable: true,
    backgroundColor: '#020617',
    title: 'CueRoom Lead Subtitles',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  leadWindow.setAlwaysOnTop(true, 'floating');

  const entry = getRendererEntryUrl('/lead');
  if (entry.url) {
    leadWindow.loadURL(entry.url);
  } else if (entry.file) {
    leadWindow.loadFile(entry.file, { hash: entry.hash });
  }

  leadWindow.webContents.once('did-finish-load', () => {
    if (latestLeadState && leadWindow && !leadWindow.isDestroyed()) {
      leadWindow.webContents.send('lead-window:state', latestLeadState);
    }
  });

  leadWindow.on('closed', () => {
    leadWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('lead-window:closed');
    }
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  hotkeyManager?.dispose();
  tray?.destroy();
});

app.whenReady().then(() => {
  if (!process.env.VITE_DEV_SERVER_URL) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' http: https: ws: wss:; img-src 'self' data:; media-src 'self' mediastream:;",
          ],
        },
      });
    });
  }

  hotkeyManager = new HotkeyManager((eventType) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('hotkey:event', eventType);
    }
  });
  hotkeyManager.register('Ctrl+Space');

  ipcMain.handle('app:get-info', () => ({
    version: app.getVersion(),
    platform: process.platform,
  }));

  ipcMain.handle('hotkey:register', (_e, accelerator: string) => {
    return hotkeyManager!.register(accelerator);
  });

  ipcMain.handle('hotkey:status', () => {
    return hotkeyManager!.getStatus();
  });

  ipcMain.handle('system:open-mic-settings', async () => {
    await shell.openExternal('ms-settings:privacy-microphone');
  });

  ipcMain.handle('lead-window:open', () => {
    createOrFocusLeadWindow();
    return true;
  });

  ipcMain.handle('lead-window:close', () => {
    if (leadWindow && !leadWindow.isDestroyed()) {
      leadWindow.close();
    }
    return true;
  });

  ipcMain.handle('lead-window:set-opacity', (_e, opacity: number) => {
    const clamped = Math.min(1, Math.max(0.3, Number(opacity) || 1));
    if (leadWindow && !leadWindow.isDestroyed()) {
      leadWindow.setOpacity(clamped);
    }
    return clamped;
  });

  ipcMain.on('lead-window:sync', (_e, state: LeadOverlayState) => {
    latestLeadState = state;
    if (leadWindow && !leadWindow.isDestroyed()) {
      leadWindow.webContents.send('lead-window:state', state);
    }
  });

  ipcMain.handle('lead-window:get-state', () => {
    return latestLeadState;
  });

  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
  });

  createMainWindow();
  tray = createAppTray(
    () => mainWindow,
    () => {
      isQuitting = true;
    },
  );
});

app.on('window-all-closed', () => {
  if (isQuitting) {
    app.quit();
  }
});
