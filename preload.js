const { contextBridge, ipcRenderer } = require('electron');

const CH = {
  READ_WORKER_SOURCE: 'read-worker-source'
  PICK_FILE: 'pick-file',
  READ_FILE: 'read-file',
  SAVE_PNG: 'save-png',
  TRIGGER_OPEN: 'trigger-open',
  OPEN_FILE: 'open-file'
};

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  readWorkerSource: () => ipcRenderer.invoke(CH.READ_WORKER_SOURCE),

  pickFile: () => ipcRenderer.invoke(CH.PICK_FILE),
  readFile: (filePath) => ipcRenderer.invoke(CH.READ_FILE, filePath),
  savePng: (bytes, defaultName) => ipcRenderer.invoke(CH.SAVE_PNG, { bytes, defaultName }),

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
