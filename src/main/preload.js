const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('leuit', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  selectIp: (ip) => ipcRenderer.invoke('app:select-ip', ip),
  toggleToken: (enabled) => ipcRenderer.invoke('app:toggle-token', enabled),
  refreshToken: () => ipcRenderer.invoke('app:refresh-token'),
  disconnectDevice: () => ipcRenderer.invoke('app:disconnect-device'),
  chooseFolder: () => ipcRenderer.invoke('app:choose-folder'),
  openFolder: (customPath) => ipcRenderer.invoke('app:open-folder', customPath),
  showItemInFolder: (filePath) => ipcRenderer.invoke('app:show-item', filePath),
  copyUrl: (url) => ipcRenderer.invoke('app:copy-url', url),
  clearHistory: () => ipcRenderer.invoke('app:clear-history'),
  refreshInterfaces: () => ipcRenderer.invoke('app:refresh-interfaces'),
  setLanguage: (lang) => ipcRenderer.invoke('app:set-language', lang),

  onClientsChange: (cb) => {
    const handler = (_, clients) => cb(clients);
    ipcRenderer.on('server:clients', handler);
    return () => ipcRenderer.removeListener('server:clients', handler);
  },
  onFileReceived: (cb) => {
    const handler = (_, file) => cb(file);
    ipcRenderer.on('server:file-received', handler);
    return () => ipcRenderer.removeListener('server:file-received', handler);
  },
  onUploadStart: (cb) => {
    const handler = (_, info) => cb(info);
    ipcRenderer.on('server:upload-start', handler);
    return () => ipcRenderer.removeListener('server:upload-start', handler);
  },
  onUploadProgress: (cb) => {
    const handler = (_, progress) => cb(progress);
    ipcRenderer.on('server:upload-progress', handler);
    return () => ipcRenderer.removeListener('server:upload-progress', handler);
  },
  onUploadDone: (cb) => {
    const handler = (_, done) => cb(done);
    ipcRenderer.on('server:upload-done', handler);
    return () => ipcRenderer.removeListener('server:upload-done', handler);
  },
  onServerError: (cb) => {
    const handler = (_, message) => cb(message);
    ipcRenderer.on('server:error', handler);
    return () => ipcRenderer.removeListener('server:error', handler);
  },
});
