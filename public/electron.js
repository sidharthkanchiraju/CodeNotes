const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const { execFile } = require('node:child_process')
const { extensions, assertInside, listDirectory, Recovery } = require('./documents')
const { DocumentSession } = require('./session')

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
  const allowed = await ctx.session.command('close')
  if (!allowed) {
    ctx.closing = false
    quitting = false
    return
  }
  ctx.win.destroy()
  if (quitting) app.quit()
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200, height: 800,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  })
  const root = path.join(app.getPath('documents'), 'MDCodeNotes')
  const ctx = { win, workspace: root, ready: false, closing: false }
  current = ctx
  const ui = dialogs(win, () => ctx.workspace)
  const recovery = new Recovery(app.getPath('userData'), ui.error)
  ctx.session = new DocumentSession({
    ui, recovery,
    notify: state => {
      if (win.isDestroyed()) return
      win.setTitle((state.dirty ? '* ' : '') + state.name + ' — MDCodeNotes')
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
  win.on('blur', () => recovery.flush())
  win.on('closed', () => { if (ctx === current) current = null })
  win.webContents.on('render-process-gone', () => {
    ctx.ready = false
    recovery.flush()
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
      throw new Error('Unknown window')
    }
    return fn(current, ...args)
  })
}

handle('initialize', async (ctx, legacy) => {
  ctx.initializing ??= ctx.session.initialize(legacy)
  const consumed = await ctx.initializing
  ctx.ready = true
  const state = ctx.session.state(true)
  ctx.win.setTitle((state.dirty ? '* ' : '') + state.name + ' — MDCodeNotes')
  if (ctx.openWhenReady) {
    ctx.openWhenReady = false
    setImmediate(() => { if (current === ctx) ctx.session.command('open') })
  }
  return { state, consumed }
})
handle('edit', (ctx, id, base, operations) => ctx.session.applyOperations(id, base, operations))
handle('resync', (ctx, id, base, value) => ctx.session.resync(id, base, value))
handle('close-ready', (ctx, ready) => {
  if (ready) return finishClose(ctx)
  quitting = false
  return false
})
handle('get-saved', ctx => ({ success: true, value: !ctx.session.dirty }))
handle('command', async (ctx, action, file) => {
  if (!ctx.ready || ctx.closing || !['new', 'open', 'save', 'saveAs'].includes(action)) return false
  return ctx.session.command(action, file, target => assertInside(ctx.workspace, path.dirname(target)))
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

// Compatibility for the existing code-block UI. Only launch the local script.
const script = () => path.join(app.getPath('userData'), 'script.py')
handle('save-file-code', async (ctx, filename, content) => {
  if (filename !== 'script.py') throw Error('Unknown script')
  await fs.writeFile(script(), content, 'utf8')
  return { success: true, path: script() }
})
handle('run-command', (ctx, command) => new Promise(resolve => {
  if (command !== 'python3 "' + script() + '"') throw Error('Unknown command')
  execFile('python3', [script()], { cwd: app.getPath('userData') }, (err, stdout, stderr) => {
    resolve({ success: !err, stdout, stderr: stderr || err?.message || '' })
  })
}))

function menu() {
  const command = (label, key, action) => ({
    label, accelerator: 'CmdOrCtrl+' + key,
    click: () => {
      if (!current) {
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
      command('Save', 'S', 'save'), command('Save As...', 'Shift+S', 'saveAs'), { role: 'close' }
    ] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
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
