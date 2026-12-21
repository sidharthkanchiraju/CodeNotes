// Use a disposable profile across two real Electron processes. The first
// deliberately exits with a dirty document. The second recovers it.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')

const drafts = profile => fs.readdirSync(profile).filter(f => /^draft-.*\.json$/.test(f)).map(f => path.join(profile, f))

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mdcn-desktop-'))
  try {
    for (const stage of ['edit', 'restore']) {
      const run = spawnSync(require('electron'), ['--user-data-dir=' + profile, __filename], {
        stdio: 'inherit', timeout: 30000, env: { ...process.env, MDCN_PROFILE: profile, MDCN_STAGE: stage }
      })
      if (run.error) throw run.error
      assert.equal(run.status, 0)
      assert.equal(drafts(profile).length, stage === 'edit' ? 2 : 0)
    }
    console.log('PASS Quit saved recovered content and cleared the draft')
    const saved = fs.readFileSync(path.join(profile, 'Documents', 'MDCodeNotes', 'recovered.json'), 'utf8')
    assert.match(saved, /Crash draft/)
    assert.match(fs.readFileSync(path.join(profile, 'Documents', 'MDCodeNotes', 'second.json'), 'utf8'), /Second draft/)
  } finally {
    fs.rmSync(profile, { recursive: true, force: true })
  }
} else {
  const { app, Menu, dialog, session, ipcMain } = require('electron')
  const profile = process.env.MDCN_PROFILE
  assert.ok(profile && process.argv.includes('--user-data-dir=' + profile))
  const root = path.join(profile, 'Documents', 'MDCodeNotes')
  const file = name => path.join(root, name)
  const hasDraft = text => drafts(profile).some(f => fs.readFileSync(f, 'utf8').includes(text))
  fs.mkdirSync(file('Folder'), { recursive: true })
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
  app.setPath('documents', path.dirname(root))
  const read = name => fs.readFileSync(file(name), 'utf8')
  const put = (name, data) => fs.writeFileSync(file(name), data)
  const messages = []
  let choice = 2
  const answers = []
  let destination
  dialog.showMessageBox = async (_, options) => {
    messages.push(options.message)
    return { response: options.message.startsWith('Recover') ? 0 : answers.shift() ?? choice }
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
    win.webContents.on('console-message', (_, level, message) => { if (level >= 3) console.error(message.slice(0, 300)) })
    win.webContents.once('did-finish-load', () => run(win).catch(error => {
      console.error(error, messages)
      app.exit(1)
    }))
  })
  // Exercise the installed production handlers. Catch accidental full-value
  // updates or silent resyncs even if the resulting file looks correct.
  const handler = ipcMain.handle.bind(ipcMain)
  let batches = 0
  let resyncs = 0
  let holdAck
  ipcMain.handle = (name, fn) => handler(name, (event, ...args) => {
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
    const text = () => js('Array.from(document.querySelectorAll("[data-slate-string]")).map(e => e.textContent).join("")')
    const fire = (selector, name) => js('Array.from(document.querySelectorAll(' + JSON.stringify(selector) +
      ')).find(el => el.title === ' + JSON.stringify(name) + ').click()')
    const tab = name => fire('[role=tab]', name)
    const tree = name => fire('[role=treeitem]', name)
    const count = () => js('document.querySelectorAll("[role=tab]").length')
    const listed = name => js('Array.from(document.querySelectorAll("[role=treeitem]")).some(el => el.title === '+ JSON.stringify(name)+')')
    const saved = () => js('window.electronAPI.getSaved().then(s => s.value)')
    const click = name => js('Array.from(document.querySelectorAll("button")).find(b => b.getAttribute("aria-label") === ' +
      JSON.stringify(name) + ').click()')
    const menu = label => Menu.getApplicationMenu().items.find(item => item.label === (['Undo', 'Redo'].includes(label) ? 'Edit' : 'File'))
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
      throw Error(label + ' timed out. ' + (await js('document.body.innerText')).slice(0,500))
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
      assert.equal(await count(), 2)
      await until('Both recovered tabs are dirty', () => js('document.querySelectorAll(".mdn-tab.is-dirty").length === 2'))
      if (!(await text()).includes('Crash draft')) await js('document.querySelector("[role=tab][aria-selected=false]").click()')
      await until('Recovery restores the first draft', async () => (await text()).includes('Crash draft'))
      assert.equal(await saved(), false)
      destination = 'recovered.json'
      menu('Save')
      await until('First recovered note saves independently', () => fs.existsSync(file('recovered.json')) && drafts(profile).length === 1)
      await js('document.querySelector("[role=tab][aria-selected=false]").click()')
      await until('Second recovered note is intact', async () => (await text()).includes('Second draft'))
      destination = 'second.json'
      choice = 0
      app.quit()
      return
    }
    put('rich.json', JSON.stringify([
      { type: 'blockquote', children: [{ text: 'A quotation' }] },
      { type: 'bulleted-list', children: [{ type: 'list-item', children: [{ text: 'Item', code: true }] }] },
      { type: 'code', language: 'python', children: [{ text: 'import time\ntime.sleep(0.25)\nprint(101+202)' }] }
    ]))
    put('A.txt', 'Alpha')
    put('long.txt', 'First line\n' + 'A longer note\n'.repeat(120))
    put('Folder/child.md', 'child')
    put('empty.txt', '')
    put('bad.json', '[1,2,3]')
    put('plain.md', '# Hello')
    await click('Refresh')
    await until('Refresh lists new notes', () => listed('A.txt'))
    await tree('Folder')
    await until('Expanded folder shows child', () => listed('child.md'))
    menu('Open...')
    await until('Native Open selects file', async () => (await text()) === 'Alpha')
    assert.equal(await saved(), true)
    await tree('long.txt')
    await until('Long note opens', async () => (await text()).startsWith('First line'))
    await js(editor + '.focus()')
    await js('window.getSelection().collapse(document.querySelector("[data-slate-string]").firstChild, 3)')
    await wait(150)
    const canvas = 'document.querySelector(".mdn-main__canvas")'
    assert.equal(await js('window.getSelection().anchorOffset'), 3)
    await js(canvas + '.scrollTop = 410')
    await tab('A.txt')
    await until('Short note keeps its own scroll position', async () => (await text()) === 'Alpha' && await js(canvas + '.scrollTop === 0'))
    await tab('long.txt')
    await until('Long tab reactivated', async () => (await text()).startsWith('First line'))
    await wait(180)
    assert.deepEqual(await js('[' + canvas + '.scrollTop,window.getSelection().anchorOffset]'), [410, 3])
    console.log('PASS Scroll and caret restored together')
    menu('Close Tab')
    await until('Closing a clean tab returns to the previous note', async () => (await text()) === 'Alpha')
    await tree('bad.json')
    await until('Invalid document shows error', () => messages.some(m => m.includes('Invalid note')))
    assert.equal(await text(), 'Alpha')
    await tree('empty.txt')
    await until('Empty text opens', async () => !(await text()).trim())
    await tree('plain.md')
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
    assert.ok(await js('document.activeElement === ' + editor))
    wc.insertText('Unique draft')
    await until('New document edit registered', async () => !(await saved()))
    destination = 'new.json'
    menu('Save')
    await until('Save creates new file and updates Explorer', () => listed('new.json'))
    assert.match(read('new.json'), /Unique draft/)
    assert.match(read('plain.md'), /edited/)
    await insert('More')
    await until('Second edit registered', async () => !(await saved()))
    const beforeNew = await count()
    await click('New note')
    await until('New opens another tab', async () => await count() === beforeNew + 1)
    await insert('Independent')
    await until('Independent dirty tabs', () => js('document.querySelectorAll(".mdn-tab.is-dirty").length === 2'))
    const newName = await js('document.querySelector("[role=tab][aria-selected=true]").title')
    await tab('new.json')
    await until('Switching back retains unsaved text', async () => (await text()).includes('More'))
    menu('Undo')
    await until('Undo targets this tab only', async () => (await text()).includes('Unique draft') && !(await text()).includes('More'))
    menu('Redo')
    await until('Redo restores the correct tab', async () => (await text()).includes('More'))
    await tab(newName)
    await until('Other editor history is independent', async () => (await text()) === 'Independent')
    answers.push(1, 2)
    await cancel(() => app.quit())
    assert.equal(answers.length, 0)
    assert.equal(await js('document.querySelectorAll(".mdn-tab.is-dirty").length'), 2)
    await cancel(() => menu('Close Tab'))
    choice = 1
    menu('Close Tab')
    await until('Discard closes only one tab', async () => await count() === beforeNew)
    choice = 2
    await tree('new.json')
    await wait(100)
    assert.equal(await count(), beforeNew)
    assert.ok((await text()).includes('More'))
    await tree('rich.json')
    await until('Rich document renders in Slate', () => js('!!document.querySelector("li .mdn-inline-code") && !!document.querySelector("blockquote")'))
    if (spawnSync('python3', ['--version']).status === 0) {
      await js('document.querySelector(".mdn-code__run").dispatchEvent(new MouseEvent("mousedown", {bubbles:true, button:2}))')
      await wait(100)
      assert.ok(!await js('!!document.querySelector(".mdn-output")'))
      await click('Run Python code')
      await until('Python job starts', () => js('!!document.querySelector(".mdn-output[data-status=running]")'))
      await tab('new.json')
      await until('Background job stays separate', async () => (await text()).includes('More') && !await js('!!document.querySelector(".mdn-output")'))
      await tab('rich.json')
      await until('Background result returns to the originating cell', () => js('document.querySelector(".mdn-output")?.innerText.includes("303")'))
    }
    assert.equal(await js('document.querySelectorAll("[data-slate-editor]").length'), 1)
    if (process.env.MDCN_CAPTURE) fs.writeFileSync(process.env.MDCN_CAPTURE, (await wc.capturePage()).resize({width: 1150}).toPNG())
    await js(editor + '.focus()')
    await js('window.getSelection().collapse(document.querySelector("li .mdn-inline-code [data-slate-string]").firstChild, 4)')
    await wait(120)
    wc.insertText('!')
    await until('Typing in a list item retains inline code', () => js('document.querySelector("li .mdn-inline-code").textContent === "Item!"'))
    menu('Save')
    await until('Nested edit reaches the original rich note', () => read('rich.json').includes('Item!'))
    const rich = JSON.parse(read('rich.json'))
    assert.deepEqual(rich[1].children[0].children, [{ text: 'Item!', code: true }])
    assert.equal(rich[2].language, 'python')
    assert.ok(!read('rich.json').includes('303'))
    await tab('new.json')
    await until('Return to unsaved draft', async () => (await text()).includes('More'))
    await cancel(() => win.close())
    await cancel(() => app.quit())
    console.log('PASS Closing a tab, closing a window and quitting honor Cancel')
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
      await until('Reopened window starts blank', () => execute('!!document.querySelector("[data-slate-editor]") && !document.querySelector("[data-slate-string]")'))
      await execute(editor + '.focus()')
      fresh.webContents.insertText('New window')
      await until('Reopened edit reaches main', () => execute('window.electronAPI.getSaved().then(s => !s.value)'))
      destination = 'fresh.json'
      menu('Save')
      await until('Reopened Save prompts for a fresh destination', () => fs.existsSync(file('fresh.json')))
      assert.ok(!read('copy.json').includes('New window'))
      await execute(editor + '.focus()')
      fresh.webContents.insertText('Crash draft')
      await until('Recovery snapshot reaches disk', () => hasDraft('Crash draft'))
      menu('New')
      await until('New tab for second draft', () => execute('document.querySelectorAll("[role=tab]").length === 2 && !document.querySelector("[data-slate-string]")'))
      await execute(editor + '.focus()')
      fresh.webContents.insertText('Second draft')
      await until('Two drafts on disk', () => hasDraft('Second draft') && hasDraft('Crash draft'))
      app.exit(0)
      return
    }
    menu('Close Tab')
    await until('Discard closes the dirty copy', async () => await count() === beforeNew)
    menu('New')
    await until('New starts a clean note', async () => !(await text()).trim() && await saved())
    await insert('Crash draft')
    await until('Recovery snapshot reaches disk', () => hasDraft('Crash draft'))
    menu('New')
    await until('New tab for second draft', async () => !(await text()))
    await insert('Second draft')
    await until('Two drafts on disk', () => hasDraft('Second draft') && hasDraft('Crash draft'))
    app.exit(0)
  }
}
