import { createEditor, Editor, Transforms } from 'slate'
import { withReact } from 'slate-react'
import { BLOCK, MARK, withCodeBlocks } from './editorChanges'
import { SAMPLE_DOCUMENT } from './components/WorkspacePreview'
import { toggleBlock, toggleMark, toggleCodeBlock } from './components/editor/commands'
import { LANGUAGES, normalizeLanguage } from './components/editor/languages'
import { createCodeBlock } from './components/editor/schema'
import { paragraph, serialize } from '../public/documents'
import { replay } from '../public/operations'

test('the workspace example and every language round-trip as native notes only', () => {
  const value = [...SAMPLE_DOCUMENT, ...LANGUAGES.map(({ id }) => createCodeBlock('a\nb', id))]
  expect(JSON.parse(serialize({ value }, 'example.json'))).toEqual(value)
  for (const file of ['example.txt', 'example.md']) {
    expect(() => serialize({ value }, file)).toThrow(/json/)
  }
  expect(normalizeLanguage('constructor')).toBe('plain')
})

test('real Slate operations replay through list edits, formatting, code conversion and history', async () => {
  const editor = withCodeBlocks(withReact(createEditor()))
  editor.children = [paragraph('first'), paragraph('second')]
  let mirror = JSON.parse(JSON.stringify(editor.children))
  const edit = async action => {
    action()
    const batch = editor.operations.filter(op => op.type !== 'set_selection')
    expect(batch.length).toBeGreaterThan(0)
    mirror = replay(mirror, batch).value
    expect(mirror).toEqual(editor.children)
    expect(JSON.parse(serialize({ value: mirror }, 'test.json'))).toEqual(editor.children)
    await Promise.resolve()
  }
  Transforms.select(editor, Editor.range(editor, []))
  await edit(() => toggleBlock(editor, BLOCK.BULLETED_LIST))
  expect(mirror[0].children).toHaveLength(2)
  await edit(() => toggleMark(editor, MARK.CODE))
  await edit(() => toggleBlock(editor, BLOCK.NUMBERED_LIST))
  Transforms.select(editor, Editor.end(editor, [0, 1]))
  await edit(() => editor.insertText('📝'))
  await edit(() => editor.undo())
  await edit(() => editor.redo())
  Transforms.select(editor, Editor.range(editor, []))
  await edit(() => toggleBlock(editor, BLOCK.QUOTE))
  await edit(() => toggleCodeBlock(editor, 'typescript'))
  expect(mirror).toEqual([createCodeBlock('first\nsecond📝', 'typescript')])
  await edit(() => toggleBlock(editor, BLOCK.BULLETED_LIST))
  expect(mirror[1].type).toBe(BLOCK.BULLETED_LIST)
})

test('literal files keep Markdown syntax while native notes support shortcuts', () => {
  const editor = withCodeBlocks(withReact(createEditor()))
  editor.literalText = true
  editor.children = [paragraph('')]
  Transforms.select(editor, Editor.start(editor, []))
  const lines = ['# Heading', '- item', '`inline`', '```js']
  for (const line of lines) {
    for (const char of line) editor.insertText(char)
    editor.insertBreak()
  }
  expect(serialize({ value: editor.children }, 'note.md')).toBe(lines.join('\n') + '\n')
  editor.literalText = false
  editor.insertText('constructor')
  editor.insertText(' ')
  expect(editor.children[4]).toEqual(paragraph('constructor '))
  editor.insertBreak()
  editor.insertText('#')
  editor.insertText(' ')
  expect(editor.children[5].type).toBe(BLOCK.HEADING_1)
})
