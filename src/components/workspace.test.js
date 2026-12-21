// The workspace as App.js puts it together. Layout, focus and clipboard
// behaviour that needs a real browser is in frontend.desktop.cjs.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import App from '../App'
import {
  AppShell, CommandPalette, DocumentTabs, DocumentTitle, EditorCanvas, FileTree
} from './index'
import { CodeOutput } from './CodeOutput'

let container, root, listeners, state, resize
const $ = selector => document.querySelector(selector)
const $$ = selector => [...document.querySelectorAll(selector)]
const text = value => ({ type: 'paragraph', children: [{ text: value }] })
const render = element => act(async () => root.render(element))
const press = (target, key, init = {}) => act(async () => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
})
const click = async label => {
  const target = $$('button,[role=treeitem]').find(el => el.getAttribute('aria-label') === label || el.title === label)
  await act(async () => target.click())
}

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true
  // jsdom has no layout: the tests set the width themselves.
  global.ResizeObserver = class {
    constructor(callback) { resize = width => act(async () => callback([{ contentRect: { width } }])) }
    observe() {}
    disconnect() {}
  }
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1200 })
  global.CSS = { escape: value => value }
  document.execCommand = () => false
  listeners = new Set()
  state = { id: 1, name: 'note.json', path: '/notes/note.json', revision: 0, value: [text('Start')], refresh: 0 }
  window.electronAPI = {
    initialize: async () => ({ state }),
    command: jest.fn(async () => true),
    edit: jest.fn(async () => {}),
    onCommand: () => () => {},
    onDocument: callback => { listeners.add(callback); return () => listeners.delete(callback) }
  }
  window.api = { workspace: async () => '/notes', readDirectory: async () => ({ success: true, files: [{ type: 'file', name: 'note.json', path: '/notes/note.json' }] }) }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  delete HTMLElement.prototype.clientWidth
  delete document.execCommand
  for (const name of ['ResizeObserver', 'CSS', 'IS_REACT_ACT_ENVIRONMENT']) delete global[name]
  delete window.api
  delete window.electronAPI
})

describe('the note', () => {
  test('a palette command works in a note that was never clicked', async () => {
    await render(<App />)
    await press(document.body, 'p', { ctrlKey: true })
    expect($('[role=dialog]')).toBeTruthy()
    await act(async () => $$('[role=option]').find(el => el.textContent.includes('Heading 1')).click())
    expect($('[data-slate-editor] h1').textContent).toBe('Start')
    expect(window.electronAPI.edit).toHaveBeenCalled()
  })

  test('Edit > Undo in the app menu undoes once, and never twice with its key press', async () => {
    await render(<App />)
    const command = async name => {
      await press(document.body, 'p', { ctrlKey: true })
      await act(async () => $$('[role=option]').find(el => el.textContent.includes(name)).click())
    }
    const nativeUndo = () => act(async () => {
      $('[data-slate-editor]').dispatchEvent(new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true }))
    })
    const editable = $('[data-slate-editor]')
    // jsdom does not implement isContentEditable, which slate-react checks.
    for (const el of [editable, ...editable.querySelectorAll('*')]) Object.defineProperty(el, 'isContentEditable', { value: true })
    await command('Heading 1')
    await nativeUndo()
    expect($('[data-slate-editor] h1')).toBeNull()
    await command('Heading 2')
    // The menu accelerator can deliver both the key and the menu's event.
    await press(document.body, 'z', { ctrlKey: true })
    await nativeUndo()
    expect($('[data-slate-editor] h2')).toBeTruthy()
  })

  test('keys on a code cell control act on the control, not on the code', async () => {
    state.value = [{ type: 'code', language: 'python', children: [{ text: 'x = 1' }] }]
    await render(<App />)
    for (const selector of ['.mdn-code select', '.mdn-code__run', '[aria-label="Copy code"]']) {
      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
      await act(async () => $(selector).dispatchEvent(event))
      expect(event.defaultPrevented).toBe(false)
    }
    expect(window.electronAPI.edit).not.toHaveBeenCalled()
  })

  test('the code cell being composed in is marked until composition ends', async () => {
    state.value = [{ type: 'code', language: 'python', children: [{ text: 'x' }] }]
    await render(<App />)
    const node = $('.mdn-code__text [data-slate-string]').firstChild
    window.getSelection().collapse(node, 1)
    // The browser fires composition events on the editor, not on the cell.
    const fire = type => act(async () => $('[data-slate-editor]').dispatchEvent(new CompositionEvent(type, { bubbles: true })))
    await fire('compositionstart')
    expect($('.mdn-code').classList).toContain('is-composing')
    await fire('compositionend')
    expect($('.mdn-code').classList).not.toContain('is-composing')
  })

  test('a failed copy says so', async () => {
    state.value = [{ type: 'code', language: 'python', children: [{ text: 'x' }] }]
    await render(<App />)
    await click('Copy code')
    expect($('[aria-label="Could not copy"]')).toBeTruthy()
    expect($('.mdn-code__header [role=status]').textContent).toBe('Could not copy the code')
  })
})

describe('header, tabs and page', () => {
  test('a title that cannot be renamed is a heading with the full name', async () => {
    const name = 'a very long name '.repeat(10).trim()
    await render(<DocumentTitle value={name} />)
    expect($('h1').textContent).toBe(name)
    expect($('input')).toBeNull()
  })

  test('a new note starts at the top of the page', async () => {
    const page = key => <div id="scroller"><EditorCanvas key={key}>text</EditorCanvas></div>
    await render(page(1))
    $('#scroller').scrollTop = 300
    await render(page(2))
    expect($('#scroller').scrollTop).toBe(0)
  })

  test('a tab without a close button still shows the unsaved mark', async () => {
    await render(<DocumentTabs tabs={[{ id: 1, title: 'a', dirty: true }]} activeId={1} />)
    expect($('.mdn-tab__dot')).toBeTruthy()
    // Only tabs may be children of a tab list.
    expect($('[role=tablist]').firstChild.getAttribute('role')).toBe('presentation')
  })
})

describe('sidebar', () => {
  const FOLDER = { id: '/f', name: 'Folder', type: 'folder', children: [{ id: '/f/a', name: 'inside.md', type: 'file' }] }
  const FILE = { id: '/b', name: 'b.md', type: 'file' }
  const onOpen = jest.fn()
  const shell = <AppShell sidebar={<FileTree items={[FOLDER, FILE]} onOpen={onOpen} />}>note</AppShell>
  const hidden = () => $('.mdn-sidebar').hidden

  test('it closes in a narrow window, and comes back in a wide one', async () => {
    await render(shell)
    expect(hidden()).toBe(false)
    await resize(700)
    expect(hidden()).toBe(true)
    await resize(1200)
    expect(hidden()).toBe(false)
  })

  test('a window that starts narrow shows the note first', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 640 })
    await render(shell)
    expect(hidden()).toBe(true)
  })

  test('opened over the note, it closes with Escape or when a note is chosen', async () => {
    await render(shell)
    await resize(700)
    await click('Show sidebar')
    expect(hidden()).toBe(false)
    act(() => $('[role=treeitem]').focus())
    await press(document.activeElement, 'Escape')
    expect(hidden()).toBe(true)
    // Focus must not be left inside the hidden sidebar.
    expect(document.activeElement.getAttribute('aria-label')).toBe('Show sidebar')
    await click('Show sidebar')
    await click('b.md')
    expect(onOpen).toHaveBeenCalledWith(FILE)
    expect(hidden()).toBe(true)
  })

  test('hiding and showing it keeps folders open', async () => {
    await render(shell)
    await click('Folder')
    expect($$('[role=treeitem]')).toHaveLength(3)
    await click('Hide sidebar')
    expect($('[aria-label="Show sidebar"]').getAttribute('aria-expanded')).toBe('false')
    await click('Show sidebar')
    expect($$('[role=treeitem]')).toHaveLength(3)
  })
})

describe('file tree', () => {
  test('rows are not rendered again when nothing about them changed', async () => {
    let reads = 0
    const items = Array.from({ length: 500 }, (_, i) => ({ id: 'f' + i, type: 'file', get name() { reads++; return `file ${i}` } }))
    const opened = []
    // A new callback and a new array each time, as a host component does.
    const tree = n => <FileTree items={items} activeId="f1" dirtyIds={['f1']} onOpen={item => opened.push([n, item.id])} />
    await render(tree(1))
    reads = 0
    await render(tree(2))
    expect(reads).toBe(0)
    // The rows still call the latest handler.
    await act(async () => $('[data-id=f3]').click())
    expect(opened).toEqual([[2, 'f3']])
  })

  test('folders show whether they are loading or empty', async () => {
    const tree = props => <FileTree defaultExpandedIds={['/f']} items={[{ id: '/f', name: 'Folder', type: 'folder', ...props.item }]} loading={props.loading} />
    await render(tree({ item: {}, loading: true }))
    expect($('[role=treeitem]').getAttribute('aria-busy')).toBe('true')
    await render(tree({ item: { children: [] }, loading: false }))
    expect($('[role=treeitem]').getAttribute('aria-busy')).toBeNull()
    expect($('[role=treeitem]').textContent).toBe('Folder, empty folder')
    expect($('.mdn-tree__hint').textContent).toBe('Empty')
  })

  test('pressing one letter repeatedly steps through the names that start with it', async () => {
    const items = ['alpha', 'beta one', 'beta two', 'gamma'].map(name => ({ id: name, name, type: 'file' }))
    await render(<FileTree items={items} />)
    act(() => $('[role=treeitem]').focus())
    const visited = []
    for (let i = 0; i < 3; i++) { await press(document.activeElement, 'b'); visited.push(document.activeElement.title) }
    expect(visited).toEqual(['beta one', 'beta two', 'beta one'])
  })
})

describe('controls', () => {
  test('the palette leaves Enter to an input method and announces its results', async () => {
    const run = jest.fn()
    const props = { open: true, onClose: () => {}, commands: [{ id: 'a', label: 'Alpha', run }, { id: 'b', label: 'Beta', run }] }
    await render(<CommandPalette {...props} />)
    const input = $('[role=combobox]')
    await press(input, 'Enter', { isComposing: true })
    expect(run).not.toHaveBeenCalled()
    const type = value => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const status = () => $('[role=dialog] [role=status]').textContent
    await type('alp')
    expect(status()).toBe('1 command')
    await type('zzz')
    expect(status()).toBe('No matching commands')
    await type('')
    await press(input, 'Enter')
    expect(run).toHaveBeenCalledTimes(1)
  })

  test('long program output can be reached and scrolled with the keyboard', async () => {
    const height = jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900)
    await render(<CodeOutput status="success" stdout={'line\n'.repeat(60)} />)
    expect($('.mdn-output__body').tabIndex).toBe(0)
    expect($('.mdn-output__body').getAttribute('role')).toBe('region')
    height.mockReturnValue(0)
    await render(<CodeOutput status="success" stdout="line" />)
    expect($('.mdn-output__body').hasAttribute('tabindex')).toBe(false)
    height.mockRestore()
  })
})
