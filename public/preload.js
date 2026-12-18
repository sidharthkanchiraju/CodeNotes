const { contextBridge, ipcRenderer } = require('electron')
const invoke = channel => (...args) => ipcRenderer.invoke(channel, ...args)

contextBridge.exposeInMainWorld('api', {
  saveFile: invoke('save-file-code'),
  runCommand: invoke('run-command'),
  readDirectory: invoke('read-directory'),
  workspace: invoke('workspace')
})

contextBridge.exposeInMainWorld('electronAPI', {
  initialize: invoke('initialize'),
  edit: invoke('edit'),
  command: invoke('command'),
  getSaved: invoke('get-saved'),
  onDocument: callback => {
    const listener = (_, state) => callback(state)
    ipcRenderer.on('document-state', listener)
    return () => ipcRenderer.removeListener('document-state', listener)
  }
})

ipcRenderer.on('prepare-close', () => ipcRenderer.invoke('close-ready'))
