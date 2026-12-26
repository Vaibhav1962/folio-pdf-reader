const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('folioDesktop', {
  onOpen(cb) { ipcRenderer.on('folio:open', (e, f) => cb(f)); },
  onError(cb) { ipcRenderer.on('folio:error', (e, m) => cb(m)); },
  ready() { ipcRenderer.send('folio:ready'); }
});
