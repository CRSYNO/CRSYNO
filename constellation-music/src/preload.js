const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  openAudio: () => ipcRenderer.invoke('open-audio'),
  openLrc: () => ipcRenderer.invoke('open-lrc'),
  searchLyrics: q => ipcRenderer.invoke('search-lyrics', q),
  onNpError: cb => ipcRenderer.on('np-error', (_, d) => cb(d)),
  setOnTop: v => ipcRenderer.invoke('set-on-top', v),
  startNowPlaying: () => ipcRenderer.invoke('start-now-playing'),
  onNowPlaying: cb => ipcRenderer.on('now-playing', (_, d) => cb(d))
});
