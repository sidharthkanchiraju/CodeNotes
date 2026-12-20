// Use a disposable profile across two real Electron processes. The first
// deliberately exits with a dirty document. The second recovers it.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mdcn-desktop-'))
  try {
    for (const stage of ['edit', 'restore']) {
      const run = spawnSync(require('electron'), ['--user-data-dir=' + profile, __filename], {
        stdio: 'inherit', timeout: 30000, env: { ...process.env, MDCN_PROFILE: profile, MDCN_STAGE: stage }
      })
      if (run.error) throw run.error
      assert.equal(run.status, 0)
      const draft = path.join(profile, 'draft-v1.json')
      assert.equal(fs.existsSync(draft), stage === 'edit')
    }
    console.log('PASS Quit saved recovered content and cleared the draft')
    const saved = fs.readFileSync(path.join(profile, 'Documents', 'MDCodeNotes', 'recovered.json'), 'utf8')
    assert.match(saved, /Crash draft/)
  } finally {
    fs.rmSync(profile, { recursive: true, force: true })
  }
} else {
  const { app, Menu, dialog, session, ipcMain } = require('electron')
  const profile = process.env.MDCN_PROFILE
  assert.ok(profile && process.argv.includes('--user-data-dir=' + profile))
  const root = path.join(profile, 'Documents', 'MDCodeNotes')
  const file = name => path.join(root, name)
  const draft = path.join(profile, 'draft-v1.json')
  fs.mkdirSync(file('Folder'), { recursive: true })
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
  app.setPath('documents', path.dirname(root))
  const read = name => fs.readFileSync(file(name), 'utf8')
  const put = (name, data) => fs.writeFileSync(file(name), data)
  const messages = []
  let choice = 2
  let destination
  dialog.showMessageBox = async (_, options) => {
    messages.push(options.message)
    return { response: options.message.startsWith('Recover') ? 0 : choice }
  }
  dialog.showSaveDialog = async () => destination ? { filePath: file(destination) } : { canceled: true }
  dialog.showOpenDialog = async () => ({ filePaths: [file('A.txt')] })
  Object.defineProperty(app, 'isPackaged', { value: true })
  app.whenReady().then(() => {
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true })
    )
  })
  app.once('browser-window-created', (_, win) => {
    win.hide()
    win.webContents.once('did-finish-load', () => run(win).catch(error => {
      console.error(error, messages)
      app.exit(1)
    }))
  })
  // Exercise the installed production handlers. Catch accidental full-value
  // updates or silent resyncs even if the resulting file looks correct.
  const handler = ipcMain.handle.bind(ipcMain)
  let runs = 0
  let batches = 0
  let resyncs = 0
  let holdAck
  ipcMain.handle = (name, fn) => handler(name, (event, ...args) => {
    if (name === 'run-command') runs++
    if (name === 'resync') resyncs++
    if (name === 'edit') {
      const [, revision, ops] = args
      assert.equal(args.length, 3)
      assert.ok(Number.isSafeInteger(revision))
      assert.ok(ops.length && ops.every(op => op.path && op.type !== 'set_selection'))
      batches++
      if (holdAck) {
        const result = fn(event, ...args)
        return holdAck.then(() => result)
      }
    }
    return fn(event, ...args)
  })
  require('../public/electron')

  async function run(win) {
    const wc = win.webContents
    const js = code => wc.executeJavaScript(code)
    const editor = 'document.querySelector("[data-slate-editor]")'
    const text = () => js(editor + '?.innerText')
    const saved = () => js('window.electronAPI.getSaved().then(s => s.value)')
    const click = name => js(`Array.from(document.querySelectorAll('button,[role=treeitem]'))
      .find(el => (el.getAttribute('aria-label') || el.title || el.textContent) === ${JSON.stringify(name)}).click()`)
    const menu = label => Menu.getApplicationMenu().items.find(item => item.label === 'File')
      .submenu.items.find(item => item.label === label).click()
    const insert = async value => {
      await js(editor + '.focus()')
      wc.insertText(value)
    }
    const until = async (label, condition) => {
      for (let i = 0; i < 100; i++) {
        if (await condition()) { console.log('PASS', label); return }
        await wait(30)
      }
      throw Error(label + ' timed out')
    }
    const cancel = async action => {
      const before = messages.length
      action()
      await until('Unsaved prompt appeared', () => messages.length > before)
      await wait(80)
      assert.ok(!win.isDestroyed())
      assert.equal(await saved(), false)
    }
    await until('Packaged editor opens', () => js('!!' + editor))
    if (process.env.MDCN_STAGE === 'restore') {
      assert.ok(messages.some(m => m.startsWith('Recover')))
      assert.match(await text(), /Crash draft/)
      assert.equal(await saved(), false)
      console.log('PASS Recovery restores a dirty draft after a process exit')
      destination = 'recovered.json'
      choice = 0
      app.quit()
      return
    }
    // Exercise only a hard-coded harmless program and only inside this profile.
    const python = spawnSync('python3', ['--version']).status === 0
    if (python) {
      const script = await js(`window.api.saveFile('script.py', 'print(101+202)')`)
      assert.equal(script.path, path.join(profile, 'script.py'))
      const output = await js('window.api.runCommand(' + JSON.stringify('python3 "' + script.path + '"') + ')')
      assert.equal(output.stdout.trim(), '303')
      console.log('PASS Existing Python bridge runs a disposable local script')
    }
    const rich = [
      { type: 'blockquote', children: [{ text: 'quoted', italic: true }] },
      { type: 'numbered-list', children: [
        { type: 'list-item', children: [{ text: 'item', code: true }] }
      ] },
      { type: 'code', language: 'javascript', children: [{ text: 'const x = 42' }] }
    ]
    put('rich.json', JSON.stringify(rich))
    put('script.json', JSON.stringify([{ type: 'code', children: [{ text: 'print(101+202)' }] }]))
    put('A.txt', 'Alpha')
    put('Folder/child.md', 'child')
    put('empty.txt', '')
    put('bad.json', '[1,2,3]')
    put('plain.md', '# Hello')
    await click('Refresh')
    await until('Refresh lists new notes', () => js('document.body.innerText.includes("A.txt")'))
    await click('Folder')
    await until('Expanded folder shows child', () => js('document.body.innerText.includes("child.md")'))
    await click('script.json')
    const runButton = 'document.querySelector(".mdn-code__run")'
    await until('Legacy code defaults to runnable Python', () => js('!!' + runButton))
    const before = runs
    await js(runButton + '.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 2 }))')
    await wait(150)
    assert.equal(runs, before)
    console.log('PASS Secondary click does not run code')
    if (python) {
      await js(runButton + '.click()')
      await until('Run displays Python output', () => js('document.querySelector(".mdn-output__stream")?.textContent === "303"'))
      assert.equal(runs, before + 1)
      assert.equal(await saved(), true)
    }
    await click('rich.json')
    const listText = editor + '.querySelector("ol li code [data-slate-string]")'
    await until('Rich note renders quote, list, inline code and language', () => js(
      `!!${listText} && !!${editor}.querySelector("blockquote em") &&
        ${editor}.querySelector("pre select")?.value === "javascript"`))
    await js(`${editor}.focus(); window.getSelection().collapse(${listText}.firstChild, 4)`)
    await wait(100)
    wc.insertText('!')
    await until('Nested list typing reaches the dirty indicator', () => js(
      `${listText}.textContent === 'item!' && !!document.querySelector('.mdn-save[data-state=unsaved]')`))
    await js(`{ const select = ${editor}.querySelector('pre select')
      select.value = 'typescript'
      select.dispatchEvent(new Event('change', { bubbles: true })) }`)
    await until('Language picker updates the code cell', () => js(
      `${editor}.querySelector('pre').dataset.language === 'typescript'`))
    await click('Save')
    await until('Header Save clears the dirty indicator', saved)
    rich[1].children[0].children[0].text += '!'
    rich[2].language = 'typescript'
    assert.deepEqual(JSON.parse(read('rich.json')), rich)
    await click('New note')
    await until('Tab New clears rich content', async () => !(await text()).trim())
    await click('rich.json')
    await until('Reopening preserves the list, marks and language', () => js(
      `${listText}?.textContent === 'item!' && ${editor}.querySelector('pre select')?.value === 'typescript'`))
    assert.equal(resyncs, 0)
    menu('Open...')
    await until('Native Open selects file', async () => (await text()) === 'Alpha')
    assert.equal(await saved(), true)
    await click('bad.json')
    await until('Invalid document shows error', () => messages.some(m => m.includes('Invalid note')))
    assert.equal(await text(), 'Alpha')
    await click('empty.txt')
    await until('Empty text opens', async () => !(await text()).trim())
    await click('plain.md')
    await until('Markdown opens', async () => (await text()) === '# Hello')
    let release
    holdAck = new Promise(resolve => { release = resolve })
    await insert('edited')
    await until('Typing marks dirty', async () => !(await saved()))
    await insert('buffered')
    await until('Second edit buffered', async () => (await text()).includes('buffered'))
    menu('Save')
    await wait(100)
    assert.equal(read('plain.md'), '# Hello')
    holdAck = null
    release()
    await until('Save waits for pending IPC and includes the final edit', () => read('plain.md').includes('buffered'))
    await until('Save keeps Markdown text', () => read('plain.md').includes('edited') && !read('plain.md').startsWith('['))
    await until('Save clears dirty flag', saved)
    menu('New')
    await until('New starts blank', async () => !(await text()).trim())
    await insert('Unique draft')
    await until('New document edit registered', async () => !(await saved()))
    destination = 'new.json'
    menu('Save')
    await until('Save creates new file and updates Explorer', () => js('document.body.innerText.includes("new.json")'))
    assert.match(read('new.json'), /Unique draft/)
    assert.match(read('plain.md'), /edited/)
    await insert('More')
    await until('Second edit registered', async () => !(await saved()))
    await cancel(() => menu('New'))
    await cancel(() => menu('Open...'))
    await cancel(() => win.close())
    await cancel(() => app.quit())
    console.log('PASS New, Open, window close and quit all honor Cancel')
    assert.ok(batches >= 3)
    assert.equal(resyncs, 0)
    console.log('PASS Renderer transmits incremental edits without full resyncs')
    destination = 'copy.json'
    menu('Save As...')
    await until('Save As writes a separate file', () => fs.existsSync(file('copy.json')) && read('copy.json').includes('More'))
    assert.ok(!read('new.json').includes('More'))
    await insert('unsaved')
    await until('Edit after Save As registered', async () => !(await saved()))
    choice = 1
    if (process.platform === 'darwin') {
      const nextWindow = new Promise(resolve => app.once('browser-window-created', (_, next) => {
        next.hide()
        next.webContents.once('did-finish-load', () => resolve(next))
      }))
      win.close()
      await until('Discard closes the dirty window', () => win.isDestroyed())
      app.emit('activate')
      const fresh = await nextWindow
      const execute = code => fresh.webContents.executeJavaScript(code)
      await until('Reopened window starts blank', () => execute(editor + '?.innerText.trim() === ""'))
      await execute(editor + '.focus()')
      fresh.webContents.insertText('New window')
      await until('Reopened edit reaches main', () => execute('window.electronAPI.getSaved().then(s => !s.value)'))
      destination = 'fresh.json'
      menu('Save')
      await until('Reopened Save prompts for a fresh destination', () => fs.existsSync(file('fresh.json')))
      assert.ok(!read('copy.json').includes('New window'))
      await execute(editor + '.focus()')
      fresh.webContents.insertText('Crash draft')
      await until('Recovery snapshot reaches disk', () => fs.existsSync(draft) && fs.readFileSync(draft, 'utf8').includes('Crash draft'))
      app.exit(0)
      return
    }
    menu('New')
    await until('Discard starts a clean note', async () => !(await text()).trim() && await saved())
    await insert('Crash draft')
    await until('Recovery snapshot reaches disk', () => fs.existsSync(draft) && fs.readFileSync(draft, 'utf8').includes('Crash draft'))
    app.exit(0)
  }
}
