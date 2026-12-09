const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1200, height: 750, backgroundColor: '#05060d', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}

ipcMain.handle('open-audio', async () => {
  const r = await dialog.showOpenDialog({
    filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac'] }],
    properties: ['openFile']
  });
  if (r.canceled) return null;
  const file = r.filePaths[0];
  const base = file.replace(/\.[^.]+$/, '');
  let lrc = null;
  try { lrc = fs.readFileSync(base + '.lrc', 'utf8'); } catch {}
  return { path: file, name: path.basename(base), lrc };
});

ipcMain.handle('open-lrc', async () => {
  const r = await dialog.showOpenDialog({
    filters: [{ name: 'Lyrics', extensions: ['lrc'] }], properties: ['openFile']
  });
  return r.canceled ? null : fs.readFileSync(r.filePaths[0], 'utf8');
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
