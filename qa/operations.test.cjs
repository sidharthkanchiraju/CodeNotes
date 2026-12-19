const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createEditor, Transforms, Editor } = require('slate')
const { DocumentSession } = require('../public/session')
const { paragraph, Recovery } = require('../public/documents')

const insert = (text, offset = 0, block = 0) => ({ type: 'insert_text', text, offset, path: [block, 0] })
const remove = (...args) => ({ ...insert(...args), type: 'remove_text' })

async function fixture(t, initial = ['']) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdcn-operation-'))
  const recovery = new Recovery(dir, assert.fail)
  const file = path.join(dir, 'save.json')
  const ui = { destination: async () => file, unsaved: async () => 'discard', error: assert.fail }
  const session = new DocumentSession({ ui, recovery, notify: () => {} })
  await session.replace({ file: null, value: initial.map(paragraph) })
  t.after(async () => {
    await recovery.flush()
    await fs.rm(dir, { recursive: true, force: true })
  })
  const apply = (...ops) => {
    const revision = session.revision
    assert.deepEqual(session.applyOperations(session.id, revision, ops), { status: 'ok', revision: revision + 1 })
  }
  return { session, recovery, file, apply }
}

test('incremental text edits preserve snapshots and track multiple dirty blocks through undo', async t => {
  const { session, apply } = await fixture(t, ['Hi', 'there', 'unchanged'])
  const initial = session.doc.value
  apply(insert('🌎', 2), insert('x', 2, 1))
  assert.equal(session.doc.value[2], initial[2])
  assert.deepEqual(initial, ['Hi', 'there', 'unchanged'].map(paragraph))
  apply(remove('🌎', 2))
  assert.ok(session.dirty)
  apply(remove('x', 2, 1))
  assert.equal(session.dirty, false)
  apply(insert('!'))
  await session.command('save')
  apply(remove('!'))
  assert.ok(session.dirty)
  apply(insert('!'))
  assert.equal(session.dirty, false)
})

test('replay real Slate formatting, normalization, splits, merges and moves exactly once', async t => {
  const { session, file, apply } = await fixture(t, ['abcd', 'second'])
  const editor = createEditor()
  editor.children = structuredClone(session.doc.value)
  const seen = new Set()
  const change = async fn => {
    fn()
    const ops = editor.operations.filter(op => op.type !== 'set_selection')
    for (const op of ops) seen.add(op.type)
    apply(...structuredClone(ops))
    assert.deepEqual(session.doc.value, editor.children)
    await Promise.resolve()
  }
  const at = offset => ({ path: [0, 0], offset })
  await change(() => {
    Transforms.select(editor, { anchor: at(1), focus: at(3) })
    Editor.addMark(editor, 'bold', true)
  })
  await change(() => Editor.removeMark(editor, 'bold'))
  await change(() => Transforms.splitNodes(editor, { at: at(2) }))
  await change(() => Transforms.mergeNodes(editor, { at: [1] }))
  assert.equal(session.dirty, false)
  await change(() => Transforms.moveNodes(editor, { at: [0], to: [1] }))
  await change(() => Transforms.setNodes(editor, { type: 'code' }, { at: [0] }))
  await change(() => Transforms.insertNodes(editor, paragraph('new'), { at: [2] }))
  await change(() => Transforms.removeNodes(editor, { at: [2] }))
  for (const type of ['move_node', 'insert_node', 'remove_node', 'split_node', 'merge_node', 'set_node']) {
    assert.ok(seen.has(type), type)
  }
  await session.command('save')
  assert.deepEqual(JSON.parse(await fs.readFile(file)), editor.children)
})

test('bad batches roll back entirely, resync checks both revision and document identity', async t => {
  const { session, apply } = await fixture(t, ['original'])
  const { id, revision } = session
  const original = session.doc.value
  for (const ops of [
    [insert('x'), remove('not present')],
    [insert('x'), insert('y', 100)],
    [insert('x'), insert('y', 0, 100)],
    [insert('x'), { type: 'remove_node', path: [0], node: paragraph('xoriginal') }],
    [{ type: 'set_selection', properties: {}, newProperties: {} }],
    [{ type: 'bogus' }], []
  ]) {
    assert.deepEqual(session.applyOperations(id, revision, ops), { status: 'resync', revision })
    assert.equal(session.doc.value, original)
    assert.equal(session.doc.value[0].children[0].text, 'original')
    assert.equal(session.dirty, false)
  }
  apply(insert('x'))
  assert.equal(session.applyOperations(id, revision, [insert('x')]).status, 'resync')
  assert.equal(session.resync(id, revision, [paragraph('stale')]).status, 'resync')
  assert.throws(() => session.resync(id, session.revision, []))
  assert.equal(session.resync(id, session.revision, [paragraph('latest')]).status, 'ok')
  await session.command('new')
  assert.equal(session.resync(id, session.revision, original).status, 'stale')
  assert.equal(session.applyOperations(id, session.revision, [insert('x')]).status, 'stale')
  assert.deepEqual(session.doc.value, [paragraph('')])
})

test('recovery waits for 500 ms of idle time and batches the last snapshot', async t => {
  const { recovery, apply } = await fixture(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  apply(insert('A'))
  t.mock.timers.tick(450)
  apply(insert('B', 1))
  t.mock.timers.tick(499)
  await recovery.pending
  assert.equal(await recovery.read(), null)
  t.mock.timers.tick(1)
  await recovery.pending
  assert.deepEqual((await recovery.read()).value, [paragraph('AB')])
})

test('continuous typing reaches the five-second deadline, then starts another batch', async t => {
  const { recovery, apply } = await fixture(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (let i = 0; i < 50; i++) {
    apply(insert('a'))
    t.mock.timers.tick(100)
  }
  await recovery.pending
  assert.deepEqual((await recovery.read()).value, [paragraph('a'.repeat(50))])
  apply(insert('b'))
  await recovery.flush()
  assert.deepEqual((await recovery.read()).value, [paragraph('b' + 'a'.repeat(50))])
})

test('saving, undoing, replacing or closing cancels pending drafts and prevents resurrection', async t => {
  const { session, recovery, apply } = await fixture(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const action of ['undo', 'save', 'new', 'close']) {
    apply(insert('a'))
    if (action === 'undo') apply(remove('a'))
    else assert.ok(await session.command(action))
    t.mock.timers.tick(6000)
    await recovery.pending
    assert.equal(await recovery.read(), null, action)
  }
})
