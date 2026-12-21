const path = require('node:path')
const { isDeepStrictEqual } = require('node:util')
const { replay } = require('./operations')
const { paragraph, validate, plain, isNote, readDocument, serialize, atomicWrite } = require('./documents')

const blank = () => ({ file: null, value: [paragraph('')] })

class DocumentSession {
  constructor({ ui, recovery, notify, id = 1, doc = blank(), name = 'Untitled', read = readDocument, write = atomicWrite }) {
    this.ui = ui
    this.recovery = recovery
    this.notify = notify
    this.read = read
    this.write = write
    this.doc = doc
    this.name = name
    this.baseline = this.doc.value
    this.changed = new Set()
    this.id = id
    this.revision = 0
    this.request = 0
    this.refresh = 0
    this.dirty = false
    this.busy = false
  }

  state(includeValue = false) {
    return {
      id: this.id, revision: this.revision, path: this.doc.file,
      name: this.doc.file ? path.basename(this.doc.file) : (this.doc.imported ? this.doc.imported + ' (copy)' : this.name),
      error: this.error, dirty: this.dirty, busy: this.busy, refresh: this.refresh,
      ...(includeValue ? { value: this.doc.value } : {})
    }
  }

  async initialize(legacy) {
    let draft = await this.recovery.read()
    const migrating = !draft && Boolean(legacy)
    if (migrating) {
      try {
        draft = { name: 'previous session', value: validate(JSON.parse(legacy)) }
      } catch {
        this.ui.error('The old local draft is invalid. It was left in browser storage.')
        return false
      }
    }
    if (!draft) return false
    if (await this.ui.restore(draft.name)) {
      // Recovery is always a detached copy. The original may have changed.
      this.doc = { file: null, value: draft.value }
      this.name = draft.name.replace(/ \(recovered\)$/, '') + ' (recovered)'
      this.baseline = null
      this.dirty = true
      if (!await this.recovery.update(draft)) return false
    } else {
      await this.recovery.update(null)
    }
    return migrating
  }

  draft() {
    return this.dirty ? { name: this.state().name, value: this.doc.value } : null
  }

  // Unchanged blocks share references with the saved snapshot. A structural
  // operation can change indices, so rebuild the index only on those batches.
  compare(changed) {
    if (!this.baseline) return true // restored, detached draft
    const { value } = this.doc
    if (!changed) {
      this.changed.clear()
      changed = value.keys()
    }
    for (const i of changed) {
      if (isDeepStrictEqual(value[i], this.baseline[i])) this.changed.delete(i)
      else this.changed.add(i)
    }
    return value.length !== this.baseline.length || this.changed.size !== 0
  }

  accept(value, changed) {
    this.doc = { ...this.doc, value }
    this.revision++
    const wasDirty = this.dirty
    this.dirty = this.compare(changed)
    if (this.dirty !== wasDirty) this.notify(this.state())
    if (this.dirty) this.recovery.schedule(this.draft())
    else if (wasDirty) this.recovery.update(null)
    return { status: 'ok', revision: this.revision }
  }

  applyOperations(id, base, operations) {
    if (id !== this.id) return { status: 'stale' }
    if (base !== this.revision) return { status: 'resync', revision: this.revision }
    let result
    try {
      result = replay(this.doc.value, operations)
    } catch {
      return { status: 'resync', revision: this.revision }
    }
    return this.accept(result.value, result.changed)
  }

  resync(id, base, value) {
    if (id !== this.id) return { status: 'stale' }
    if (base !== this.revision) return { status: 'resync', revision: this.revision }
    return this.accept(validate(value))
  }

  replace(doc) {
    this.id++
    this.revision++
    this.doc = doc
    this.baseline = doc.value
    this.changed.clear()
    this.dirty = false
    this.notify(this.state(true))
    return this.recovery.update(null)
  }

  async save(asCopy = false) {
    const snapshot = this.doc
    if (!asCopy && snapshot.file && !this.dirty) return true
    const needsJson = !plain(snapshot.value)
    if (snapshot.file && !isNote(snapshot.file) && needsJson) {
      if (!asCopy && !await this.ui.richCopy()) return false
      asCopy = true
    }
    let target = asCopy || !snapshot.file ? await this.ui.destination(snapshot.file, needsJson) : snapshot.file
    if (!target) return false
    let version
    for (;;) {
      const data = serialize(snapshot, target)
      try {
        // The native Save As dialog confirms replacement of a different target.
        version = await this.write(target, data, target === snapshot.file ? snapshot.version : undefined)
        break
      } catch (error) {
        if (error.code !== 'CONFLICT') throw error
        if (!await this.ui.conflict()) return false
        target = await this.ui.destination(snapshot.file, needsJson)
        if (!target || target === snapshot.file) return false
      }
    }
    // Keep edits that arrived while the dialog or disk write was in progress.
    this.doc = { ...this.doc, file: target, version }
    this.baseline = snapshot.value
    this.dirty = this.compare()
    this.refresh++
    this.notify(this.state())
    await this.recovery.update(this.draft())
    return !this.dirty
  }

  async mayLeave() {
    if (!this.dirty) return true
    const choice = await this.ui.unsaved(this.state().name)
    if (choice === 'save') return this.save()
    return choice === 'discard'
  }

  // Only the latest outstanding read may transition the document. Dialogs
  // and writes are exclusive, while edits continue to update the revision.
  async command(action, file, authorize) {
    if (this.busy) return false
    const request = ++this.request
    let next
    if (action === 'open') {
      try {
        const target = file || await this.ui.open()
        if (!target || request !== this.request) return false
        if (authorize && file) await authorize(target)
        next = await this.read(target)
      } catch (error) {
        if (request === this.request) this.ui.error(error.message)
        return false
      }
      if (request !== this.request) return false
    }

    this.error = null
    this.busy = true
    this.notify(this.state())
    try {
      if (action === 'save' || action === 'saveAs') return await this.save(action === 'saveAs')
      if (!['new', 'open', 'close'].includes(action)) return false
      const revision = this.revision
      const before = this.refresh
      if (!await this.mayLeave() || revision !== this.revision) return false
      if (action === 'close') {
        await this.recovery.update(null)
        return revision === this.revision
      }
      // Reopening A after choosing Save must use the just-written version.
      if (next?.file && next.file === this.doc.file && this.refresh !== before) next = await this.read(next.file)
      if (revision !== this.revision) return false
      await this.replace(next || blank())
      return true
    } catch (error) {
      this.error = error.message
      this.ui.error(error.message)
      return false
    } finally {
      this.busy = false
      this.notify(this.state())
    }
  }
}

module.exports = { DocumentSession }
