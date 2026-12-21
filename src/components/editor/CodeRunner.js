import React, { createContext, useContext } from 'react';
import { normalizeLanguage } from './languages.js';

export const RUN_STATUS = {
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
  CANCELLED: 'cancelled',
  TIMEOUT: 'timeout',
};

export function pythonRunner(tab) {
  return {
    canCancel: true,
    supports: language => normalizeLanguage(language) === 'python',
    async run(code, { signal }) {
      const job = window.crypto.randomUUID()
      const stop = () => window.api.cancelPython(tab, job)
      signal.addEventListener('abort', stop, { once: true })
      try {
        return await window.api.runPython(tab, job, code)
      } finally {
        signal.removeEventListener('abort', stop)
      }
    }
  }
}

// Cell state survives an inactive editor's unmount, but never enters the
// serialized note. Slate keeps the same key across text edits and moves.
const cells = new WeakMap()
export function cellState(key) {
  if (!cells.has(key)) {
    const listeners = new Set()
    let result = null
    cells.set(key, {
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
      read: () => result,
      publish(next) {
        result = next
        listeners.forEach(fn => fn())
      }
    })
  }
  return cells.get(key)
}

export const CodeRunnerContext = createContext(null)
export function CodeRunnerProvider({ runner, children }) {
  return <CodeRunnerContext.Provider value={runner}>{children}</CodeRunnerContext.Provider>
}
export const useCodeRunner = () => useContext(CodeRunnerContext)
