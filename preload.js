const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (callback) => ipcRenderer.on(channel, (_event, ...args) => callback(...args));

contextBridge.exposeInMainWorld('unspoken', {
  getConfig: () => ipcRenderer.invoke('unspoken:config'),
  markOnboarded: () => ipcRenderer.invoke('unspoken:onboarded'),
  consent: () => ipcRenderer.invoke('unspoken:consent'),
  saveKey: (key) => ipcRenderer.invoke('unspoken:save-key', key),

  startSensing: () => ipcRenderer.invoke('unspoken:start'),
  stopSensing: () => ipcRenderer.invoke('unspoken:stop'),
  publishState: (state) => ipcRenderer.send('unspoken:state', state),
  setTheme: (theme) => ipcRenderer.send('unspoken:theme', theme),
  reportStatus: (status) => ipcRenderer.send('unspoken:status', status),
  onCommand: on('unspoken:command'),
  onSignal: on('unspoken:signal'),
  onFrame: on('unspoken:frame'),
  onAccess: on('unspoken:access'),
  onShared: on('unspoken:shared'),

  listAssistants: () => ipcRenderer.invoke('unspoken:assistants'),
  addAssistant: (name) => ipcRenderer.invoke('unspoken:assistant-add', name),
  revokeAssistant: (id) => ipcRenderer.invoke('unspoken:assistant-revoke', id),
  findClaude: () => ipcRenderer.invoke('unspoken:claude-homes'),
  connectClaude: (home) => ipcRenderer.invoke('unspoken:claude-connect', home),
  disconnectClaude: (home) => ipcRenderer.invoke('unspoken:claude-disconnect', home),

  startRecording: (minutes) => ipcRenderer.invoke('unspoken:record-start', minutes),
  stopRecording: () => ipcRenderer.invoke('unspoken:record-stop'),
  onRecordingStatus: on('unspoken:record-status'),

  pill: (action) => ipcRenderer.send('unspoken:pill', action),
});
