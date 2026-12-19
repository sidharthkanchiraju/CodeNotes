const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')

const extensions = ['json', 'md', 'markdown', 'txt']
const blockTypes = new Set(['paragraph', 'heading1', 'heading2', 'heading3', 'code'])
const marks = ['bold', 'italic', 'strikethrough']
const fingerprint = bytes => createHash('sha256').update(bytes).digest('hex')
const paragraph = text => ({ type: 'paragraph', children: [{ text }] })
const isNote = file => path.extname(file).toLowerCase() === '.json'

function validate(value) {
  const invalid = () => { throw new Error('Invalid note. Expected a non-empty array of text blocks.') }
  if (!Array.isArray(value) || !value.length) invalid()
  for (const block of value) {
    // Older versions unset the paragraph type when toggling a heading off.
    if (!block || !blockTypes.has(block.type ?? 'paragraph') ||
        !Array.isArray(block.children) || !block.children.length ||
        Object.keys(block).some(k => !['type', 'children'].includes(k))) invalid()
    for (const leaf of block.children) {
      if (typeof leaf?.text !== 'string' || Object.keys(leaf).some(k =>
        k !== 'text' && (!marks.includes(k) || typeof leaf[k] !== 'boolean'))) invalid()
    }
  }
  return value
}

function plain(value) {
  return value.every(block => (block.type ?? 'paragraph') === 'paragraph' &&
    block.children.every(leaf => marks.every(key => !leaf[key])))
}

function checkExtension(file) {
  if (!extensions.includes(path.extname(file).slice(1).toLowerCase())) {
    throw new Error('Choose a .json note or a .md, .markdown or .txt text file.')
  }
}

async function readDocument(file) {
  if (!(await fs.lstat(file)).isFile()) throw new Error('Select a regular file.')
  const bytes = await fs.readFile(file)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (text.includes('\0')) throw new Error('Cannot open binary content as text.')
  const bom = bytes.subarray(0, 3).equals(Buffer.from('\uFEFF'))
  const eol = text.match(/\r\n|\r|\n/)?.[0] || '\n'
  const value = isNote(file) ? validate(JSON.parse(text)) : [paragraph(text.replace(/\r\n?/g, '\n'))]
  // Other UTF-8 sources are readable, but must be saved to a new note.
  if (!extensions.includes(path.extname(file).slice(1).toLowerCase())) {
    return { file: null, value, bom, eol, imported: path.basename(file) }
  }
  return { file, value, bom, eol, version: fingerprint(bytes) }
}

function serialize(doc, file) {
  checkExtension(file)
  validate(doc.value)
  if (!isNote(file) && !plain(doc.value)) throw new Error('Choose .json to keep formatting and code blocks.')
  const text = isNote(file) ? JSON.stringify(doc.value) : doc.value
    .map(block => block.children.map(leaf => leaf.text).join('')).join('\n')
    .replace(/\r\n?|\n/g, doc.eol || '\n')
  return (doc.bom ? '\uFEFF' : '') + text
}

const conflict = () => Object.assign(new Error('The file changed or was removed outside MDCodeNotes.'), { code: 'CONFLICT' })

// Stage beside the destination so an interrupted write cannot truncate a note.
// An absent destination is created exclusively, never by replacing a racing file.
async function atomicWrite(file, text, expected) {
  const temp = path.join(path.dirname(file), '.mdcn-' + randomUUID() + '.tmp')
  const handle = await fs.open(temp, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(text)
      await handle.sync()
    } finally {
      await handle.close()
    }
    const stat = await fs.lstat(file).catch(error => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (stat && !stat.isFile()) throw new Error('Cannot replace a folder or symbolic link.')
    if (expected !== undefined && (stat ? fingerprint(await fs.readFile(file)) : null) !== expected) {
      throw conflict()
    }
    if (stat) {
      await fs.chmod(temp, stat.mode & 0o777)
      await fs.rename(temp, file)
    } else {
      await fs.link(temp, file)
    }
    return fingerprint(text)
  } finally {
    await fs.unlink(temp).catch(() => {})
  }
}

async function assertInside(root, folder) {
  const relative = path.relative(await fs.realpath(root), await fs.realpath(folder))
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Choose this folder as a workspace first.')
  }
}

async function listDirectory(root, folder = root) {
  await assertInside(root, folder)
  const entries = await fs.readdir(folder, { withFileTypes: true })
  return entries.filter(item => item.isDirectory() ||
    (item.isFile() && !item.name.startsWith('.mdcn-')))
    .map(item => ({ name: item.name, path: path.join(folder, item.name), type: item.isDirectory() ? 'folder' : 'file' }))
    .sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1)
}

// Bound the age of the first unsaved edit even during continuous typing.
class Recovery {
  constructor(dir, report) {
    this.file = path.join(dir, 'draft-v1.json')
    this.report = report
    this.pending = Promise.resolve()
    this.sequence = 0
  }

  async read() {
    try {
      const record = JSON.parse(await fs.readFile(this.file, 'utf8'))
      if (record.schema !== 1 || typeof record.name !== 'string') throw Error('Unknown draft format')
      return { name: record.name, value: validate(record.value) }
    } catch (error) {
      if (error.code === 'ENOENT') return null
      if (error.code) {
        this.report('Could not read recovery storage. ' + error.message)
        return null
      }
      const archive = this.file + '.unreadable-' + randomUUID()
      await fs.rename(this.file, archive)
      this.report('Could not read the recovery draft. Preserved it at ' + archive)
      return null
    }
  }

  schedule(draft) {
    this.latest = draft
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.flush(), 500)
    this.deadline ??= setTimeout(() => this.flush(), 5000)
  }

  flush() {
    return this.latest ? this.update(this.latest) : this.pending
  }

  // Explicit writes and clears supersede both timers. Serialize disk operations
  // so a previous draft can never finish after a successful save or discard.
  update(draft) {
    clearTimeout(this.idle)
    clearTimeout(this.deadline)
    this.latest = this.deadline = null
    const seq = ++this.sequence
    this.pending = this.pending.then(async () => {
      if (seq !== this.sequence) return false
      if (draft) await atomicWrite(this.file, JSON.stringify({ schema: 1, ...draft }))
      else await fs.rm(this.file, { force: true })
      this.failed = false
      return true
    }).catch(error => {
      if (!this.failed) this.report('Draft recovery failed. Save your work manually. ' + error.message)
      this.failed = true
      return false
    })
    return this.pending
  }
}

module.exports = { extensions, paragraph, validate, plain, isNote, readDocument, serialize, atomicWrite, assertInside, listDirectory, Recovery }
