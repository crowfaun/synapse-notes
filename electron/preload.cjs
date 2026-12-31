// Preload: exposes a narrow, typed API to the renderer as window.synapseDesktop.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('synapseDesktop', {
  isDesktop: true,
  platform: process.platform,
  pickVaultFolder: () => ipcRenderer.invoke('vault:pick'),
  getLastVault: () => ipcRenderer.invoke('vault:last'),
  setLastVault: (root) => ipcRenderer.invoke('vault:setLast', root),
  rememberVault: (root) => ipcRenderer.invoke('vault:remember', root),
  listMarkdown: (root) => ipcRenderer.invoke('vault:list', root),
  readFile: (root, rel) => ipcRenderer.invoke('vault:read', root, rel),
  writeFile: (root, rel, text) => ipcRenderer.invoke('vault:write', root, rel, text),
  writeBinary: (root, rel, base64) => ipcRenderer.invoke('vault:writeBinary', root, rel, base64),
  readBinary: (root, rel, offset, length) => ipcRenderer.invoke('vault:readBinary', root, rel, offset, length),
  deleteFile: (root, rel) => ipcRenderer.invoke('vault:delete', root, rel),
  ensureDir: (root, rel) => ipcRenderer.invoke('vault:ensureDir', root, rel),
  deleteDir: (root, rel) => ipcRenderer.invoke('vault:deleteDir', root, rel),
  readMeta: (root) => ipcRenderer.invoke('vault:readMeta', root),
  writeMeta: (root, text) => ipcRenderer.invoke('vault:writeMeta', root, text),
  revealVault: (root) => ipcRenderer.invoke('vault:reveal', root),
  // Citation manager: GET Zotero / Crossref URLs through the main process.
  citationsGet: (url) => ipcRenderer.invoke('citation:get', url),
  // App updates
  getAppVersion: () => ipcRenderer.invoke('update:version'),
  checkForUpdate: (feedUrl) => ipcRenderer.invoke('update:check', feedUrl),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  cancelUpdate: () => ipcRenderer.invoke('update:cancel'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openDownload: (url) => ipcRenderer.invoke('update:openDownload', url),
  revealInstaller: () => ipcRenderer.invoke('update:revealInstaller'),
  onUpdateProgress: (cb) => {
    const listener = (_e, payload) => cb(payload);
    ipcRenderer.on('update:progress', listener);
    return () => ipcRenderer.removeListener('update:progress', listener);
  },
});
