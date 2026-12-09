const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  openAudio: () => ipcRenderer.invoke('open-audio'),
  openLrc: () => ipcRenderer.invoke('open-lrc')
});
