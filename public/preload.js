const { contextBridge, ipcRenderer } = require('electron')

// Log to confirm preload is running
console.log('Preload script is running!')

contextBridge.exposeInMainWorld('api', {
  saveFile: (filename, content) => {
    console.log('saveFile called from renderer')
    return ipcRenderer.invoke('save-file-code', filename, content)
  },
  runCommand: (command) => {
    console.log('runCommand called from renderer')
    return ipcRenderer.invoke('run-command', command)
  },

  readDirectory: (path) => ipcRenderer.invoke('read-directory', path),
  readFile: (path) => ipcRenderer.invoke('read-file', path),
  writeFile: (path, content) => ipcRenderer.invoke('write-file', path, content),
  getHomePath: () => ipcRenderer.invoke('get-home-path'),
})

contextBridge.exposeInMainWorld('electronAPI', {
  saveFile: (content) => ipcRenderer.invoke('save-file', content),
  saveFileAs: (content) => ipcRenderer.invoke('save-file-as', content),
  onRequestSave: (callback) => ipcRenderer.on('request-save', callback),
  onRequestSaveAs: (callback) => ipcRenderer.on('request-save-as', callback),
  onNewDocument: (callback) => {
    ipcRenderer.on('request-new-document', callback);
  },
  setCurrentFilePath: (filePath) => ipcRenderer.invoke('set-current-file-path', filePath),
  setSaved: (saved) => ipcRenderer.invoke('set-saved', saved),
  getSaved: () => ipcRenderer.invoke('get-saved')
});

// Verify it's exposed
console.log('window.api and electronAPI should now be available')