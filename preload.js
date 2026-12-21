const { contextBridge, ipcRenderer } = require('electron');
const CH = require('./shared/ipc-channels');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,

  pickFile: () => ipcRenderer.invoke(CH.PICK_FILE),
  readFile: (filePath) => ipcRenderer.invoke(CH.READ_FILE, filePath),
  savePng: (bytes, defaultName) => ipcRenderer.invoke(CH.SAVE_PNG, { bytes, defaultName }),

  // Меню «Файл → Открыть…»: main → renderer, без payload
  onTriggerOpen: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(CH.TRIGGER_OPEN, listener);
    return () => ipcRenderer.removeListener(CH.TRIGGER_OPEN, listener);
  },

  // Резерв: если main пришлёт payload (путь/данные) — renderer получит его
  onOpenFile: (cb) => {
    const listener = (_evt, payload) => cb(payload);
    ipcRenderer.on(CH.OPEN_FILE, listener);
    return () => ipcRenderer.removeListener(CH.OPEN_FILE, listener);
  }
});
