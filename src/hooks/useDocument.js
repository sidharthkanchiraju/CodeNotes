import { useCallback, useEffect, useMemo, useState } from 'react'
import { initialize } from '../services/documents'

export function useDocument(bridge = window.electronAPI) {
  const [document, setDocument] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!bridge) {
      setError('Open MDCodeNotes in Electron to access local notes.')
      return
    }
    let active = true
    const unsubscribe = bridge.onDocument(update => {
      if (active) setDocument(previous => ({ ...previous, ...update }))
    })
    initialize(bridge).then(initial => {
      if (active) setDocument(previous => ({ ...initial, ...previous }))
    }).catch(reason => { if (active) setError(reason.message) })
    return () => {
      active = false
      unsubscribe()
    }
  }, [bridge])

  const call = useCallback(async (...args) => {
    try {
      return await bridge.command(...args)
    } catch (reason) {
      setError(reason.message)
      return false
    }
  }, [bridge])
  const actions = useMemo(() => ({
    newDocument: () => call('new'),
    open: path => call('open', typeof path === 'string' ? path : undefined),
    save: () => call('save'),
    saveAs: () => call('saveAs'),
    edit: (id, value) => {
      setDocument(previous => previous?.id === id ? { ...previous, value } : previous)
      return bridge.edit(id, value).catch(reason => setError(reason.message))
    }
  }), [bridge, call])

  return { document, actions, error }
}
