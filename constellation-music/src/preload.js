const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  openAudio: () => ipcRenderer.invoke('open-audio'),
  openLrc: () => ipcRenderer.invoke('open-lrc'),
  startNowPlaying: () => ipcRenderer.invoke('start-now-playing'),
  onNowPlaying: cb => ipcRenderer.on('now-playing', (_, d) => cb(d))
});
