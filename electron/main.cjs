'use strict';

/**
 * Desktop shell for Cadence.
 *
 * The Express server runs inside this process, so a packaged build is a single
 * app rather than "install Node, then run two commands". The window is just a
 * view onto that local server.
 *
 * Closing the window hides it to the tray instead of quitting — reminders come
 * from the server, so quitting would silently switch them off.
 */

const path = require('node:path');
const { app, BrowserWindow, Tray, Menu, Notification, shell, nativeImage } = require('electron');

const PORT = Number(process.env.CADENCE_PORT || 48080);
const APP_URL = `http://localhost:${PORT}`;

// Only one copy may own the port and the database.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// The program folder is read-only once installed, so the database lives with
// the user's other app data. Must be set before the server module loads.
process.env.CADENCE_DATA_DIR = path.join(app.getPath('userData'), 'data');
process.env.CADENCE_HOST = process.env.CADENCE_HOST || '127.0.0.1';

let mainWindow = null;
let tray = null;
let quitting = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#07080d',
    title: 'Cadence',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadURL(APP_URL);

  // Links to anywhere else belong in the real browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(APP_URL)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
}

function showWindow() {
  if (!mainWindow) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  // A tiny transparent icon keeps this dependency-free; the menu is the point.
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWklEQVR42mNkYGD4z0AEYBxVSF+FjIyM/xkYGBhIUcjIyMgwqpC+CkkKQ5IVkhSGJCskKQxJVkhSGJKskKQwJFkhSWFIskKSwpBkhSSFIckKSQpDkhUCAGvFH0G0Q1Y4AAAAAElFTkSuQmCC'
  );
  tray = new Tray(icon);
  tray.setToolTip('Cadence');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Cadence', click: showWindow },
      { label: 'Open in browser', click: () => shell.openExternal(APP_URL) },
      { type: 'separator' },
      {
        label: 'Start at login',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, openAsHidden: true }),
      },
      { type: 'separator' },
      {
        label: 'Quit (stops reminders)',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}

app.on('second-instance', showWindow);
app.on('activate', showWindow);
// Deliberately no window-all-closed quit: the server must keep running.

app.whenReady().then(async () => {
  let serverStarted = true;
  try {
    // Starting the server also installs the notifier below.
    await import('../server/index.js');

    const { setNotifier } = await import('../server/notify.js');
    setNotifier(({ title, subtitle, body }) => {
      if (!Notification.isSupported()) throw new Error('notifications unsupported');
      new Notification({
        title: subtitle ? `${title} — ${subtitle}` : title,
        body: String(body ?? ''),
        silent: false,
      }).show();
    });
  } catch (err) {
    serverStarted = false;
    console.error('[cadence] server failed to start:', err);
  }

  createWindow();
  createTray();

  if (!serverStarted && mainWindow) {
    mainWindow.loadURL(
      'data:text/html,' +
        encodeURIComponent(
          `<body style="font:15px -apple-system,Segoe UI,sans-serif;background:#0e1018;color:#edeff8;padding:40px">
             <h2>Cadence could not start its server</h2>
             <p>Port ${PORT} may already be in use by another copy.</p>
           </body>`
        )
    );
  }

  // First launch: keep running in the background by default.
  if (!app.getLoginItemSettings().openAtLogin) {
    app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });
  }
});

app.on('before-quit', () => {
  quitting = true;
});
