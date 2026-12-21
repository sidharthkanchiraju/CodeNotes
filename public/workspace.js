const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { Recovery, readDocument, atomicWrite } = require('./documents')
const { DocumentSession } = require('./session')

const draftName = /^draft-(?:v1|[a-f0-9-]{36})\.json$/

// One owner per open path. realpath also resolves aliases via parent folders.
async function identity(file) {
  const real = await fs.realpath(file).catch(async error => {
    if (error.code !== 'ENOENT') throw error
    return path.join(await fs.realpath(path.dirname(file)), path.basename(file))
  })
  return process.platform === 'win32' ? real.toLowerCase() : real
}

class Workspace {
  constructor({ dir, ui, notify, dispose = () => {}, read = readDocument }) {
    this.dir = dir
    this.ui = ui
    this.notify = notify
    this.dispose = dispose
    this.read = read
    this.sessions = new Map()
    this.activeId = null
    this.serial = 0
    this.request = 0
    this.refresh = 0
    this.locked = false
  }

  get active() { return this.sessions.get(this.activeId) }

  // Full contents only cross the bridge for initialization and newly opened tabs.
  state(include) {
    return {
      activeId: this.activeId, refresh: this.refresh,
      tabs: Array.from(this.sessions.values(), s => s.state(include === true || include === s.id))
    }
  }

  create(doc, filename) {
    const id = randomUUID()
    const recovery = new Recovery(this.dir, this.ui.error, filename || 'draft-' + id + '.json')
    const name = doc || filename ? 'Untitled' : (++this.serial === 1 ? 'Untitled' : 'Untitled ' + this.serial)
    let lastSave = 0
    const session = new DocumentSession({
      id, doc, name, ui: this.ui, recovery,
      notify: state => {
        if (state.refresh !== lastSave) {
          lastSave = state.refresh
          this.refresh++
        }
        this.notify(this.state())
      },
      write: async (file, text, expected) => {
        const target = await identity(file)
        for (const other of this.sessions.values()) {
          if (other.key === target && other !== session) throw Error('This destination is open in another tab. Choose another file.')
        }
        const version = await atomicWrite(file, text, target === session.key ? session.doc.version : expected)
        session.key = target
        return version
      }
    })
    return session
  }

  add(session) {
    this.sessions.set(session.id, session)
    this.activeId = session.id
  }

  async initialize(legacy) {
    const files = (await fs.readdir(this.dir)).filter(name => draftName.test(name)).sort()
    let consumed = false
    for (const name of files) {
      const session = this.create(undefined, name)
      await session.initialize()
      if (session.dirty) this.add(session)
    }
    if (!files.length && legacy) {
      const session = this.create()
      consumed = await session.initialize(legacy)
      if (session.dirty) this.add(session)
    }
    if (!this.active) this.add(this.create())
    return consumed
  }

  flush() {
    return Promise.all(Array.from(this.sessions.values(), session => session.recovery.flush()))
  }

  async open(file, authorize, request) {
    const target = file || await this.ui.open()
    if (!target || request !== this.request) return false
    if (authorize && file) await authorize(target)
    const key = await identity(target)
    if (request !== this.request) return false
    const existing = Array.from(this.sessions.values()).find(s => s.key === key)
    if (existing) {
      this.activeId = existing.id
      this.notify(this.state())
      return true
    }
    const doc = await this.read(target)
    if (request !== this.request) return false
    const session = this.create(doc)
    session.key = key
    this.add(session)
    this.notify(this.state(session.id))
    return true
  }

  async command(action, arg, authorize) {
    if (this.locked) return false
    const request = ++this.request
    try {
      if (action === 'open') return await this.open(arg, authorize, request)
      if (action === 'new') {
        this.add(this.create())
        this.notify(this.state(this.activeId))
        return true
      }
      const session = arg == null ? this.active : this.sessions.get(arg)
      if (!session) return false
      if (action === 'select') {
        this.activeId = session.id
        this.notify(this.state())
        return true
      }
      this.locked = true
      try {
        if (action === 'save' || action === 'saveAs') return await session.command(action)
        if (action !== 'closeTab' || !await session.command('close')) return false
        const ids = [...this.sessions.keys()]
        const index = ids.indexOf(session.id)
        this.sessions.delete(session.id)
        this.dispose(session.id)
        if (session.id === this.activeId) this.activeId = ids[index + 1] || ids[index - 1] || null
        this.notify(this.state())
        return true
      } finally {
        this.locked = false
      }
    } catch (error) {
      if (request === this.request) this.ui.error(error.message)
      return false
    }
  }

  async closeAll() {
    if (this.locked) return false
    ++this.request
    this.locked = true
    const tabs = [...this.sessions.values()]
    const revisions = tabs.map(s => s.revision)
    try {
      // Defer discards until the last prompt succeeds. Cancel must preserve
      // every still-unsaved tab, even those for which Discard was selected.
      for (const session of tabs) {
        if (!await session.mayLeave()) return false
      }
      const changed = () => tabs.some((s, i) => s.revision !== revisions[i])
      if (changed()) return false
      await Promise.all(tabs.map(s => s.recovery.update(null)))
      if (changed()) {
        await Promise.all(tabs.map(s => s.recovery.update(s.draft())))
        return false
      }
      for (const tab of tabs) this.dispose(tab.id)
      return true
    } catch (error) {
      this.ui.error(error.message)
      return false
    } finally {
      this.locked = false
    }
  }
}

module.exports = { Workspace }
