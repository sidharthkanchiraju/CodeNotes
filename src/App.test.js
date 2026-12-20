import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

let container, root, listeners, state
const click = async text => {
  const button = [...container.querySelectorAll('button,[role=treeitem]')].find(el => el.textContent === text || el.getAttribute('aria-label') === text)
  await act(async () => { button.click() })
}
const file = name => ({ type: 'file', name, path: '/notes/' + name })
const mount = () => act(async () => { root.render(<React.StrictMode><App /></React.StrictMode>) })

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true
  listeners = new Set()
  state = { id: 1, revision: 0, value: [{ type: 'paragraph', children: [{ text: 'Start' }] }], refresh: 0 }
  window.electronAPI = {
    initialize: jest.fn(async () => ({ state })),
    command: jest.fn(async () => true),
    edit: jest.fn(async () => {}),
    onCommand: () => () => {},
    onDocument: callback => {
      listeners.add(callback)
      return () => listeners.delete(callback)
    }
  }
  window.api = {
    workspace: async choose => choose ? '/other' : '/notes',
    readDirectory: jest.fn(async path => ({
      success: true,
      files: path === '/notes' ? [{ type: 'folder', name: 'Folder', path: '/notes/Folder' }, file('A.txt')]
        : [file(path === '/other' ? 'Other.md' : 'Child.md')]
    }))
  }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  expect(listeners.size).toBe(0)
  container.remove()
  jest.restoreAllMocks()
  delete window.api
  delete window.electronAPI
  delete global.IS_REACT_ACT_ENVIRONMENT
})

test('StrictMode uses one listener and a document replacement produces no false edits', async () => {
  await mount()
  expect(listeners.size).toBe(1)
  await act(async () => listeners.forEach(fn => fn({
    id: 2, value: [{ type: 'paragraph', children: [{ text: 'Next' }] }]
  })))
  expect(container.querySelector('[data-slate-editor]').textContent).toBe('Next')
  expect(window.electronAPI.edit).not.toHaveBeenCalled()
})

test('folder expansion renders fetched children and a click issues exactly one Open', async () => {
  await mount()
  await click('Folder')
  await click('Child.md')
  expect(window.electronAPI.command).toHaveBeenCalledTimes(1)
  expect(window.electronAPI.command).toHaveBeenCalledWith('open', '/notes/Child.md')
  await click('Open Folder')
  expect(container.textContent).toContain('Other.md')
  expect(container.textContent).not.toContain('A.txt')
})

test('a save refreshes the list, read errors can be retried and empty state is visible', async () => {
  await mount()
  window.api.readDirectory.mockResolvedValueOnce({ success: true, files: [file('copy.json')] })
  await act(async () => listeners.forEach(fn => fn({ refresh: 1 })))
  expect(container.textContent).toContain('copy.json')
  window.api.readDirectory.mockResolvedValueOnce({ success: false, error: 'No access' })
  await click('Refresh')
  expect(container.querySelector('[role=alert]').textContent).toContain('No access')
  window.api.readDirectory.mockResolvedValueOnce({ success: true, files: [] })
  await click('Try again')
  expect(container.textContent).toContain('No notes')
})

test('disabled localStorage cannot stop the editor opening', async () => {
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('Storage unavailable') })
  await mount()
  expect(container.textContent).toContain('Start')
})

test('the workspace routes each file control once and displays the current session', async () => {
  state.name = 'Draft.md'
  state.path = '/notes/Draft.md'
  await mount()
  for (const label of ['New note', 'Open note', 'Save', 'Save As']) await click(label)
  expect(window.electronAPI.command.mock.calls).toEqual([
    ['new', undefined], ['open', undefined], ['save', undefined], ['saveAs', undefined]
  ])
  await act(async () => listeners.forEach(fn => fn({ dirty: true, busy: true })))
  expect(container.querySelector('[role=tab]').textContent).toContain('Draft.md')
  expect(container.querySelector('[data-state=unsaved]')).toBeTruthy()
  expect(container.querySelector('[aria-label=Save]').disabled).toBe(true)
  await act(async () => listeners.forEach(fn => fn({ name: 'Copy.json', dirty: false, busy: false })))
  expect(container.querySelector('[role=tab]').textContent).toBe('Copy.json')
  expect(container.querySelector('[data-state=saved]')).toBeTruthy()
  expect(window.electronAPI.edit).not.toHaveBeenCalled()
})

test('one unreadable folder leaves sibling notes usable and supports retry', async () => {
  await mount()
  window.api.readDirectory.mockRejectedValueOnce(Error('No access'))
  await click('Folder')
  expect(container.querySelector('[role=alert]').textContent).toContain('No access')
  await click('A.txt')
  expect(window.electronAPI.command).toHaveBeenCalledWith('open', '/notes/A.txt')
  await click('Try again')
  expect(container.textContent).toContain('Child.md')
  expect(container.querySelector('[role=alert]')).toBeNull()
})
