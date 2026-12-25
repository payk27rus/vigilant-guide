const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const MAX_FILE_SIZE = 512 * 1024 * 1024;

const CH = {
  PICK_FILE: 'pick-file',
  READ_FILE: 'read-file',
  SAVE_PNG: 'save-png',
  SAVE_CSV: 'save-csv',
  READ_WORKER_SOURCE: 'read-worker-source',
  TRIGGER_OPEN: 'trigger-open',
  OPEN_FILE: 'open-file'
};

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1000, minHeight: 600,
    backgroundColor: '#0a0c10', show: false, title: 'LogEX // Просмотр логов',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Файл',
      submenu: [
        {
          label: 'Открыть…',
          accelerator: 'CmdOrCtrl+O',
          click: () => mainWindow?.webContents.send(CH.TRIGGER_OPEN)
        },
        { type: 'separator' },
        { role: 'quit', label: 'Выход' }
      ]
    },
    {
      label: 'Вид',
      submenu: [
        { role: 'reload', label: 'Перезагрузить' },
        { role: 'toggleDevTools', label: 'Инструменты разработчика' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Полный экран' }
      ]
    }
  ]));
}

ipcMain.handle(CH.PICK_FILE, async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'Логи', extensions: ['mlg', 'msl', 'csv', 'json'] },
      { name: 'Все файлы', extensions: ['*'] }
    ]
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle(CH.READ_FILE, async (_evt, filePath) => {
  try {
    if (typeof filePath !== 'string' || !filePath) {
      return { error: 'Некорректный путь к файлу' };
    }
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) return { error: 'Это не файл' };
    if (stat.size > MAX_FILE_SIZE) {
      return {
        error: `Файл слишком большой: ${(stat.size / 1048576).toFixed(0)} МБ ` +
               `(лимит ${MAX_FILE_SIZE / 1048576} МБ)`
      };
    }
    const data = await fs.promises.readFile(filePath);
    return { name: path.basename(filePath), buffer: new Uint8Array(data) };
  } catch (e) {
    console.error('[read-file]', e);
    return { error: e.message };
  }
});

ipcMain.handle(CH.SAVE_PNG, async (_evt, payload) => {
  try {
    const { bytes, defaultName } = payload || {};
    if (!bytes || bytes.length === 0) {
      return { error: 'Пустые данные изображения' };
    }
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);

    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Сохранить график как PNG',
      defaultPath: defaultName || 'chart.png',
      filters: [{ name: 'PNG изображение', extensions: ['png'] }]
    });

    if (res.canceled || !res.filePath) return { canceled: true };

    let filePath = res.filePath;
    if (!filePath.toLowerCase().endsWith('.png')) filePath += '.png';

    await fs.promises.writeFile(filePath, buf);
    return { path: filePath };
  } catch (e) {
    console.error('[save-png]', e);
    return { error: e.message };
  }
});

ipcMain.handle(CH.SAVE_CSV, async (_evt, payload) => {
  try {
    const { content, defaultName } = payload || {};
    if (typeof content !== 'string' || content.length === 0) {
      return { error: 'Пустые данные CSV' };
    }

    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Сохранить CSV',
      defaultPath: defaultName || 'export.csv',
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    });

    if (res.canceled || !res.filePath) return { canceled: true };

    let filePath = res.filePath;
    if (!filePath.toLowerCase().endsWith('.csv')) filePath += '.csv';

    await fs.promises.writeFile(filePath, content, 'utf8');
    return { path: filePath };
  } catch (e) {
    console.error('[save-csv]', e);
    return { error: e.message };
  }
});

ipcMain.handle(CH.READ_WORKER_SOURCE, async () => {
  try {
    return await fs.promises.readFile(
      path.join(__dirname, 'renderer', 'parsers', 'worker.bundle.mjs'),
      'utf8'
    );
  } catch (e) {
    console.error('[worker-source]', e);
    return '';
  }
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
