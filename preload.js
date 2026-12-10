const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('unspoken', {
  getConfig: () => ipcRenderer.invoke('unspoken:config'),
  startSensing: () => ipcRenderer.invoke('unspoken:start'),
  stopSensing: () => ipcRenderer.invoke('unspoken:stop'),
  publishState: (state) => ipcRenderer.send('unspoken:state', state),
  onSignal: (callback) => ipcRenderer.on('unspoken:signal', (_event, name, payload) => callback(name, payload)),
  onFrame: (callback) => ipcRenderer.on('unspoken:frame', (_event, frame) => callback(frame)),
  onAccess: (callback) => ipcRenderer.on('unspoken:access', (_event, entry) => callback(entry)),
  startRecording: (minutes) => ipcRenderer.invoke('unspoken:record-start', minutes),
  stopRecording: () => ipcRenderer.invoke('unspoken:record-stop'),
  onRecordingStatus: (callback) => ipcRenderer.on('unspoken:record-status', (_event, status) => callback(status)),
});
