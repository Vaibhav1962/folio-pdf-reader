const {app, BrowserWindow, Menu, protocol, net, shell, ipcMain, screen} = require('electron');
const path = require('path');
const fs = require('fs');
const {pathToFileURL} = require('url');

protocol.registerSchemesAsPrivileged([
  {scheme: 'folio', privileges: {standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true}}
]);

const APP_DIR = path.join(__dirname, 'app');
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
let win = null;
let pending = [];          // PDF paths waiting for the window
let rendererReady = false;

function pdfArgs(argv) {
  return argv.slice(1).filter(a => !a.startsWith('-') && /\.pdf$/i.test(a)).map(a => path.resolve(a)).filter(p => {
    try { return fs.statSync(p).isFile(); } catch (e) { return false; }
  });
}

const tokens = new Map();   // one-time tokens for PDFs the renderer may fetch
function sendFiles(paths) {
  if (!paths.length) return;
  if (!win || !rendererReady) { pending.push(...paths); return; }
  for (const p of paths) {
    const tok = require('crypto').randomUUID();
    tokens.set(tok, p);
    setTimeout(() => tokens.delete(tok), 120000);
    win.webContents.send('folio:open', {name: path.basename(p), url: 'folio://file/' + tok});
  }
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    const area = screen.getDisplayMatching(s).workArea;
    if (s.x + 100 > area.x + area.width || s.y + 50 > area.y + area.height || s.x + s.width < area.x + 100) { delete s.x; delete s.y; }
    return s;
  } catch (e) { return {width: 1280, height: 860}; }
}
function saveState() {
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds();
  try { fs.writeFileSync(stateFile(), JSON.stringify({...b, maximized: win.isMaximized()})); } catch (e) {}
}

function createWindow() {
  const s = loadState();
  win = new BrowserWindow({
    x: s.x, y: s.y, width: s.width || 1280, height: s.height || 860, minWidth: 560, minHeight: 420,
    title: 'Folio', backgroundColor: '#141518', show: false, autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false}
  });
  if (s.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', saveState);
  win.webContents.setWindowOpenHandler(({url}) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return {action: 'deny'};
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('folio://')) { e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
  });
  win.webContents.on('did-start-loading', () => { rendererReady = false; });
  win.loadURL('folio://app/index.html');
}

ipcMain.on('folio:ready', () => {
  rendererReady = true;
  const p = pending; pending = [];
  sendFiles(p);
});
ipcMain.on('folio:fullscreen', (e, on) => { if (win) win.setFullScreen(!!on); });

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  pending.push(...pdfArgs(process.argv));
  app.on('second-instance', (e, argv) => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
    sendFiles(pdfArgs(argv));
  });
  app.on('open-file', (e, p) => { e.preventDefault(); sendFiles([p]); });
  app.whenReady().then(() => {
    protocol.handle('folio', req => {
      const u = new URL(req.url);
      if (u.host === 'file') {
        const tok = u.pathname.replace(/^\/+/, '');
        const p = tokens.get(tok);
        tokens.delete(tok);
        if (!p) return new Response('Not found', {status: 404});
        return net.fetch(pathToFileURL(p).toString());
      }
      if (u.host !== 'app') return new Response('Not found', {status: 404});
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      const full = path.normalize(path.join(APP_DIR, rel));
      if (!full.startsWith(APP_DIR)) return new Response('Not found', {status: 404});
      return net.fetch(pathToFileURL(full).toString());
    });
    Menu.setApplicationMenu(null);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
