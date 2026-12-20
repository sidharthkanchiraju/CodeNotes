const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { validate, plain, serialize, readDocument, atomicWrite, Recovery } = require('../public/documents')
const { replay } = require('../public/operations')
const { LANGUAGES } = require('../src/services/schema')

const block = (type, children = [{ text: 'Example' }]) => ({ type, children })
const list = type => block(type, [block('list-item'), block('list-item', [{ text: '2', code: true }])])
const rich = [block('paragraph', [{ text: 'inline', code: true, bold: true }]),
  block('blockquote'), list('numbered-list'), list('bulleted-list'),
  ...LANGUAGES.map(({ id }) => ({ ...block('code'), language: id }))]

test('all rich structures survive disk and recovery and cannot flatten to text', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdcn-schema-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'rich.json')
  for (const node of rich) {
    assert.equal(plain([node]), false)
    assert.throws(() => serialize({ value: [node] }, 'text.md'))
  }
  await atomicWrite(file, serialize({ value: rich }, file))
  assert.deepEqual((await readDocument(file)).value, rich)
  const recovery = new Recovery(dir, assert.fail)
  await recovery.update({ name: 'rich', value: rich })
  assert.deepEqual((await recovery.read()).value, rich)
  assert.ok(validate([block(null), { children: [{ text: '' }] }, block('code')]))
})

test('reject malformed containers, unknown fields, marks and languages', () => {
  for (const node of [block('list-item'), block('bulleted-list'), block('numbered-list', [list('numbered-list')]),
    block('blockquote', [block('paragraph')]), block('paragraph', [{ text: '', code: 1 }]),
    { ...block('code'), language: 'unknown' }, { ...block('paragraph'), language: 'python' },
    { ...block('code'), output: 'ignored' }]) assert.throws(() => validate([node]))
})

test('replay nested list text operations without mutating the saved tree', () => {
  const result = replay(rich, [
    { type: 'insert_text', path: [2, 1, 0], offset: 1, text: '34' },
    { type: 'remove_text', path: [2, 1, 0], offset: 0, text: '2' }
  ])
  assert.deepEqual(result.changed, new Set([2]))
  assert.equal(rich[2].children[1].children[0].text, '2')
  assert.deepEqual(result.value[2].children[1].children[0], { text: '34', code: true })
})
