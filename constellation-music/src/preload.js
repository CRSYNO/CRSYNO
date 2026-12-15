const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  openAudio: () => ipcRenderer.invoke('open-audio'),
  openVideo: () => ipcRenderer.invoke('open-video'),
  openLrc: () => ipcRenderer.invoke('open-lrc'),
  fetchJson: u => ipcRenderer.invoke('fetch-json', u),
  searchLyrics: q => ipcRenderer.invoke('search-lyrics', q),
  onNpError: cb => ipcRenderer.on('np-error', (_, d) => cb(d)),
  setFullscreen: v => ipcRenderer.invoke('set-fullscreen', v),
  onFullscreen: cb => ipcRenderer.on('fullscreen', (_, v) => cb(v)),
  mediaControl: (a, app, title) => ipcRenderer.invoke('media-control', a, app, title),
  setOnTop: v => ipcRenderer.invoke('set-on-top', v),
  startNowPlaying: () => ipcRenderer.invoke('start-now-playing'),
  onNowPlaying: cb => ipcRenderer.on('now-playing', (_, d) => cb(d))
});
