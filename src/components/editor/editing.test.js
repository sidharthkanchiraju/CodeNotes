// One test for each editing bug listed in FRONTEND_QA.md. No DOM is needed:
// the editor here is the one App.js creates, driven through its own methods.
import { createEditor, Editor, Node, Transforms } from 'slate'
import { withReact } from 'slate-react'
import { handleEditorKeyDown, withCodeBlocks } from '../../editorChanges'
import { serialize } from '../../../public/documents'
import { getActiveMarks, setBlockType, toggleBlock, toggleMark } from './commands'
import { tokenizeLines } from './syntax'
import { BLOCK, MARK } from './schema'

const block = (type, ...leaves) => ({ type, children: leaves.map(leaf => typeof leaf === 'string' ? { text: leaf } : leaf) })
const p = (...leaves) => block('paragraph', ...leaves)
const quote = text => block('blockquote', text)
const h1 = text => block('heading1', text)
const list = (type, ...items) => ({ type, children: items.map(item => block('list-item', item)) })
const ul = (...items) => list('bulleted-list', ...items)
const code = (text, language = 'python') => ({ type: 'code', language, children: [{ text }] })
const bold = text => ({ text, bold: true })

const at = (path, offset) => ({ path, offset })
function open(value, anchor, focus = anchor) {
  const editor = withCodeBlocks(withReact(createEditor()))
  editor.children = JSON.parse(JSON.stringify(value))
  if (anchor) Transforms.select(editor, { anchor: at(...anchor), focus: at(...focus) })
  return editor
}

function press(editor, key, { mod, ...rest } = {}) {
  const event = { key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, shiftKey: false, altKey: false, metaKey: false, ctrlKey: !!mod, preventDefault: jest.fn(), ...rest }
  return handleEditorKeyDown(editor, event)
}

const FRAGMENT = 'application/x-slate-fragment'
const encode = nodes => window.btoa(encodeURIComponent(JSON.stringify(nodes)))
function clipboard(data = {}) {
  const types = { ...data }
  return { getData: type => types[type] || '', setData: (type, value) => { types[type] = value }, types }
}
const pasteText = (editor, text) => editor.insertData(clipboard({ 'text/plain': text }))
const pasteBlocks = (editor, nodes) => editor.insertData(clipboard({ [FRAGMENT]: encode(nodes) }))

describe('formatting commands', () => {
  test('a selection that only touches the start of the next block leaves that block alone', () => {
    // Shift+Down from the start of a line selects exactly this.
    let editor = open([p('one'), code('x = 1\ny = 2')], [[0, 0], 0], [[1, 0], 0])
    setBlockType(editor, BLOCK.HEADING_1)
    expect(editor.children).toEqual([h1('one'), code('x = 1\ny = 2')])

    editor = open([p('one'), code('x = 1')], [[0, 0], 1], [[1, 0], 0])
    toggleBlock(editor, BLOCK.CODE)
    expect(editor.children).toEqual([code('one'), code('x = 1')])

    editor = open([p('one'), ul('a', 'b')], [[0, 0], 0], [[1, 0, 0], 0])
    toggleBlock(editor, BLOCK.QUOTE)
    expect(editor.children).toEqual([quote('one'), ul('a', 'b')])
  })

  test('a list or heading applies to every selected line of code', () => {
    let editor = open([code('x = 1\ny = 2')], [[0, 0], 0], [[0, 0], 11])
    toggleBlock(editor, BLOCK.BULLETED_LIST)
    expect(editor.children).toEqual([ul('x = 1', 'y = 2')])

    editor = open([p('a'), code('x\ny'), p('b')], [[0, 0], 0], [[2, 0], 1])
    toggleBlock(editor, BLOCK.HEADING_1)
    expect(editor.children).toEqual([h1('a'), h1('x'), h1('y'), h1('b')])
  })

  test('the code block command joins a mixed selection into one block', () => {
    const editor = open([p('a'), code('x\ny'), quote('b')], [[0, 0], 0], [[2, 0], 1])
    toggleBlock(editor, BLOCK.CODE)
    expect(editor.children).toEqual([code('a\nx\ny\nb')])
  })

  test('bold looks at the selected characters, not at a neighbour the selection touches', () => {
    // The anchor sits at the end of the bold word; only " tail" is selected.
    const editor = open([p('aa ', bold('bold'), ' tail')], [[0, 1], 4], [[0, 2], 5])
    expect(getActiveMarks(editor)).toEqual({})
    toggleMark(editor, MARK.BOLD)
    expect(editor.children).toEqual([p('aa ', bold('bold tail'))])
  })

  test('bold on partly bold text makes all of it bold first, then none', () => {
    const editor = open([p(bold('aa'), ' bb')], [[0, 0], 0], [[0, 1], 3])
    toggleMark(editor, MARK.BOLD)
    expect(editor.children).toEqual([p(bold('aa bb'))])
    toggleMark(editor, MARK.BOLD)
    expect(editor.children).toEqual([p('aa bb')])
  })

  test('code inside the selection does not decide whether text is bold', () => {
    const editor = open([p(bold('a')), code('x'), p(bold('b'))], [[0, 0], 0], [[2, 0], 1])
    expect(getActiveMarks(editor)).toEqual({ bold: true })
    toggleMark(editor, MARK.BOLD)
    expect(editor.children).toEqual([p('a'), code('x'), p('b')])
  })
})

describe('line breaks and deletion', () => {
  test('Shift+Enter adds a line inside code, headings and quotes', () => {
    let editor = open([code('x = 1\ny = 2')], [[0, 0], 5])
    editor.insertSoftBreak()
    expect(editor.children).toEqual([code('x = 1\n\ny = 2')])
    for (const make of [h1, quote]) {
      editor = open([make('Title')], [[0, 0], 5])
      editor.insertSoftBreak()
      editor.insertText('more')
      expect(editor.children).toEqual([make('Title\nmore')])
    }
  })

  test('Shift+Enter in a .md or .txt note starts a new line of the file', () => {
    const editor = open([p('one')], [[0, 0], 3])
    editor.literalText = true
    editor.insertSoftBreak()
    editor.insertText('two')
    expect(serialize({ value: editor.children }, 'note.md')).toBe('one\ntwo')
  })

  test('Delete and Backspace never merge text into or out of code', () => {
    const value = [p('one'), code('x = 1'), p('two')]
    let editor = open(value, [[0, 0], 3])
    editor.deleteForward('character')
    expect(editor.children).toEqual(value)

    editor = open(value, [[1, 0], 5])
    editor.deleteForward('character')
    expect(editor.children).toEqual(value)

    editor = open(value, [[2, 0], 0])
    editor.deleteBackward('character')
    expect(editor.children).toEqual(value)
    expect(editor.selection.focus).toEqual(at([1, 0], 5))
  })

  test('Delete and Backspace beside code still remove an empty line', () => {
    let editor = open([p(''), code('x')], [[0, 0], 0])
    editor.deleteForward('character')
    expect(editor.children).toEqual([code('x')])
    editor = open([code('x'), p(''), p('b')], [[1, 0], 0])
    editor.deleteBackward('character')
    expect(editor.children).toEqual([code('x'), p('b')])
    editor = open([code('x'), p(''), p('b')], [[0, 0], 1])
    editor.deleteForward('character')
    expect(editor.children).toEqual([code('x'), p('b')])
  })

  test('deleting to the start of the line in code removes the whole line text', () => {
    const editor = open([code('def f():\n    pass')], [[0, 0], 17])
    editor.deleteBackward('line')
    expect(editor.children).toEqual([code('def f():\n')])
  })

  test('Enter indents after a Python header, and not after any other colon', () => {
    const enter = (text, language) => {
      const editor = open([code(text, language)], [[0, 0], text.length])
      editor.insertBreak()
      return Node.string(editor)
    }
    expect(enter('if x:', 'python')).toBe('if x:\n    ')
    expect(enter('  async def f():', 'python')).toBe('  async def f():\n      ')
    expect(enter('# note:', 'python')).toBe('# note:\n')
    expect(enter('Note:', 'plain')).toBe('Note:\n')
    expect(enter('a {', 'plain')).toBe('a {\n')
    expect(enter('let a = {', 'javascript')).toBe('let a = {\n  ')
  })
})

describe('keyboard', () => {
  test('Shift+Tab with the caret on an empty first line leaves the second line alone', () => {
    const editor = open([code('\n    foo')], [[0, 0], 0])
    expect(press(editor, 'Tab', { shiftKey: true })).toBe(true)
    expect(editor.children).toEqual([code('\n    foo')])
  })

  test('Tab over several lines leaves blank ones blank', () => {
    const editor = open([code('\nfoo\n\nbar')], [[0, 0], 0], [[0, 0], 9])
    press(editor, 'Tab')
    expect(editor.children).toEqual([code('\n    foo\n\n    bar')])
    press(editor, 'Tab', { shiftKey: true })
    expect(editor.children).toEqual([code('\nfoo\n\nbar')])
  })

  test('Select All takes the code first and the whole note on the second press', () => {
    const editor = open([p('one'), code('x = 1'), p('two')], [[1, 0], 2])
    expect(press(editor, 'a', { mod: true })).toBe(true)
    expect(editor.selection).toEqual(Editor.range(editor, [1]))
    press(editor, 'a', { mod: true })
    expect(editor.selection).toEqual(Editor.range(editor, []))
  })

  test('keys that belong to an input method are left alone', () => {
    const editor = open([code('x')], [[0, 0], 1])
    // React puts the flag on the native event only.
    expect(press(editor, 'Tab', { nativeEvent: { isComposing: true } })).toBe(false)
    expect(editor.children).toEqual([code('x')])
  })
})

describe('paste', () => {
  const FOREIGN = [
    { type: 'line', id: 7, children: [{ text: 'foreign', underline: true, bold: 1 }] },
    { type: 'table', children: [{ type: 'row', children: [p('cell'), { type: 'code', language: 'cobol', children: [{ text: 'c' }] }] }] },
    { type: 'bulleted-list', children: [{ type: 'list-item', children: [p('deep'), ul('deeper'), p('after')] }, { type: 'list-item', children: [{ text: 'mixed' }, ul('in')] }] },
    { text: 'bare' }, null
  ]

  test('content from another Slate app becomes blocks that this app can save', () => {
    const editor = open([p('')], [[0, 0], 0])
    pasteBlocks(editor, FOREIGN)
    expect(editor.children).toEqual([p('foreign'), p('cell'), code('c', 'plain'), ul('deep', 'deeper', 'after', 'mixed', 'in'), p('bare')])
    expect(() => serialize({ value: editor.children }, 'note.json')).not.toThrow()
  })

  test('a link stays in its paragraph, and code kept as one element per line keeps its lines', () => {
    const editor = open([p('')], [[0, 0], 0])
    const line = text => ({ type: 'code-line', children: [{ text }] })
    pasteBlocks(editor, [
      p('see ', { type: 'link', url: 'https://example.com', children: [bold('this')] }, ' page'),
      // Copied from inside the link, so the paragraph starts with it.
      p({ type: 'link', url: 'https://example.com', children: [{ text: 'this' }] }, ' page'),
      { type: 'code', language: 'python', children: [line('x = 1'), line('y = 2')] }
    ])
    expect(editor.children).toEqual([p('see ', bold('this'), ' page'), p('this page'), code('x = 1\ny = 2')])
  })

  test('an unreadable fragment falls back to its text', () => {
    const editor = open([p('a')], [[0, 0], 1])
    editor.insertData(clipboard({ [FRAGMENT]: '%%%', 'text/plain': 'b' }))
    expect(editor.children).toEqual([p('ab')])
  })

  test('blocks keep their type', () => {
    let editor = open([p('')], [[0, 0], 0])
    pasteBlocks(editor, [ul('a', 'b')])
    expect(editor.children).toEqual([ul('a', 'b')])

    editor = open([p('before')], [[0, 0], 6])
    pasteBlocks(editor, [code('x\ny')])
    expect(editor.children).toEqual([p('before'), code('x\ny')])

    editor = open([ul('one')], [[0, 0, 0], 3])
    pasteBlocks(editor, [ul('', 'two', 'three')])
    expect(editor.children).toEqual([ul('one', 'two', 'three')])
  })

  test('pasting in the middle of a paragraph joins text at both ends', () => {
    const editor = open([p('start end')], [[0, 0], 6])
    pasteText(editor, 'a\nb\r\nc ')
    expect(editor.children).toEqual([p('start a'), p('b'), p('c end')])
  })

  test('several lines pasted into a heading do not all become headings', () => {
    const editor = open([h1('Title')], [[0, 0], 5])
    pasteText(editor, ' x\nbody\nmore')
    expect(editor.children).toEqual([h1('Title x'), p('body'), p('more')])
  })

  test('code and .md notes receive plain text', () => {
    let editor = open([code('x')], [[0, 0], 1])
    editor.insertData(clipboard({ [FRAGMENT]: encode([h1('H')]), 'text/plain': '\ny\r\nz' }))
    expect(editor.children).toEqual([code('x\ny\nz')])
    editor = open([p('')], [[0, 0], 0])
    editor.literalText = true
    editor.insertData(clipboard({ [FRAGMENT]: encode([h1('H')]), 'text/plain': 'H\nx' }))
    expect(editor.children).toEqual([p('H'), p('x')])
  })

  test('pasted text does not trigger a Markdown shortcut', () => {
    const editor = open([p('#')], [[0, 0], 1])
    pasteText(editor, ' ')
    expect(editor.children).toEqual([p('# ')])
  })
})

describe('copy', () => {
  test('the clipboard holds the note, not the buttons and line numbers of its code cells', () => {
    const editor = open([p('one'), code('x = 1\ny = 2'), ul('a', 'b')], [[0, 0], 0], [[2, 1, 0], 1])
    const data = clipboard()
    editor.setFragmentData(data)
    expect(data.types['text/plain']).toBe('one\nx = 1\ny = 2\n- a\n- b')
    expect(data.types['text/html']).toContain('<p>one</p><pre><code>x = 1\ny = 2</code></pre><ul><li>a</li><li>b</li></ul>')
    const target = open([p('')], [[0, 0], 0])
    target.insertData(clipboard(data.types))
    expect(target.children).toEqual(editor.children)
  })

  test('text is escaped in the HTML version', () => {
    const editor = open([p(bold('<b> & "q"'))], [[0, 0], 0], [[0, 0], 9])
    const data = clipboard()
    editor.setFragmentData(data)
    expect(data.types['text/html']).toContain('<p><strong>&lt;b&gt; &amp; &quot;q&quot;</strong></p>')
  })
})

test('highlighting carries strings and comments across lines and loses no text', () => {
  const samples = {
    python: 'a = """one\n# two\n""" + "x"\n# end',
    javascript: 'let a = `x\n// y` /* z\nw */ + 1',
    bash: 'echo "a\nb" # c'
  }
  for (const [language, text] of Object.entries(samples)) {
    expect(tokenizeLines(text, language).map(line => line.map(token => token.text).join('')).join('\n')).toBe(text)
  }
  const [, second, third] = tokenizeLines(samples.python, 'python')
  expect(second).toEqual([{ type: 'string', text: '# two' }])
  expect(third[0]).toEqual({ type: 'string', text: '"""' })
})
