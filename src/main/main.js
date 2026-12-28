const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const QRCode = require('qrcode');
const { LeuitServer } = require('./server');
const { getLanInterfaces, getPrimaryLanIp } = require('./network');
const { DEFAULT_LANG, resolveLang, t } = require('../shared/i18n');

const isDev = process.argv.includes('--dev');
const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');

let mainWindow = null;
let server = null;
let selectedIp = null;
let receivedFiles = [];

function loadConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_FILE(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(CONFIG_FILE(), JSON.stringify(cfg, null, 2), 'utf8');
  } catch {
    // ignore config write errors
  }
}

function getDefaultSaveDir() {
  const cfg = loadConfig();
  if (cfg.saveDir && fs.existsSync(cfg.saveDir)) {
    return cfg.saveDir;
  }
  const downloads = app.getPath('downloads') || path.join(os.homedir(), 'Downloads');
  return downloads;
}

async function generateQrDataUrl(url) {
  return QRCode.toDataURL(url, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0B111D',
      light: '#FFFFFF',
    },
  });
}

async function buildAppState() {
  const interfaces = getLanInterfaces();
  if (!selectedIp || !interfaces.some((i) => i.address === selectedIp)) {
    selectedIp = getPrimaryLanIp();
  }
  const url = server.getUrl(selectedIp);
  const qrDataUrl = await generateQrDataUrl(url);

  const cfg = loadConfig();
  return {
    url,
    displayUrl: `http://${selectedIp}:${server.port}`,
    ip: selectedIp,
    port: server.port,
    qrDataUrl,
    interfaces,
    saveDir: server.saveDir,
    tokenEnabled: server.tokenEnabled,
    language: resolveLang(cfg.language || DEFAULT_LANG),
    clients: server.getActiveClients(),
    history: receivedFiles,
    hostName: os.hostname(),
  };
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

async function startServer() {
  const cfg = loadConfig();
  const saveDir = getDefaultSaveDir();
  const tokenEnabled = cfg.tokenEnabled !== undefined ? Boolean(cfg.tokenEnabled) : true;
  const language = resolveLang(cfg.language || DEFAULT_LANG);

  server = new LeuitServer({
    saveDir,
    tokenEnabled,
    language,
    onClientsChange: (clients) => sendToRenderer('server:clients', clients),
    onUploadStart: (info) => sendToRenderer('server:upload-start', info),
    onUploadProgress: (progress) => sendToRenderer('server:upload-progress', progress),
    onUploadDone: (done) => sendToRenderer('server:upload-done', done),
    onFileReceived: (record) => {
      receivedFiles.unshift(record);
      if (receivedFiles.length > 50) {
        receivedFiles = receivedFiles.slice(0, 50);
      }
      sendToRenderer('server:file-received', record);
    },
    onError: (err) => sendToRenderer('server:error', err.message || String(err)),
  });

  await server.start();
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', '..', 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

  mainWindow = new BrowserWindow({
    width: 860,
    height: 580,
    minWidth: 760,
    minHeight: 520,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0B111D',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    title: 'Leuit FileTransfer',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0B111D',
      symbolColor: '#94A3B8',
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (isDev) {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('app:get-state', async () => buildAppState());

  ipcMain.handle('app:select-ip', async (_, ip) => {
    selectedIp = ip;
    return buildAppState();
  });

  ipcMain.handle('app:refresh-interfaces', async () => buildAppState());

  ipcMain.handle('app:toggle-token', async (_, enabled) => {
    server.setTokenEnabled(enabled);
    const cfg = loadConfig();
    saveConfig({ ...cfg, tokenEnabled: Boolean(enabled) });
    return buildAppState();
  });

  ipcMain.handle('app:refresh-token', async () => {
    server.refreshToken();
    return buildAppState();
  });

  ipcMain.handle('app:disconnect-device', async () => {
    server.disconnectActiveDevice();
    return buildAppState();
  });

  ipcMain.handle('app:choose-folder', async () => {
    const lang = resolveLang(loadConfig().language || DEFAULT_LANG);
    const result = await dialog.showOpenDialog(mainWindow, {
      title: t(lang, 'chooseFolderDialogTitle'),
      defaultPath: server.saveDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!result.canceled && result.filePaths && result.filePaths[0]) {
      const nextDir = result.filePaths[0];
      server.setSaveDir(nextDir);
      const cfg = loadConfig();
      saveConfig({ ...cfg, saveDir: nextDir });
    }
    return buildAppState();
  });

  ipcMain.handle('app:open-folder', async (_, customPath) => {
    const target = customPath || server.saveDir;
    if (fs.existsSync(target)) {
      await shell.openPath(target);
      return true;
    }
    return false;
  });

  ipcMain.handle('app:show-item', async (_, filePath) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
      return true;
    }
    return false;
  });

  ipcMain.handle('app:copy-url', async (_, url) => {
    clipboard.writeText(url || server.getUrl(selectedIp));
    return true;
  });

  ipcMain.handle('app:clear-history', async () => {
    receivedFiles = [];
    return [];
  });

  ipcMain.handle('app:set-language', async (_, lang) => {
    const resolved = resolveLang(lang);
    const cfg = loadConfig();
    saveConfig({ ...cfg, language: resolved });
    if (server) server.setLanguage(resolved);
    return resolved;
  });
}

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      await startServer();
      registerIpcHandlers();
      createWindow();
    } catch (err) {
      const lang = resolveLang(loadConfig().language || DEFAULT_LANG);
      dialog.showErrorBox(t(lang, 'serverStartErrorTitle'), err.message || String(err));
      app.quit();
    }
  });

  app.on('window-all-closed', async () => {
    if (server) await server.stop();
    if (process.platform !== 'darwin') app.quit();
  });
}
