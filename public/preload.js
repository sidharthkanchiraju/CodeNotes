const { contextBridge, ipcRenderer } = require('electron')
const invoke = channel => (...args) => ipcRenderer.invoke(channel, ...args)

const subscribe = channel => callback => {
  const listener = (_, data) => callback(data)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('api', {
  runPython: invoke('run-python'),
  cancelPython: invoke('cancel-python'),
  readDirectory: invoke('read-directory'),
  workspace: invoke('workspace')
})

contextBridge.exposeInMainWorld('electronAPI', {
  initialize: invoke('initialize'),
  edit: invoke('edit'),
  command: invoke('command'),
  getSaved: invoke('get-saved'),
  resync: invoke('resync'),
  closeReady: invoke('close-ready'),
  onCommand: subscribe('request-command'),
  onDocument: subscribe('document-state')
})
