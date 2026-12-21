const { execFile } = require('node:child_process')

// A separate interpreter per execution. Source travels on stdin so no tabs
// share a script file. This is local Python with the account's permissions.
class PythonJobs {
  constructor({ cwd, timeout = 15000, limit = 3 }) {
    this.cwd = cwd
    this.timeout = timeout
    this.limit = limit
    this.jobs = new Map()
  }

  run(tab, id, code) {
    if (typeof id !== 'string' || typeof code !== 'string' || this.jobs.has(id)) throw Error('Invalid run')
    if (this.jobs.size >= this.limit) return { status: 'error', error: 'All Python workers are busy. Try again shortly.' }
    const start = Date.now()
    return new Promise(resolve => {
      const job = { tab }
      const child = execFile('python3', ['-u', '-'], { cwd: this.cwd, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
        clearTimeout(job.timer)
        this.jobs.delete(id)
        resolve({
          status: job.status || (error ? 'error' : 'success'),
          exitCode: error ? (typeof error.code === 'number' ? error.code : undefined) : 0,
          error: error && !job.status && !stderr ? error.message : undefined,
          stdout, stderr, durationMs: Date.now() - start
        })
      })
      job.stop = status => {
        if (job.status) return
        job.status = status
        child.kill('SIGKILL')
      }
      this.jobs.set(id, job)
      job.timer = setTimeout(() => job.stop('timeout'), this.timeout)
      // An interpreter that exits before reading the whole input can close stdin.
      child.stdin.on('error', () => {})
      child.stdin.end(code)
    })
  }

  cancel(tab, id) {
    const job = this.jobs.get(id)
    if (job && job.tab === tab) job.stop('cancelled')
  }

  dispose(tab) {
    for (const job of this.jobs.values()) {
      if (tab === undefined || job.tab === tab) job.stop('cancelled')
    }
  }
}

module.exports = { PythonJobs }
