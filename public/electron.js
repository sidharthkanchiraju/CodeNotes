const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const { PythonJobs } = require('./python')
const { extensions, assertInside, listDirectory } = require('./documents')
const { Workspace } = require('./workspace')

app.name = 'MDCodeNotes'
let current
let quitting = false

function dialogs(win, workspace) {
  const filters = [
    { name: 'MDCodeNotes', extensions: ['json'] },
    { name: 'Text and Markdown', extensions: extensions.slice(1) }
  ]
  const ask = async (message, buttons, detail = '', cancelId = buttons.length - 1) => {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', message, detail, buttons, defaultId: 0, cancelId
    })
    return response
  }
  return {
    error: message => {
      if (!win.isDestroyed()) dialog.showMessageBox(win, { type: 'error', message, buttons: ['OK'] })
    },
    restore: async name => (await ask('Recover unsaved changes from ' + name + '?',
      ['Restore', 'Discard'], 'Restore opens an untitled copy.', 0)) === 0,
    unsaved: async name => ['save', 'discard', 'cancel'][await ask('Save changes to ' + name + '?',
      ['Save', 'Discard', 'Cancel'], 'Discarding will remove the recovery draft.')],
    conflict: async () => (await ask('This file changed or was removed outside MDCodeNotes.',
      ['Save a Copy', 'Cancel'], 'Choose a different filename to keep both versions.')) === 0,
    richCopy: async () => (await ask('Save a rich-text copy?', ['Save as JSON', 'Cancel'],
      'Plain text cannot preserve your formatting. The original file will stay unchanged.')) === 0,
    open: async () => {
      const result = await dialog.showOpenDialog(win, {
        defaultPath: workspace(), properties: ['openFile'], filters: [{ name: 'Notes', extensions }, { name: 'Import UTF-8 text', extensions: ['*'] }]
      })
      if (!result.canceled) return result.filePaths[0]
    },
    destination: async (file, rich) => {
      const dir = file ? path.dirname(file) : workspace()
      const base = file ? path.parse(file).name : 'Untitled'
      const name = file && !rich ? path.basename(file) : base + '.json'
      const result = await dialog.showSaveDialog(win, {
        defaultPath: path.join(dir, name), filters: rich ? filters.slice(0, 1) : filters,
        properties: ['showOverwriteConfirmation', 'createDirectory']
      })
      if (!result.canceled && result.filePath) {
        return result.filePath
      }
    }
  }
}

async function finishClose(ctx) {
  if (ctx.closing || ctx !== current) return
  ctx.closing = true
  if (ctx.initializing) await ctx.initializing
  const allowed = await ctx.tabs.closeAll()
  if (!allowed) {
    ctx.closing = false
    quitting = false
    ctx.tabs.notify(ctx.tabs.state())
    return
  }
  ctx.win.destroy()
  if (quitting) app.quit()
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200, height: 800, minWidth: 560, minHeight: 390,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#1e1e1e',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  })
  const root = path.join(app.getPath('documents'), 'MDCodeNotes')
  const ctx = { win, workspace: root, ready: false, closing: false }
  current = ctx
  const ui = dialogs(win, () => ctx.workspace)
  const dir = app.getPath('userData')
  ctx.jobs = new PythonJobs({ cwd: dir })
  ctx.title = () => {
    const note = ctx.tabs.active?.state()
    win.setTitle(note ? (note.dirty ? '* ' : '') + note.name + ' — MDCodeNotes' : 'MDCodeNotes')
  }
  ctx.tabs = new Workspace({
    ui, dir, dispose: id => ctx.jobs.dispose(id),
    notify: state => {
      if (ctx.closing || win.isDestroyed()) return
      ctx.title()
      if (ctx.ready && !win.webContents.isCrashed()) win.webContents.send('document-state', state)
    }
  })
  win.on('page-title-updated', event => event.preventDefault())
  win.on('close', event => {
    event.preventDefault()
    if (ctx.closing) return
    // Let pending renderer edits reach the main process before deciding.
    if (ctx.ready && !win.webContents.isCrashed()) win.webContents.send('request-command', 'close')
    else if (ctx.initializing) finishClose(ctx)
    else {
      // No renderer session yet. Keep any existing recovery file.
      win.destroy()
      if (quitting) app.quit()
    }
  })
  win.on('blur', () => ctx.tabs.flush())
  win.on('closed', () => { ctx.jobs.dispose(); if (ctx === current) current = null })
  win.webContents.on('render-process-gone', () => {
    ctx.ready = false
    ctx.jobs.dispose()
    ctx.tabs.flush()
  })
  win.webContents.on('did-start-loading', () => { ctx.ready = false })
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (app.isPackaged) win.loadFile(path.join(__dirname, '..', 'build', 'index.html'))
  else win.loadURL(process.env.ELECTRON_START_URL || 'http://localhost:3000')
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!current || event.sender !== current.win.webContents || event.senderFrame !== event.sender.mainFrame) {
      if (channel === 'read-directory' && (!current || event.sender.isDestroyed())) {
        return { success: false, error: 'Window closed' }
      }
      throw new Error('Unknown window')
    }
    return fn(current, ...args)
  })
}

handle('initialize', async (ctx, legacy) => {
  ctx.initializing ??= ctx.tabs.initialize(legacy)
  const consumed = await ctx.initializing
  ctx.ready = true
  const state = ctx.tabs.state(true)
  ctx.title()
  if (ctx.openWhenReady) {
    ctx.openWhenReady = false
    setImmediate(() => { if (current === ctx) ctx.tabs.command('open') })
  }
  return { state, consumed }
})
handle('edit', (ctx, id, base, operations) => ctx.tabs.sessions.get(id)?.applyOperations(id, base, operations) ?? { status: 'stale' })
handle('resync', (ctx, id, base, value) => ctx.tabs.sessions.get(id)?.resync(id, base, value) ?? { status: 'stale' })
handle('close-ready', (ctx, ready) => {
  if (ready) return finishClose(ctx)
  quitting = false
  return false
})
handle('get-saved', ctx => ({ success: true, value: !ctx.tabs.active?.dirty }))
handle('command', async (ctx, action, file) => {
  if (!ctx.ready || ctx.closing || !['new', 'open', 'save', 'saveAs', 'select', 'closeTab'].includes(action)) return false
  return ctx.tabs.command(action, file, target => assertInside(ctx.workspace, path.dirname(target)))
})

handle('workspace', async (ctx, choose) => {
  if (choose) {
    const result = await dialog.showOpenDialog(ctx.win, { properties: ['openDirectory'] })
    if (result.canceled) return null
    ctx.workspace = result.filePaths[0]
  }
  return ctx.workspace
})
handle('read-directory', async (ctx, folder) => {
  try {
    const files = await listDirectory(ctx.workspace, folder)
    return { success: true, files }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

handle('run-python', (ctx, tab, job, code) => {
  if (!ctx.ready || ctx.closing || !ctx.tabs.sessions.has(tab)) throw Error('Note closed')
  return ctx.jobs.run(tab, job, code)
})
handle('cancel-python', (ctx, tab, job) => ctx.jobs.cancel(tab, job))

function menu() {
  const command = (label, key, action) => ({
    label, accelerator: 'CmdOrCtrl+' + key,
    click: () => {
      if (!current) {
        if (!['new', 'open'].includes(action)) return
        createWindow()
        if (action === 'open') current.openWhenReady = true
      } else if (current.ready && !current.closing) current.win.webContents.send('request-command', action)
    }
  })
  return Menu.buildFromTemplate([
    { label: 'MDCodeNotes', submenu: [
      { role: 'about' }, { type: 'separator' }, { role: 'services' }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }
    ] },
    { label: 'File', submenu: [
      command('New', 'N', 'new'), command('Open...', 'O', 'open'),
      command('Save', 'S', 'save'), command('Save As...', 'Shift+S', 'saveAs'),
      command('Close Tab', 'W', 'closeTab'), { role: 'close', accelerator: 'CmdOrCtrl+Shift+W' }
    ] },
    { label: 'Edit', submenu: [
      command('Undo', 'Z', 'undo'), command('Redo', 'Shift+Z', 'redo'), { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }
    ] }
  ])
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => current?.win.focus())
  app.whenReady().then(async () => {
    const folder = path.join(app.getPath('documents'), 'MDCodeNotes')
    // Explorer reports startup errors and still permits choosing another directory.
    await fs.mkdir(folder, { recursive: true }).catch(error => console.error(error))
    Menu.setApplicationMenu(menu())
    createWindow()
    app.on('activate', () => { if (!current) createWindow() })
  })
  app.on('before-quit', event => {
    if (!current) return
    event.preventDefault()
    quitting = true
    current.win.close()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !quitting) app.quit()
  })
}
