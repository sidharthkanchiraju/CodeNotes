const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { Workspace } = require('../public/workspace')
const { PythonJobs } = require('../public/python')
const { paragraph } = require('../public/documents')

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdcn-tabs-'))
  const file = name => path.join(dir, name)
  const events = [], errors = [], choices = []
  const ui = {
    unsaved: async () => choices.shift() || 'cancel',
    error: msg => errors.push(msg), destination: async () => ui.target,
    restore: async () => true, conflict: async () => false
  }
  const workspaces = []
  const start = async () => {
    const workspace = new Workspace({ dir, ui, notify: event => events.push(event) })
    workspaces.push(workspace)
    await workspace.initialize()
    return workspace
  }
  const workspace = await start()
  t.after(async () => {
    await Promise.all(workspaces.map(w => w.flush()))
    await fs.rm(dir, { recursive: true, force: true })
  })
  return { workspace, start, dir, file, ui, errors, choices, events }
}

const type = (tab, text) => tab.applyOperations(tab.id, tab.revision,
  [{ type: 'insert_text', path: [0, 0], text, offset: 0 }])

test('independent edits, paths and revisions, metadata-only switching and targeted saves', async t => {
  const { workspace: w, file, ui, events } = await fixture(t)
  const a = w.active
  type(a, 'first')
  await w.command('new')
  const b = w.active
  type(b, 'second')
  type(a, 'late ')
  assert.notEqual(a.id, b.id)
  assert.equal(a.revision, 2)
  assert.equal(b.revision, 1)
  ui.target = file('saved.json')
  assert.ok(await w.command('save', a.id))
  assert.equal(w.active, b)
  assert.ok(b.dirty && !a.dirty)
  assert.deepEqual(JSON.parse(await fs.readFile(ui.target)), [paragraph('late first')])
  await w.command('select', a.id)
  assert.ok(events.at(-1).tabs.every(tab => !tab.value))
  assert.equal(w.refresh, 1)
})

test('Open focuses existing tabs and Save As cannot overwrite another open file', async t => {
  const { workspace: w, file, ui, errors } = await fixture(t)
  const target = file('note.md')
  await fs.writeFile(target, 'original')
  const blank = w.active
  await w.command('open', target)
  const note = w.active
  type(note, 'draft ')
  await w.command('select', blank.id)
  ui.target = target
  assert.equal(await w.command('saveAs'), false)
  assert.match(errors[0], /another tab/)
  await w.command('open', target)
  assert.equal(w.active, note)
  assert.equal(w.sessions.size, 2)
  assert.ok(w.active.dirty)
  assert.equal(await fs.readFile(target, 'utf8'), 'original')
})

test('inactive close prompts only its owner, closing the last tab leaves an empty workspace', async t => {
  const { workspace: w, choices } = await fixture(t)
  const a = w.active
  type(a, 'draft')
  await w.command('new')
  const b = w.active
  assert.equal(await w.command('closeTab', a.id), false)
  choices.push('discard')
  assert.ok(await w.command('closeTab', a.id))
  assert.equal(w.active, b)
  assert.ok(!w.sessions.has(a.id))
  assert.ok(await w.command('closeTab', b.id))
  assert.equal(w.activeId, null)
  await w.command('new')
  assert.ok(w.active && w.active.id !== a.id)
})

test('cancel midway through quit preserves earlier discards and recovery restores independent copies', async t => {
  const { workspace: w, start, choices, dir } = await fixture(t)
  type(w.active, 'alpha')
  await w.command('new')
  type(w.active, 'beta')
  await w.flush()
  choices.push('discard', 'cancel')
  assert.equal(await w.closeAll(), false)
  assert.equal((await fs.readdir(dir)).length, 2)
  const restored = await start()
  assert.deepEqual([...restored.sessions.values()].map(s => s.doc.value[0].children[0].text).sort(), ['alpha', 'beta'])
  assert.ok([...restored.sessions.values()].every(s => s.dirty && !s.doc.file))
  choices.push('discard', 'discard')
  assert.ok(await restored.closeAll())
  assert.deepEqual(await fs.readdir(dir), [])
})

test('a late read cannot steal focus after a newer selection', async t => {
  const { workspace: w, file } = await fixture(t)
  let release
  const pending = w.command('open', file('old.txt'), () => new Promise(resolve => { release = resolve }))
  await w.command('new')
  release()
  assert.equal(await pending, false)
  assert.equal(w.sessions.size, 2)
})

test('independent Python results, stop ownership and timeout', async t => {
  const { dir } = await fixture(t)
  const jobs = new PythonJobs({ cwd: dir })
  t.after(() => jobs.dispose())
  const a = jobs.run('a', 'a1', 'print(101)')
  const b = jobs.run('b', 'b1', 'print(202)')
  jobs.cancel('a', 'b1')
  assert.equal((await a).stdout.trim(), '101')
  assert.equal((await b).stdout.trim(), '202')
  const c = jobs.run('a', 'a2', 'import time; time.sleep(3)')
  jobs.dispose('a')
  assert.equal((await c).status, 'cancelled')
  jobs.timeout = 50
  assert.equal((await jobs.run('b', 'b2', 'import time; time.sleep(3)')).status, 'timeout')
  assert.equal(jobs.jobs.size, 0)
})

test('a new file and its canonical path resolve to one tab even under a symlinked directory', async t => {
  const { workspace: w, file, ui, dir } = await fixture(t)
  await fs.symlink(dir, file('alias'), 'dir')
  ui.target = file('alias/new.json')
  const owner = w.active
  type(owner, 'saved')
  assert.ok(await w.command('save'))
  type(owner, 'later ')
  await w.command('open', file('new.json'))
  assert.equal(w.sessions.size, 1)
  assert.equal(w.active, owner)
  assert.equal(w.active.dirty, true)
})
