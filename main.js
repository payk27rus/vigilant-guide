const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1000, minHeight: 600,
    backgroundColor: '#0a0c10', show: false, title: 'MLVLG // Просмотр логов',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url); return { action: 'deny' };
  });
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Файл', submenu: [{ label: 'Открыть…', accelerator: 'CmdOrCtrl+O', click: () => mainWindow.webContents.send('trigger-open') }, { role: 'quit' }] },
    { label: 'Вид', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] }
  ]));
}

ipcMain.handle('pick-file', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { 
    properties: ['openFile'], 
    filters: [{ name: 'Логи', extensions: ['mlg', 'csv', 'json'] }] 
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('read-file', async (evt, filePath) => {
  try {
    const data = fs.readFileSync(filePath);
    // Возвращаем Uint8Array, который без проблем превращается в File в рендерере
    return { 
      name: path.basename(filePath), 
      buffer: new Uint8Array(data) 
    };
  } catch (e) {
    console.error(e);
    return null;
  }
});

app.whenReady().then(() => { buildMenu(); createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
