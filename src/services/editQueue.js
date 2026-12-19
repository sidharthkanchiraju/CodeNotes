// One revision per acknowledged batch. Keep the immutable renderer snapshot
// locally for exceptional resyncs; never pass it through the bridge on success.
export function createEditQueue(bridge, report) {
  let current

  function reset({ id, revision }) {
    current = { id, revision, operations: [], sync: false, pending: null }
  }

  async function send(state) {
    let retried = false
    while (state === current && (state.operations.length || state.sync)) {
      const operations = state.operations
      state.operations = []
      const result = state.sync
        ? await bridge.resync(state.id, state.revision, state.value)
        : await bridge.edit(state.id, state.revision, operations)
      if (state !== current) return false
      if (result.status === 'resync' && !retried) {
        // Also covers a lost acknowledgement: the previous batch may already
        // be committed. Retry against the main process's revision only once.
        retried = true
        // The snapshot used next includes edits buffered while awaiting the reply.
        state.revision = result.revision
        state.sync = true
        continue
      }
      if (result.status !== 'ok' || result.revision !== state.revision + 1) {
        throw Error('Could not synchronize edits. Try saving again.')
      }
      state.revision = result.revision
      state.sync = false
      retried = false
    }
    return state === current
  }

  async function flush() {
    const state = current
    if (!state) return false
    while (state.pending || state.operations.length || state.sync) {
      if (!state.pending) {
        state.pending = send(state).catch(error => {
          // Retain the latest snapshot. Retry on the next edit or command.
          state.sync = true
          if (current === state) report(error.message)
          return false
        }).finally(() => { state.pending = null })
      }
      if (!await state.pending || state !== current) return false
    }
    return state === current
  }

  function edit(id, operations, value) {
    if (!current || current.id !== id) return
    current.value = value
    for (const op of operations) {
      if (op.type !== 'set_selection') current.operations.push(op)
    }
    if (current.operations.length && !current.pending) return flush()
  }

  return { reset, edit, flush }
}
