import { useCallback, useEffect, useMemo, useState } from 'react'
import { initialize } from '../services/documents'
import { createEditQueue } from '../services/editQueue'

export function useDocument(bridge = window.electronAPI) {
  const [document, setDocument] = useState(null)
  const [error, setError] = useState('')
  const queue = useMemo(() => createEditQueue(bridge, setError), [bridge])

  const call = useCallback(async (action, path) => {
    try {
      const ready = await queue.flush()
      if (action === 'close') return await bridge.closeReady(ready)
      if (!ready) return false
      setError('')
      return await bridge.command(action, path)
    } catch (reason) {
      setError(reason.message)
      return false
    }
  }, [bridge, queue])

  useEffect(() => {
    if (!bridge) {
      setError('Open MDCodeNotes in Electron to access local notes.')
      return
    }
    let active = true
    let receivedDocument = false
    const unsubscribe = bridge.onDocument(update => {
      if (!active) return
      if (update.value) {
        receivedDocument = true
        queue.reset(update)
      }
      setDocument(previous => ({ ...previous, ...update }))
    })
    const removeCommand = bridge.onCommand(call)
    initialize(bridge).then(initial => {
      if (!active || receivedDocument) return
      queue.reset(initial)
      setDocument(previous => ({ ...initial, ...previous }))
    }).catch(reason => { if (active) setError(reason.message) })
    return () => {
      active = false
      removeCommand()
      unsubscribe()
    }
  }, [bridge, call, queue])

  const actions = useMemo(() => ({
    newDocument: () => call('new'),
    open: path => call('open', typeof path === 'string' ? path : undefined),
    save: () => call('save'),
    saveAs: () => call('saveAs'),
    edit: (id, operations, value) => {
      setDocument(previous => previous?.id === id ? { ...previous, value } : previous)
      return queue.edit(id, operations, value)
    }
  }), [queue, call])

  return { document, actions, error }
}
