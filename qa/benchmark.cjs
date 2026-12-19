// Run with Node. Exercises the real context bridge, Electron IPC, document
// session and recovery disk writes. No React rendering or DOM layout.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mdcn-perf-'))
  try {
    const run = spawnSync(require('electron'), ['--user-data-dir=' + profile, __filename], {
      stdio: 'inherit', timeout: 180000, env: { ...process.env, MDCN_BENCH: profile }
    })
    if (run.error) throw run.error
    assert.equal(run.status, 0)
  } finally {
    fs.rmSync(profile, { recursive: true, force: true })
  }
} else {
  const { app, BrowserWindow, ipcMain } = require('electron')
  const { Recovery, paragraph } = require('../public/documents')
  const { DocumentSession } = require('../public/session')
  const profile = process.env.MDCN_BENCH
  assert.ok(profile && process.argv.includes('--user-data-dir=' + profile))
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
  const recovery = new Recovery(profile, error => { throw Error(error) })
  const session = new DocumentSession({ recovery, ui: {}, notify: () => {} })
  const incremental = typeof session.applyOperations === 'function'
  const rounds = 3
  const count = 20
  const step = 80
  let writes = 0
  let bytes = 0
  // Observe successful installs of recovery snapshots, including initial creation.
  for (const method of ['rename', 'link']) {
    const original = fs.promises[method]
    fs.promises[method] = async (from, to) => {
      await original(from, to)
      if (to === recovery.file) {
        writes++
        bytes += fs.statSync(to).size
      }
    }
  }

  // Run in the renderer. Use a fresh immutable edit in both cases.
  async function type({ id, revision, value, incremental, count, step }) {
    const samples = []
    let payload = 0, first = 0
    const started = performance.now()
    for (let i = 0; i < count; i++) {
      const offset = value[0].children[0].text.length
      const operations = [{ type: 'insert_text', path: [0, 0], offset, text: 'a' }]
      value[0] = { type: 'paragraph', children: [{ text: value[0].children[0].text + 'a' }] }
      const args = incremental ? [id, revision + i, operations] : [id, value]
      const t = performance.now()
      const result = await window.electronAPI.edit(...args)
      samples.push(performance.now() - t)
      if (incremental && result?.revision !== revision + i + 1) throw Error('Edit was not acknowledged')
      // ASCII fixture, so compact JSON length is a byte estimate, not wire size.
      if (!i || incremental) payload += JSON.stringify(args).length
      if (i && !incremental) payload += first + i
      if (!i) first = payload
      if (i + 1 < count) await new Promise(r => setTimeout(r, Math.max(0, step - (performance.now() - t))))
    }
    return { samples, payload, duration: performance.now() - started }
  }

  async function run() {
    const win = new BrowserWindow({ show: false, webPreferences: {
      backgroundThrottling: false, preload: path.join(__dirname, '../public/preload.js')
    } })
    ipcMain.handle('edit', (_, ...args) => incremental ? session.applyOperations(...args) : session.edit(...args))
    await win.loadURL('data:text/html,<title>MDCodeNotes benchmark</title>')
    console.log(JSON.stringify({ platform: process.platform, arch: process.arch, cpu: os.cpus()[0].model,
      electron: process.versions.electron, incremental, rounds, count, step }))
    for (const kib of [1, 10, 100, 1024, 5120, 10240]) {
      const samples = []
      const runs = []
      for (let round = 0; round < (kib === 1 ? 1 : rounds); round++) {
        const value = Array.from({ length: Math.ceil(kib / 4) }, (_, index) =>
          paragraph('x'.repeat(Math.min(4096, kib * 1024 - index * 4096))))
        await session.replace({ file: null, value })
        writes = bytes = 0
        const input = { id: session.id, revision: session.revision, value, incremental, count, step }
        const result = await win.webContents.executeJavaScript('(' + type + ')(' + JSON.stringify(input) + ')')
        const started = Date.now()
        while (Date.now() - started < 5000) {
          if (fs.existsSync(recovery.file) && JSON.parse(fs.readFileSync(recovery.file)).value[0].children[0].text.endsWith('a'.repeat(count))) break
          await new Promise(r => setTimeout(r, 50))
        }
        await recovery.pending
        const disk = JSON.parse(fs.readFileSync(recovery.file))
        assert.equal(disk.value[0].children[0].text, value[0].children[0].text + 'a'.repeat(count))
        assert.deepEqual(disk.value, session.doc.value)
        samples.push(...result.samples)
        runs.push({ payload: result.payload, writes, bytes, duration: Math.round(result.duration) })
      }
      if (kib === 1) continue // warm-up
      samples.sort((a,b) => a - b)
      const pct = p => +samples[Math.ceil(samples.length * p) - 1].toFixed(3)
      console.log(JSON.stringify({ kib, p50: pct(0.5), p95: pct(0.95), runs }))
    }
  }
  app.whenReady().then(run).then(() => app.exit(0), error => { console.error(error); app.exit(1) })
}
