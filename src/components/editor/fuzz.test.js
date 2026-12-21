// Random editing sessions. After every step the note must still satisfy the
// schema the main process enforces, and the main process must reach the same
// value from the operations alone. An invalid note cannot be saved.
import { createEditor, Editor, Node, Transforms } from 'slate'
import { withReact } from 'slate-react'
import { withCodeBlocks } from '../../editorChanges'
import { BLOCK, MARKS } from './schema'
import { insertCodeBlock, toggleBlock, toggleMark } from './commands'
import { handleEditorKeyDown } from './keyboard'
import { replay } from '../../../public/operations'
import { validate } from '../../services/schema'

const text = (type, value) => ({ type, children: [{ text: value }] })
const list = (type, ...items) => ({ type, children: items.map(item => text('list-item', item)) })
const START = [
  text('heading1', 'Title'), text('paragraph', 'Some words here'), list('bulleted-list', 'a', 'bb', ''),
  { type: 'code', language: 'python', children: [{ text: 'def f():\n    return 1\n' }] }, text('blockquote', 'quote'),
  list('numbered-list', 'one'), text('paragraph', ''), { type: 'code', language: 'plain', children: [{ text: '' }] }, text('paragraph', 'end')
]
// The last three imitate the clipboards of other Slate-based apps.
const FRAGMENTS = [
  [text('paragraph', 'p1'), list('bulleted-list', 'x', 'y')], [list('numbered-list', 'n1', 'n2'), text('heading2', 'h')],
  [{ type: 'code', language: 'json', children: [{ text: '{\n}' }] }], [text('list-item', 'loose')], [text('heading3', 'h3')],
  [{ type: 'line', id: 7, children: [{ text: 'foreign', underline: true, bold: 1 }] }],
  [{ type: 'bulleted-list', children: [{ type: 'list-item', children: [text('paragraph', 'deep'), list('bulleted-list', 'deeper')] }] }],
  [{ type: 'table', children: [{ type: 'row', children: [text('paragraph', 'cell'), { type: 'code', language: 'cobol', children: [{ text: 'c' }] }] }] }, { text: 'bare' }, null, { type: 'x' }]
]

function random(seed) {
  return n => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return Math.floor((seed / 0x7fffffff) * n) % n
  }
}

const key = (editor, name, extra) => handleEditorKeyDown(editor, { key: name, code: '', preventDefault() {}, ...extra })

function actions(editor, pick) {
  const point = () => {
    const texts = Array.from(Node.texts(editor))
    const [node, path] = texts[pick(texts.length)]
    return { path, offset: pick(node.text.length + 1) }
  }
  const type = () => Object.values(BLOCK).filter(t => t !== BLOCK.LIST_ITEM)[pick(8)]
  return [
    () => Transforms.select(editor, point()),
    () => Transforms.select(editor, { anchor: point(), focus: point() }),
    () => editor.insertText(['a', ' ', '`', '#', '-', '1.', '>', '```', '\n', 'word'][pick(10)]),
    () => editor.insertBreak(),
    () => editor.insertSoftBreak(),
    () => editor.deleteBackward(['character', 'word'][pick(2)]),
    () => editor.deleteForward(['character', 'word'][pick(2)]),
    () => editor.deleteFragment(),
    () => toggleBlock(editor, type()),
    () => toggleMark(editor, MARKS[pick(MARKS.length)]),
    () => insertCodeBlock(editor, 'bash'),
    () => editor.insertFragment(FRAGMENTS[pick(FRAGMENTS.length)]),
    () => editor.insertTextData({ getData: () => ['x', 'l1\nl2', '\n', 'a\r\n\r\nb\n'][pick(4)] }),
    () => key(editor, 'Tab', { shiftKey: !!pick(2) }),
    () => key(editor, ['ArrowUp', 'ArrowDown'][pick(2)]),
    () => editor.undo(),
    () => editor.redo()
  ]
}

test.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('random session %i stays valid, replayable and undoable', async seed => {
  const pick = random(seed * 7919)
  const editor = withCodeBlocks(withReact(createEditor()))
  editor.children = JSON.parse(JSON.stringify(START))
  Transforms.select(editor, Editor.start(editor, []))
  await Promise.resolve()
  let mirror = JSON.parse(JSON.stringify(START))
  const check = async label => {
    const batch = editor.operations.filter(op => op.type !== 'set_selection')
    try {
      validate(editor.children)
      if (batch.length) mirror = replay(mirror, batch).value
      expect(mirror).toEqual(editor.children)
      if (editor.selection) {
        for (const at of [editor.selection.anchor, editor.selection.focus]) expect(at.offset).toBeLessThanOrEqual(Node.get(editor, at.path).text.length)
      }
    } catch (error) {
      error.message = `${label}\n${error.message}\n${JSON.stringify(editor.children)}`
      throw error
    }
    await Promise.resolve()
  }
  for (let step = 0; step < 150; step++) {
    const list = actions(editor, pick)
    const n = pick(list.length)
    const before = JSON.stringify([editor.children, editor.selection])
    try { list[n]() } catch (error) {
      error.message = `step ${step} action ${list[n]} threw: ${error.message}\nfrom ${before}`
      throw error
    }
    await check(`step ${step}, action ${list[n]}\nfrom ${before}`)
  }
  while (editor.history.undos.length) { editor.undo(); await check('undo') }
  expect(editor.children).toEqual(START)
})
