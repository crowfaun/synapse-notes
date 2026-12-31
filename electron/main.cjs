// Electron main process for Synapse.
// Loads the built renderer (dist/index.html) and exposes a small, vault-scoped
// file system API to it over IPC. All paths are resolved inside the chosen
// vault folder; nothing outside it can be read or written.
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const crypto = require('node:crypto');
const https = require('node:https');
const http = require('node:http');
const { spawn } = require('node:child_process');

const DEV_URL = process.env.SYNAPSE_DEV_URL || '';
let mainWindow = null;

// ---------------------------------------------------------------------------
// Settings (last opened vault)
// ---------------------------------------------------------------------------
function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}
function readSettings() {
  try {
    return JSON.parse(fsSync.readFileSync(settingsFile(), 'utf8'));
  } catch {
    return {};
  }
}
function writeSettings(settings) {
  try {
    fsSync.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fsSync.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch {
    // Settings are a convenience; failing to save them is not fatal.
  }
}

// ---------------------------------------------------------------------------
// Path safety
// ---------------------------------------------------------------------------
function resolveInside(root, rel) {
  if (typeof root !== 'string' || !root) throw new Error('No vault is open');
  const base = path.resolve(root);
  const target = path.resolve(base, rel || '');
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error('Path escapes the vault');
  }
  return target;
}

// ---------------------------------------------------------------------------
// IPC handlers
// ---------------------------------------------------------------------------
function registerIpc() {
  ipcMain.handle('vault:pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a folder for your vault',
      buttonLabel: 'Open as vault',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('vault:last', async () => {
    // SYNAPSE_VAULT lets a shortcut or script open a specific vault folder.
    const fromEnv = process.env.SYNAPSE_VAULT;
    const last = fromEnv || readSettings().lastVault;
    if (typeof last !== 'string' || !last) return null;
    try {
      const stat = await fs.stat(last);
      return stat.isDirectory() ? last : null;
    } catch {
      return null;
    }
  });

  ipcMain.handle('vault:setLast', async (_e, root) => {
    const settings = readSettings();
    settings.lastVault = typeof root === 'string' && root ? root : null;
    writeSettings(settings);
  });

  // The renderer reports which vault it actually opened, so the last vault is
  // remembered even when it was supplied via SYNAPSE_VAULT.
  ipcMain.handle('vault:remember', async (_e, root) => {
    if (typeof root !== 'string' || !root) return;
    const settings = readSettings();
    settings.lastVault = root;
    writeSettings(settings);
  });

  ipcMain.handle('vault:list', async (_e, root) => {
    const base = resolveInside(root, '');
    const out = [];
    const walk = async (dir, prefix) => {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await walk(path.join(dir, entry.name), rel);
        else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(rel);
      }
    };
    await walk(base, '');
    return out.sort();
  });

  ipcMain.handle('vault:read', async (_e, root, rel) => {
    return fs.readFile(resolveInside(root, rel), 'utf8');
  });

  ipcMain.handle('vault:write', async (_e, root, rel, text) => {
    const target = resolveInside(root, rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, text, 'utf8');
  });

  ipcMain.handle('vault:writeBinary', async (_e, root, rel, base64) => {
    const target = resolveInside(root, rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, Buffer.from(base64, 'base64'));
  });

    ipcMain.handle('vault:readBinary', async (_e, root, rel, offset, length) => {
      const target = resolveInside(root, rel);
      let handle;
      try {
        handle = await fs.open(target, 'r');
      } catch {
        return '';
      }
      try {
        const start = Math.max(0, Number(offset) || 0);
        const want = Number.isFinite(length) && length > 0 ? Math.floor(length) : 64 * 1024 * 1024;
        const buf = Buffer.alloc(want);
        const { bytesRead } = await handle.read(buf, 0, want, start);
        return buf.subarray(0, bytesRead).toString('base64');
      } finally {
        await handle.close();
      }
    });

  ipcMain.handle('vault:delete', async (_e, root, rel) => {
    const target = resolveInside(root, rel);
    if (target === path.resolve(root)) return;
    await fs.rm(target, { force: true });
  });

  ipcMain.handle('vault:ensureDir', async (_e, root, rel) => {
    if (!rel) return;
    await fs.mkdir(resolveInside(root, rel), { recursive: true });
  });

  ipcMain.handle('vault:deleteDir', async (_e, root, rel) => {
    if (!rel) return;
    const target = resolveInside(root, rel);
    if (target === path.resolve(root)) return;
    await fs.rm(target, { recursive: true, force: true });
  });

  ipcMain.handle('vault:readMeta', async (_e, root) => {
    try {
      return await fs.readFile(resolveInside(root, '.synapse/workspace.json'), 'utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle('vault:writeMeta', async (_e, root, text) => {
    const target = resolveInside(root, '.synapse/workspace.json');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, text, 'utf8');
  });

  ipcMain.handle('vault:reveal', async (_e, root) => {
    const base = resolveInside(root, '');
    await shell.openPath(base);
  });
}

// ---------------------------------------------------------------------------
// App updates
// ---------------------------------------------------------------------------
// The renderer asks the main process to check an update feed (a latest.json
// manifest), download the installer and run it. The installer is an NSIS
// assisted installer built by electron-builder: running it with
// `--updated --force-run` upgrades in place, silently, and relaunches the app.
const updateState = {
  /** @type {{ version: string, notes?: string, url?: string, sha256?: string, fileName?: string } | null} */
  info: null,
  /** @type {string | null} */
  installerPath: null,
  /** @type {import('node:child_process').ChildProcess | null} */
  child: null,
  /** @type {{ res: import('node:http').IncomingMessage, out: import('node:fs').WriteStream } | null} */
  download: null,
  cancelled: false,
};

function sendUpdateProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:progress', payload);
}

/** GET a URL and return the response stream plus final URL (follows redirects). */
function httpGet(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) {
      reject(new Error('Too many redirects while contacting the update server.'));
      return;
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error(`Invalid update URL: ${url}`));
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      reject(new Error('Update URLs must start with https:// or http://.'));
      return;
    }
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get(parsed, { headers: { 'User-Agent': `Synapse/${app.getVersion()}`, Accept: '*/*' } }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, parsed).toString();
        httpGet(next, redirects + 1).then(resolve, reject);
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        reject(new Error(`The update server replied with HTTP ${status}.`));
        return;
      }
      resolve({ res, url: parsed.toString() });
    });
    req.on('error', (e) => reject(new Error(`Could not reach the update server: ${e.message}`)));
    req.setTimeout(30000, () => req.destroy(new Error('The update server took too long to respond.')));
  });
}

/** Fetch and parse the update manifest. */
async function fetchManifest(feedUrl) {
  const { res } = await httpGet(feedUrl);
  const chunks = [];
  let size = 0;
  for await (const chunk of res) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('The update manifest is unexpectedly large.');
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('The update feed did not return valid JSON.');
  }
  if (!data || typeof data !== 'object') throw new Error('The update feed did not return a JSON object.');
  const version = typeof data.version === 'string' ? data.version.trim() : '';
  if (!version) throw new Error('The update feed is missing a "version".');
  const str = (k) => (typeof data[k] === 'string' && data[k].trim() ? data[k].trim() : undefined);
  const url = str('url') ? new URL(str('url'), feedUrl).toString() : undefined;
  return { version, notes: str('notes'), publishedAt: str('publishedAt'), url, sha256: str('sha256'), fileName: str('fileName') };
}

/** Download the installer to a temp folder, reporting progress. */
function downloadInstaller(info) {
  return new Promise((resolve, reject) => {
    const dir = path.join(app.getPath('temp'), 'synapse-update');
    fsSync.mkdirSync(dir, { recursive: true });
    const safeVersion = info.version.replace(/^v/i, '').replace(/[^0-9A-Za-z._-]/g, '');
    const fileName = (info.fileName || `Synapse-Setup-${safeVersion}.exe`).replace(/[^0-9A-Za-z._-]/g, '_');
    const target = path.join(dir, fileName);
    const partial = `${target}.part`;
    updateState.cancelled = false;
    httpGet(info.url)
      .then(({ res }) => {
        const total = Number(res.headers['content-length'] || 0);
        let received = 0;
        let lastSent = 0;
        const hash = crypto.createHash('sha256');
        const out = fsSync.createWriteStream(partial);
        updateState.download = { res, out };
        res.on('data', (chunk) => {
          received += chunk.length;
          hash.update(chunk);
          const now = Date.now();
          if (now - lastSent > 120) {
            lastSent = now;
            sendUpdateProgress({ phase: 'downloading', received, total });
          }
        });
        res.on('error', (e) => {
          out.destroy();
          reject(new Error(`Download failed: ${e.message}`));
        });
        out.on('error', (e) => reject(new Error(`Could not save the installer: ${e.message}`)));
        out.on('finish', () => {
          updateState.download = null;
          if (updateState.cancelled) {
            fsSync.rmSync(partial, { force: true });
            reject(new Error('Update cancelled.'));
            return;
          }
          const digest = hash.digest('hex');
          if (info.sha256 && digest.toLowerCase() !== info.sha256.toLowerCase()) {
            fsSync.rmSync(partial, { force: true });
            reject(new Error('The downloaded installer failed its integrity check (SHA-256 mismatch).'));
            return;
          }
          try {
            fsSync.renameSync(partial, target);
          } catch (e) {
            reject(new Error(`Could not finish saving the installer: ${e.message}`));
            return;
          }
          sendUpdateProgress({ phase: 'downloading', received, total: total || received });
          resolve({ path: target, sha256: digest });
        });
        res.pipe(out);
      })
      .catch(reject);
  });
}

function registerUpdateIpc() {
  ipcMain.handle('update:version', () => app.getVersion());

  ipcMain.handle('update:check', async (_e, feedUrl) => {
    if (typeof feedUrl !== 'string' || !feedUrl.trim()) throw new Error('No update feed URL is configured.');
    const manifest = await fetchManifest(feedUrl.trim());
    updateState.info = manifest;
    return manifest;
  });

  ipcMain.handle('update:download', async () => {
    const info = updateState.info;
    if (!info || !info.url) throw new Error('No update is available to download.');
    const result = await downloadInstaller(info);
    updateState.installerPath = result.path;
    return { path: result.path, sha256: result.sha256 };
  });

  ipcMain.handle('update:cancel', () => {
    updateState.cancelled = true;
    const dl = updateState.download;
    updateState.download = null;
    if (dl) {
      dl.res.destroy(new Error('Update cancelled.'));
      dl.out.destroy();
    }
    return true;
  });

  ipcMain.handle('update:install', async () => {
    const installer = updateState.installerPath;
    if (!installer || !fsSync.existsSync(installer)) throw new Error('The installer has not been downloaded yet.');
    // Hand off to the NSIS installer: silent in-place upgrade, then relaunch the new version.
    // `/S` keeps the assisted installer silent (no pages); `--updated` skips the uninstall
    // data prompts and `--force-run` makes it start Synapse again when it finishes.
    const args = ['/S', '--updated', '--force-run'];
    // The installer is an NSIS executable, not a console program: spawn it directly
    // (no shell) and surface a readable error if it cannot be started.
    await new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn(installer, args, { detached: true, stdio: 'ignore' });
      } catch (e) {
        reject(new Error(`Could not start the installer: ${e.message}`));
        return;
      }
      child.once('error', (e) => reject(new Error(`Could not start the installer: ${e.message}`)));
      child.once('spawn', () => {
        updateState.child = child;
        child.unref();
        resolve();
      });
    });
    // Give the installer a moment to start before quitting so it can replace our files.
    setTimeout(() => {
      app.quit();
    }, 600);
    return true;
  });

  ipcMain.handle('update:openDownload', async (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) await shell.openExternal(url);
  });

  ipcMain.handle('update:revealInstaller', async () => {
    if (updateState.installerPath) shell.showItemInFolder(updateState.installerPath);
  });
}

// ---------------------------------------------------------------------------
// Web access for the citation manager (Zotero local API + Crossref DOI lookup)
// ---------------------------------------------------------------------------
// The renderer is served from file:// (or the Vite dev server) and cannot
// reach the local Zotero connector directly, so these two fixed-purpose GET
// helpers run in the main process. Only Zotero endpoints and api.crossref.org
// are allowed.
function citationWebGet(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) {
      reject(new Error('Too many redirects.'));
      return;
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error('Invalid URL.'));
      return;
    }
    const host = parsed.hostname;
    const isZotero = /^(127\.0\.0\.1|localhost)$/.test(host) && parsed.protocol === 'http:' && parsed.port === '23119';
    const isCrossref = host === 'api.crossref.org' && parsed.protocol === 'https:';
    const isZoteroWeb = host === 'api.zotero.org' && parsed.protocol === 'https:';
    if (!isZotero && !isCrossref && !isZoteroWeb) {
      reject(new Error(`Blocked request to ${host}. Only Zotero and Crossref are allowed.`));
      return;
    }
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get(parsed, { headers: { 'User-Agent': `Synapse/${app.getVersion()}`, Accept: 'application/json' } }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        citationWebGet(new URL(res.headers.location, parsed).toString(), redirects + 1).then(resolve, reject);
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (status < 200 || status >= 300) {
          reject(new Error(`HTTP ${status}`));
          return;
        }
        resolve(body);
      });
    });
    req.on('error', (e) => reject(new Error(`Could not reach ${host}: ${e.message}`)));
    req.setTimeout(20000, () => req.destroy(new Error(`${host} took too long to respond.`)));
  });
}

function registerCitationIpc() {
  ipcMain.handle('citation:get', async (_e, url) => {
    if (typeof url !== 'string' || !url) throw new Error('No URL');
    return citationWebGet(url);
  });
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#f4f5f9',
    title: 'Synapse',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  // External links (e.g. link tiles) open in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow.webContents.getURL();
    if (url !== current && !url.startsWith(current.split('#')[0])) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    }
  });

  if (DEV_URL) {
    void mainWindow.loadURL(DEV_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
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

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    registerIpc();
    registerUpdateIpc();
    registerCitationIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
