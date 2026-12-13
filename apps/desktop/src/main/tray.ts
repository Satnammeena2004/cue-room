import { Menu, Tray, app, nativeImage, type BrowserWindow } from 'electron';

function createTrayIconImage(): Electron.NativeImage {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - 7.5;
      const dy = y - 7.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const idx = (y * size + x) * 4;

      if (dist <= 7.2) {
        // Indigo badge with white center mic dot
        const isInner = dist <= 2.6;
        if (isInner) {
          buf[idx] = 255;     // B
          buf[idx + 1] = 255; // G
          buf[idx + 2] = 255; // R
          buf[idx + 3] = 255; // A
        } else {
          buf[idx] = 241;     // B (#6366f1 indigo)
          buf[idx + 1] = 102; // G
          buf[idx + 2] = 99;  // R
          buf[idx + 3] = 255; // A
        }
      } else {
        buf[idx + 3] = 0;
      }
    }
  }

  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

export function createAppTray(
  getMainWindow: () => BrowserWindow | null,
  onQuit: () => void,
): Tray {
  const icon = createTrayIconImage();
  const tray = new Tray(icon);
  tray.setToolTip('CueRoom');

  const showMain = () => {
    const win = getMainWindow();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  const menu = Menu.buildFromTemplate([
    { label: 'Open CueRoom', click: showMain },
    { type: 'separator' },
    {
      label: 'Quit CueRoom',
      click: () => {
        onQuit();
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('click', () => {
    const win = getMainWindow();
    if (!win) return;
    if (win.isVisible()) {
      win.focus();
    } else {
      showMain();
    }
  });

  return tray;
}
