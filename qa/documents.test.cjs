const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { DocumentSession } = require('../public/session')
const { paragraph, validate, readDocument, atomicWrite, listDirectory, Recovery } = require('../public/documents')

const value = text => [paragraph(text)]
const json = text => JSON.stringify(value(text))
async function setup(t, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdcn-test-'))
  const file = name => path.join(dir, name)
  const errors = []
  const ui = {
    error: message => errors.push(message), unsaved: async () => 'cancel',
    restore: async () => true, conflict: async () => false,
    destination: async () => undefined, richCopy: async () => false
  }
  const recovery = new Recovery(dir, ui.error)
  const session = new DocumentSession({ ui, recovery, notify: () => {}, ...options })
  t.after(async () => {
    await recovery.flush()
    await fs.rm(dir, { recursive: true, force: true })
  })
  const run = (action, name) => session.command(action, name && file(name))
  const edit = text => {
    const previous = session.doc.value[0].children[0].text
    const operations = [
      { type: 'remove_text', path: [0, 0], offset: 0, text: previous },
      { type: 'insert_text', path: [0, 0], offset: 0, text }
    ]
    assert.equal(session.applyOperations(session.id, session.revision, operations).status, 'ok')
  }
  const put = (name, data) => fs.writeFile(file(name), data)
  const get = name => fs.readFile(file(name), 'utf8')
  return { dir, ui, recovery, session, run, edit, file, put, get, errors }
}

test('New drops path and selection identity, first Save prompts and never overwrites A', async t => {
  const { put, get, run, session, ui, file, edit } = await setup(t)
  await put('A.json', json('first'))
  await run('open', 'A.json')
  assert.equal(session.dirty, false)
  const old = session.id
  assert.ok(await run('new'))
  session.resync(old, session.revision, value('late event'))
  assert.deepEqual(session.doc.value, value(''))
  assert.equal(session.dirty, false)
  edit('second')
  ui.destination = async current => { assert.equal(current, null); return file('B.json') }
  assert.ok(await run('save'))
  assert.equal(await get('A.json'), json('first'))
  assert.equal(await get('B.json'), json('second'))
})

for (const action of ['new', 'open', 'close']) {
  test(action + ' preserves changes on Cancel, canceled Save or failed Save', async t => {
    const { put, edit, session, run, ui, file, errors, recovery } = await setup(t)
    await put('B.json', json('second'))
    edit('draft')
    assert.equal(await run(action, 'B.json'), false)
    ui.unsaved = async () => 'save'
    assert.equal(await run(action, 'B.json'), false)
    ui.destination = async () => file('missing/note.json')
    assert.equal(await run(action, 'B.json'), false)
    assert.equal(errors.length, 1)
    assert.equal(session.dirty, true)
    assert.equal(session.doc.file, null)
    assert.deepEqual(session.doc.value, value('draft'))
    await recovery.flush()
    assert.deepEqual((await recovery.read()).value, value('draft'))
    ui.unsaved = async () => 'discard'
    assert.ok(await run(action, 'B.json'))
    assert.equal(await recovery.read(), null)
  })
  test(action + ' saves the draft before leaving', async t => {
    const { put, get, edit, run, ui, file, recovery } = await setup(t)
    await put('B.json', json('second'))
    edit('draft')
    ui.unsaved = async () => 'save'
    ui.destination = async () => file('draft.json')
    assert.ok(await run(action, 'B.json'))
    assert.equal(await get('draft.json'), json('draft'))
    assert.equal(await recovery.read(), null)
  })
}

test('Save As redirects future saves only after success', async t => {
  const { put, get, edit, run, ui, file, session } = await setup(t)
  await put('A.json', json('A'))
  await run('open', 'A.json')
  edit('copy')
  assert.equal(await run('saveAs'), false)
  assert.equal(session.doc.file, file('A.json'))
  ui.destination = async () => file('copy.json')
  await run('saveAs')
  edit('updated')
  await run('save')
  assert.equal(await get('A.json'), json('A'))
  assert.equal(await get('copy.json'), json('updated'))
  assert.equal(session.refresh, 2)
})

test('same-file Open after Save uses the fresh bytes', async t => {
  const { put, edit, run, ui, session } = await setup(t)
  await put('a.txt', 'old')
  await run('open', 'a.txt')
  edit('fresh')
  ui.unsaved = async () => 'save'
  await run('open', 'a.txt')
  assert.deepEqual(session.doc.value, value('fresh'))
  assert.equal(session.dirty, false)
})

test('invalid documents and stale entries leave the active path and draft intact', async t => {
  const { run, put, session, file, edit, errors } = await setup(t)
  await put('a.txt', 'hello')
  await run('open', 'a.txt')
  edit('draft')
  for (const input of ['[]', '[1,2,3]', 'oops', '{}', '[{"children":[]}]',
    '[{"children":[{"text":2}]}]', '[{"children":[{"text":"hi","bold":"no"}]}]',
    '[{"type":"unknown","children":[{"text":"X"}]}]']) {
    await put('bad.json', input)
    assert.equal(await run('open', 'bad.json'), false)
  }
  await put('binary.txt', Buffer.from([0xff]))
  await run('open', 'binary.txt')
  await run('open', 'missing.txt')
  assert.equal(errors.length, 10)
  assert.equal(session.doc.file, file('a.txt'))
  assert.deepEqual(session.doc.value, value('draft'))
  assert.ok(validate([{ children: [{ text: 'legacy' }] }]))
})

test('empty text, JSON-looking Markdown, CRLF, UTF-8 BOM and Unicode round trip', async t => {
  const { run, put, get, session } = await setup(t)
  await put('empty.txt', '')
  await run('open', 'empty.txt')
  assert.deepEqual(session.doc.value, value(''))
  await put('a.MD', '\uFEFF[1,2]\r\n☀️\r\n')
  await run('open', 'a.MD')
  assert.deepEqual(session.doc.value, value('[1,2]\n☀️\n'))
  session.resync(session.id, session.revision, [paragraph('hello'), paragraph('漢字\n')])
  await run('save')
  assert.equal(await get('a.MD'), '\uFEFFhello\r\n漢字\r\n')
})

test('formatting cannot silently flatten or turn Markdown into JSON', async t => {
  const { put, run, get, ui, file, session } = await setup(t)
  await put('a.md', '# title')
  await run('open', 'a.md')
  const rich = [{ type: 'heading1', children: [{ text: 'title', bold: true }] }]
  session.resync(session.id, session.revision, rich)
  assert.equal(await run('save'), false)
  ui.richCopy = async () => true
  ui.destination = async () => file('a.md')
  assert.equal(await run('save'), false)
  ui.destination = async () => file('a.json')
  assert.ok(await run('save'))
  assert.equal(await get('a.md'), '# title')
  assert.deepEqual(JSON.parse(await get('a.json')), rich)
})

test('external edits and deletion block overwrite and allow a copy', async t => {
  const { put, run, get, ui, file, edit, session } = await setup(t)
  await put('a.txt', 'old')
  await run('open', 'a.txt')
  edit('local')
  await put('a.txt', 'external')
  assert.equal(await run('save'), false)
  assert.equal(await get('a.txt'), 'external')
  await fs.unlink(file('a.txt'))
  assert.equal(await run('save'), false)
  assert.equal(session.dirty, true)
  ui.conflict = async () => true
  ui.destination = async () => file('copy.txt')
  assert.ok(await run('save'))
  assert.equal(await get('copy.txt'), 'local')
  await assert.rejects(fs.stat(file('a.txt')), { code: 'ENOENT' })
})

test('latest Open wins when an earlier read completes late', async t => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const { run, put, session } = await setup(t, { read: async file => {
    if (file.endsWith('slow.txt')) await gate
    return readDocument(file)
  } })
  await put('slow.txt', 'old')
  await put('fast.txt', 'latest')
  const first = run('open', 'slow.txt')
  await run('open', 'fast.txt')
  release()
  assert.equal(await first, false)
  assert.deepEqual(session.doc.value, value('latest'))
})

test('an edit during a save stays dirty and prevents closing', async t => {
  let edit
  const ctx = await setup(t, { write: async (...args) => {
    edit('newer')
    return atomicWrite(...args)
  } })
  edit = ctx.edit
  edit('first')
  ctx.ui.unsaved = async () => 'save'
  ctx.ui.destination = async () => ctx.file('saved.json')
  assert.equal(await ctx.run('close'), false)
  assert.equal(await ctx.get('saved.json'), json('first'))
  assert.equal(ctx.session.dirty, true)
  assert.deepEqual((await ctx.recovery.read()).value, value('newer'))
})

test('restart restores the newest durable draft detached and explicit discard clears it', async t => {
  const { run, put, edit, session, recovery, ui, dir, get } = await setup(t)
  await put('a.txt', 'original')
  await run('open', 'a.txt')
  for (let i = 0; i < 20; i++) edit('draft ' + i)
  await recovery.flush()
  const restarted = new DocumentSession({ ui, recovery: new Recovery(dir, ui.error), notify: () => {} })
  await restarted.initialize()
  assert.deepEqual(restarted.doc.value, session.doc.value)
  assert.equal(restarted.dirty, true)
  assert.equal(restarted.doc.file, null)
  assert.equal(await get('a.txt'), 'original')
  ui.restore = async () => false
  await new DocumentSession({ ui, recovery, notify: () => {} }).initialize()
  assert.equal(await recovery.read(), null)
})

test('legacy recovery and unreadable drafts preserve recoverable data', async t => {
  const { session, recovery, errors, dir } = await setup(t)
  await fs.writeFile(recovery.file, 'broken')
  await session.initialize(json('legacy'))
  assert.deepEqual(session.doc.value, value('legacy'))
  assert.equal(errors.length, 1)
  assert.ok((await fs.readdir(dir)).some(f => f.includes('.unreadable-')))
})

test('draft write failure reports an error and never suppresses the dirty guard', async t => {
  const { recovery, session, edit, errors, run, file } = await setup(t)
  recovery.file = file('missing/draft.json')
  edit('keep me')
  await recovery.flush()
  assert.equal(errors.length, 1)
  assert.equal(session.dirty, true)
  assert.equal(await run('new'), false)
})

test('Explorer lists nested notes and skips a broken symlink without touching its target', async t => {
  const { dir, file, put } = await setup(t)
  await fs.mkdir(file('Folder'))
  await put('Folder/child.md', '')
  await put('A.txt', '')
  await fs.symlink(file('missing'), file('dangling'))
  assert.deepEqual((await listDirectory(dir)).map(i => i.name), ['Folder', 'A.txt'])
  assert.deepEqual((await listDirectory(dir, file('Folder'))).map(i => i.name), ['child.md'])
  await assert.rejects(atomicWrite(file('dangling'), 'unsafe'))
  await assert.rejects(listDirectory(dir, path.dirname(dir)))
})

test('other UTF-8 sources open as detached copies, binary input is rejected', async t => {
  const { run, put, edit, session, get, ui, file } = await setup(t)
  await put('demo.py', 'print(42)')
  await put('binary.dat', 'A\0B')
  assert.ok(await run('open', 'demo.py'))
  assert.equal(session.doc.file, null)
  assert.deepEqual(session.doc.value, value('print(42)'))
  assert.equal(await run('open', 'binary.dat'), false)
  edit('changed')
  ui.destination = async () => file('import.txt')
  assert.ok(await run('save'))
  assert.equal(await get('demo.py'), 'print(42)')
  assert.equal(await get('import.txt'), 'changed')
})

test('legacy content is retained if recovery storage cannot write', async t => {
  const { recovery, session, file } = await setup(t)
  recovery.file = file('missing/draft.json')
  assert.equal(await session.initialize(json('legacy')), false)
  assert.equal(session.dirty, true)
})

test('a late workspace authorization cannot reopen an old document after New', async t => {
  const { session, run, file, put } = await setup(t)
  await put('old.txt', 'old')
  let release
  const gate = new Promise(resolve => { release = resolve })
  const old = session.command('open', file('old.txt'), () => gate)
  await run('new')
  release()
  assert.equal(await old, false)
  assert.deepEqual(session.doc.value, value(''))
})
