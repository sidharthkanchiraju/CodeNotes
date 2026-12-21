import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createEditor, Editor } from 'slate'
import { withReact } from 'slate-react'
import { EditorHistory } from '../components/editor/history'
import { withCodeBlocks } from '../editorChanges'
import { initialize } from '../services/documents'
import { createEditQueue } from '../services/editQueue'
import { pythonRunner } from '../components/editor/CodeRunner'

function createTab(note, bridge, report) {
  const queue = createEditQueue(bridge, report)
  queue.reset(note)
  const editor = withCodeBlocks(withReact(createEditor()))
  editor.children = note.value
  const selection = Editor.range(editor, Editor.start(editor, []))
  return { queue, editor, selection, runner: pythonRunner(note.id), scroll: 0 }
}

export function useDocument(bridge = window.electronAPI) {
  const [workspace, setWorkspace] = useState(null)
  const [error, setError] = useState('')
  const cache = useRef(new Map())
  const active = useRef(null)

  const call = useCallback(async (action, arg) => {
    const tabs = cache.current
    const id = active.current
    const current = tabs.get(id)
    try {
      if (action === 'undo' || action === 'redo') {
        const focused = document.activeElement
        if (focused?.matches('input:not([readonly]),textarea')) document.execCommand(action)
        else current?.editor[action]()
        return true
      }
      if (action === 'close') {
        const results = await Promise.all([...tabs.values()].map(tab => tab.queue.flush()))
        return await bridge.closeReady(results.every(Boolean))
      }
      const target = action === 'closeTab' && arg ? tabs.get(arg) : current
      if (target && !await target.queue.flush()) return false
      if (target) EditorHistory.splitNextStep(target.editor)
      setError('')
      // Capture the command's owner before awaiting IPC. A tab switch cannot redirect a save.
      if (['save', 'saveAs', 'closeTab'].includes(action)) arg = arg ?? id
      return await bridge.command(action, arg)
    } catch (reason) {
      setError(reason.message)
      return false
    }
  }, [bridge])

  useEffect(() => {
    if (!bridge) {
      setError('Open MDCodeNotes in Electron to access local notes.')
      return
    }
    let mounted = true
    let received = false
    function receive(state) {
      if (!mounted) return
      const open = new Set(state.tabs.map(note => note.id))
      for (const key of cache.current.keys()) if (!open.has(key)) cache.current.delete(key)
      for (const note of state.tabs) {
        if (!cache.current.has(note.id) && note.value) {
          cache.current.set(note.id, createTab(note, bridge, setError))
        }
      }
      active.current = state.activeId
      setWorkspace(state)
    }
    const unsubscribe = bridge.onDocument(update => {
      received = true
      receive(update)
    })
    const removeCommand = bridge.onCommand(call)
    initialize(bridge).then(initial => {
      if (!received) receive(initial)
    }).catch(reason => { if (mounted) setError(reason.message) })
    return () => {
      mounted = false
      removeCommand()
      unsubscribe()
    }
  }, [bridge, call])

  const actions = useMemo(() => ({
    newDocument: () => call('new'),
    open: path => call('open', typeof path === 'string' ? path : undefined),
    save: () => call('save'),
    saveAs: () => call('saveAs'),
    select: id => call('select', id),
    closeTab: id => call('closeTab', id)
  }), [call])

  const note = workspace?.tabs.find(tab => tab.id === workspace.activeId)
  return { workspace, note, tab: cache.current.get(note?.id), actions, error }
}
