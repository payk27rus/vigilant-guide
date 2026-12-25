const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CH = {
  PICK_FILE: 'pick-file',
  READ_FILE: 'read-file',
  SAVE_PNG: 'save-png',
  SAVE_CSV: 'save-csv',
  READ_WORKER_SOURCE: 'read-worker-source',
  TRIGGER_OPEN: 'trigger-open',
  OPEN_FILE: 'open-file'
};

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,

  pickFile: () => ipcRenderer.invoke(CH.PICK_FILE),
  readFile: (filePath) => ipcRenderer.invoke(CH.READ_FILE, filePath),
  savePng: (bytes, defaultName) =>
    ipcRenderer.invoke(CH.SAVE_PNG, { bytes, defaultName }),
  saveCsv: (content, defaultName) =>
    ipcRenderer.invoke(CH.SAVE_CSV, { content, defaultName }),
  readWorkerSource: () => ipcRenderer.invoke(CH.READ_WORKER_SOURCE),

  getPathForFile: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file) || '';
      }
    } catch {}
    return (file && file.path) ? file.path : '';
  },

  onTriggerOpen: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(CH.TRIGGER_OPEN, listener);
    return () => ipcRenderer.removeListener(CH.TRIGGER_OPEN, listener);
  },

  onOpenFile: (cb) => {
    const listener = (_evt, payload) => cb(payload);
    ipcRenderer.on(CH.OPEN_FILE, listener);
    return () => ipcRenderer.removeListener(CH.OPEN_FILE, listener);
  }
});
