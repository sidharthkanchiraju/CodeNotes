// Frontend regression checks that need a real browser: layout, focus, caret
// movement, input methods and the clipboard events. Build first, then run
//   node src/components/frontend.desktop.cjs
// It uses a disposable profile and a hidden window, blocks the network, and
// never touches the system clipboard.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')

const repo = path.join(__dirname, '../..')

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mdcn-frontend-'))
  try {
    const run = require('node:child_process').spawnSync(require('electron'), ['--user-data-dir=' + profile, __filename], {
      stdio: 'inherit', timeout: 90000, env: { ...process.env, MDCN_PROFILE: profile }
    })
    if (run.error) throw run.error
    process.exitCode = run.status ?? 1
  } finally {
    fs.rmSync(profile, { recursive: true, force: true })
  }
} else {
  const { app, dialog, session } = require('electron')
  const profile = process.env.MDCN_PROFILE
  assert.ok(profile && process.argv.includes('--user-data-dir=' + profile))
  const root = path.join(profile, 'Documents', 'MDCodeNotes')
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
  app.setPath('documents', path.dirname(root))
  app.dock?.hide()
  const dialogs = []
  dialog.showMessageBox = async (_, options) => { dialogs.push(options.message); return { response: 1 } } // Don't save
  dialog.showSaveDialog = async () => ({ canceled: true })
  Object.defineProperty(app, 'isPackaged', { value: true })
  app.whenReady().then(() => session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true })))

  // ---- Notes used by the checks ---------------------------------------------
  const block = (type, text) => ({ type, children: [{ text }] })
  const p = text => block('paragraph', text)
  const code = (text, language = 'python') => ({ type: 'code', language, children: [{ text }] })
  const LONG_NAME = 'A quarterly research notebook with an unusually long file name that keeps going past any sensible limit'
  const put = (name, value) => {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(value))
  }
  put('short.json', [p('x')])
  put('other.json', [p('Other')])
  put('paste.json', [p('')])
  put('mixed.json', [p('one'), code('def f():\n    pass'), p('two')])
  put('long.json', Array.from({ length: 300 }, (_, i) => p(`Paragraph ${i} lorem ipsum dolor sit amet`)))
  put(LONG_NAME + '.json', [p('Long name')])
  put('wide.json', [
    block('heading1', 'Heading'), block('blockquote', 'First line'), block('blockquote', 'Second line'),
    { type: 'bulleted-list', children: [block('list-item', 'item')] }, p('x'.repeat(400)),
    code('# comment\nvalue = "text" + 1  # ' + 'very long line '.repeat(30)), code('raise ValueError("bad " + "x" * 300)')
  ])
  let folder = ''
  for (let i = 1; i <= 12; i++) put((folder += `Level ${i}/`) + `note ${i}.json`, [p('n')])

  app.once('browser-window-created', (_, win) => {
    win.hide()
    win.webContents.setBackgroundThrottling(false)
    win.webContents.once('did-finish-load', () => run(win).then(failed => app.exit(failed ? 1 : 0), error => {
      console.error(error)
      app.exit(1)
    }))
  })
  require(path.join(repo, 'public/electron'))

  async function run(win) {
    const wc = win.webContents
    wc.debugger.attach('1.3')
    const cdp = (method, params) => wc.debugger.sendCommand(method, params)
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
    const js = source => wc.executeJavaScript(source, true)
    const call = (fn, ...args) => js(`(${fn})(...${JSON.stringify(args)})`)
    const until = async (condition, label) => {
      for (let i = 0; i < 150; i++) {
        if (await condition()) return
        await wait(20)
      }
      throw Error('Timed out: ' + label)
    }

    // ---- Driving the page ----------------------------------------------------
    const mac = process.platform === 'darwin'
    const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8, Mod: mac ? 4 : 2 }
    const KEYS = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, F10: 121 }
    // On macOS the system, not the browser, turns these keys into edits.
    const COMMANDS = mac ? { Enter: ['insertNewline'], 'Mod+Backspace': ['deleteToBeginningOfLine'] } : {}
    const key = async combo => {
      const parts = combo.split('+')
      const name = parts.pop()
      const event = {
        key: name, code: name.length === 1 ? 'Key' + name.toUpperCase() : name,
        windowsVirtualKeyCode: KEYS[name] || name.toUpperCase().charCodeAt(0),
        modifiers: parts.reduce((all, part) => all | MODIFIERS[part], 0)
      }
      const text = name === 'Enter' ? '\r' : undefined
      await cdp('Input.dispatchKeyEvent', { ...event, type: text ? 'keyDown' : 'rawKeyDown', text, commands: COMMANDS[combo] || [] })
      await cdp('Input.dispatchKeyEvent', { ...event, type: 'keyUp' })
      await wait(60)
    }
    const type = async text => {
      for (const char of text) {
        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: char, text: char })
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: char })
      }
      await wait(60)
    }
    const click = async (x, y) => {
      for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
      await wait(150)
    }
    const press = async label => {
      await call(label => [...document.querySelectorAll('button,[role=treeitem]')]
        .find(el => (el.getAttribute('aria-label') || el.title || el.textContent) === label).click(), label)
      await wait(60)
    }
    const open = async name => {
      await press(name)
      await until(() => call(name => document.querySelector('[role=tab]').title === name, name), 'open ' + name)
      await wait(60)
    }
    const size = async (width, height) => {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
      await wait(150)
    }
    const scroll = async top => {
      await call(top => { document.querySelector('.mdn-main__canvas').scrollTop = top }, top)
      await wait(150)
    }
    // Select through the browser, as a user does. A point is [block index, offset].
    const select = async (anchor, focus = anchor) => {
      await call((anchor, focus) => {
        const editor = document.querySelector('[data-slate-editor]')
        editor.focus({ preventScroll: true })
        const point = ([index, offset]) => {
          const string = editor.children[index].querySelector('[data-slate-string],[data-slate-zero-width]')
          return [string.firstChild, offset]
        }
        window.getSelection().setBaseAndExtent(...point(anchor), ...point(focus))
      }, anchor, focus)
      await wait(170) // slate-react reads the selection on a delay
    }
    // Blocks as text, from the page: "code:x = 1".
    const blocks = () => call(() => [...document.querySelector('[data-slate-editor]').children].map(el => {
      const read = selector => [...el.querySelectorAll(selector)].map(node => node.textContent.replace(/\u200b/g, ''))
      // Slate draws an extra line break at the end of code, so read the highlighted lines.
      const text = el.tagName === 'PRE' ? read('.mdn-code__line').join('\n') : read('[data-slate-string]').join('')
      return `${el.tagName.toLowerCase()}:${text}`
    }))
    const focused = () => call(() => document.activeElement.getAttribute('aria-label') || document.activeElement.tagName)
    const saved = () => js('window.electronAPI.getSaved().then(state => state.value)')
    const theme = async name => {
      if (await js('document.documentElement.dataset.theme') !== name) await press(`Switch to ${name} theme`)
      await wait(250)
    }

    let failed = 0
    const check = async (name, fn) => {
      try {
        await fn()
        console.log('PASS', name)
      } catch (error) {
        failed++
        console.log('FAIL', name + '\n     ' + String(error.message).split('\n').slice(0, 12).join('\n     '))
      }
    }

    await until(() => js('!!document.querySelector("[data-slate-editor]")'), 'editor')
    await until(() => js('!!document.querySelector("[role=treeitem]")'), 'explorer')
    await size(1200, 800)

    // ---- Editing -------------------------------------------------------------
    await check('Clicking the empty page below a note focuses it', async () => {
      await open('short.json')
      await js('document.activeElement.blur()')
      await click(700, 690)
      assert.equal(await focused(), 'Note')
    })

    await check('Select All and typing replace the note', async () => {
      await open('mixed.json')
      await select([0, 1])
      await key('Mod+a')
      await key('Backspace')
      assert.deepEqual(await blocks(), ['p:'])
      await key('Mod+z')
      assert.deepEqual(await blocks(), ['p:one', 'pre:def f():\n    pass', 'p:two'])
    })

    await check('Deleting to the start of a code line removes all of it', async () => {
      if (!mac) return // Only macOS has a key for this.
      await open('short.json')
      await open('mixed.json')
      await select([1, 17])
      await key('Mod+Backspace')
      assert.deepEqual(await blocks(), ['p:one', 'pre:def f():\n', 'p:two'])
    })

    await check('Edit > Undo in the app menu undoes typing', async () => {
      await open('short.json')
      await select([0, 1])
      await type(' more')
      await wait(150)
      wc.undo()
      await wait(150)
      assert.deepEqual(await blocks(), ['p:x'])
    })

    await check('Text being composed with an input method is visible in code', async () => {
      await open('mixed.json')
      await select([1, 8])
      await cdp('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 })
      await wait(120)
      const color = () => call(() => getComputedStyle(document.querySelector('.mdn-code__text')).color)
      assert.notEqual(await color(), 'rgba(0, 0, 0, 0)')
      await cdp('Input.insertText', { text: '日本' })
      await wait(60)
      assert.equal(await color(), 'rgba(0, 0, 0, 0)')
      assert.equal((await blocks())[1], 'pre:def f():日本\n    pass')
      assert.ok(await js('document.querySelector(".mdn-code__highlight").textContent.includes("日本")'))
    })

    await check('Copying across a code cell copies the note only', async () => {
      await open('short.json')
      await open('mixed.json')
      await select([0, 0], [2, 3])
      const copied = await call(() => {
        const data = new DataTransfer()
        document.querySelector('[data-slate-editor]').dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }))
        return [data.getData('text/plain'), data.getData('text/html')]
      })
      assert.equal(copied[0], 'one\ndef f():\n    pass\ntwo')
      assert.doesNotMatch(copied[1], /Run|<select|<button/)
    })

    // ---- Focus and scrolling ---------------------------------------------------
    await check('Saving with the keyboard keeps focus on Save', async () => {
      await open('other.json')
      await select([0, 5])
      await type('!')
      await wait(400)
      await call(() => document.querySelector('[aria-label=Save]').focus())
      await key('Enter')
      await until(saved, 'save')
      await wait(200)
      assert.equal(await focused(), 'Save')
    })

    await check('A note opens at its top', async () => {
      await open('long.json')
      await scroll(3000)
      await open('wide.json')
      assert.equal(await js('document.querySelector(".mdn-main__canvas").scrollTop'), 0)
    })

    const toolbar = () => call(() => {
      const bar = document.querySelector('.mdn-floating-toolbar')
      const { top, bottom } = bar.getBoundingClientRect()
      const view = document.querySelector('.mdn-main__canvas').getBoundingClientRect()
      return { shown: getComputedStyle(bar).visibility === 'visible', inView: top >= view.top && bottom <= view.bottom }
    })
    await check('The toolbar stays in view for a selection longer than the window', async () => {
      await open('long.json')
      await select([0, 0], [299, 5])
      await scroll(4000)
      await wait(150)
      assert.deepEqual(await toolbar(), { shown: true, inView: true })
    })
    await check('The toolbar hides when its selection is scrolled away', async () => {
      await open('short.json')
      await open('long.json')
      await select([5, 0], [5, 9])
      assert.deepEqual(await toolbar(), { shown: true, inView: true })
      await scroll(1500)
      await wait(150)
      assert.equal((await toolbar()).shown, false)
    })

    // ---- Layout ----------------------------------------------------------------
    await check('The page does not move sideways when a note needs a scrollbar', async () => {
      const left = () => js('document.querySelector(".mdn-page").getBoundingClientRect().left')
      await open('short.json')
      const short = await left()
      await open('long.json')
      assert.equal(await left(), short)
    })

    await check('A long file name is shown in full above the note', async () => {
      await open(LONG_NAME + '.json')
      const title = await call(() => {
        const el = document.querySelector('.mdn-page .mdn-title h1, .mdn-page h1, .mdn-page .mdn-title input')
        return { text: el.value || el.textContent, clipped: el.scrollWidth - el.clientWidth }
      })
      assert.deepEqual(title, { text: LONG_NAME + '.json', clipped: 0 })
    })

    await check('Consecutive quote lines read as one quote', async () => {
      await open('wide.json')
      const gap = await call(() => {
        const [first, second] = document.querySelectorAll('blockquote')
        return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom
      })
      assert.ok(gap <= 0.5, `gap of ${gap}px`)
    })

    await check('The code language is followed directly by its arrow', async () => {
      const gap = await call(() => {
        const label = document.querySelector('.mdn-code__language')
        const context = document.createElement('canvas').getContext('2d')
        const value = label.querySelector('.mdn-code__language-value') || label.querySelector('select')
        const style = getComputedStyle(value)
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        const textEnd = value.getBoundingClientRect().left + parseFloat(style.paddingLeft) + context.measureText('Python').width
        return label.querySelector('svg').getBoundingClientRect().left - textEnd
      })
      assert.ok(gap < 10, `gap of ${gap}px`)
    })

    await check('Tooltips open inside the window', async () => {
      const clipped = await call(() => [...document.querySelectorAll('[data-tip]')].filter(el => !el.closest('.mdn-floating-toolbar')).map(el => {
        const style = getComputedStyle(el, '::after')
        const box = el.getBoundingClientRect()
        const { e, f } = new DOMMatrix(style.transform)
        const left = box.left + el.clientLeft + parseFloat(style.left) + e
        const top = box.top + el.clientTop + parseFloat(style.top) + f
        const over = Math.max(-left, left + parseFloat(style.width) - innerWidth, -top, top + parseFloat(style.height) - innerHeight)
        return over > 0 ? `${el.dataset.tip} by ${Math.round(over)}px` : null
      }).filter(Boolean))
      assert.deepEqual(clipped, [])
    })

    await check('Names stay readable twelve folders deep', async () => {
      for (let i = 1; i <= 12; i++) {
        await press(`Level ${i}`)
        await until(() => call(name => !!document.querySelector(`[role=treeitem][title="${name}"]`), `note ${i}.json`), 'folder ' + i)
      }
      const narrowest = await call(() => Math.min(...[...document.querySelectorAll('.mdn-tree__name')].map(el => el.getBoundingClientRect().width)))
      assert.ok(narrowest >= 100, `${narrowest}px`)
      await press('Level 1')
    })

    // Text and icon contrast (WCAG AA), measured on the rendered page.
    const contrast = () => call(() => {
      const parse = color => { const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number); return [r, g, b, a] }
      const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
      const luminance = color => {
        const [r, g, b] = color.map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const background = el => {
        const layers = []
        for (let node = el; node; node = node.parentElement) {
          const color = parse(getComputedStyle(node).backgroundColor)
          if (color[3]) layers.push(color)
          if (color[3] === 1) break
        }
        return layers.reduceRight((under, layer) => over(layer, under), [255, 255, 255, 1])
      }
      const ratio = el => {
        const under = background(el)
        const values = [luminance(over(parse(getComputedStyle(el).color), under)), luminance(under)].sort((a, b) => b - a)
        return (values[0] + 0.05) / (values[1] + 0.05)
      }
      const low = []
      let count = 0
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const el = walker.currentNode.parentElement
        const text = walker.currentNode.data.trim()
        if (!text || el.closest('.mdn-code__text,.mdn-sr-only,option,select,script,noscript,button:disabled') || getComputedStyle(el).visibility === 'hidden') continue
        count++
        if (ratio(el) < 4.5) low.push(`${text.slice(0, 30)}: ${ratio(el).toFixed(2)}`)
      }
      for (const icon of document.querySelectorAll('svg.mdn-icon')) {
        if (!icon.closest('button:disabled') && ratio(icon) < 3) low.push(`icon ${icon.closest('button')?.getAttribute('aria-label')}: ${ratio(icon).toFixed(2)}`)
      }
      return { low: [...new Set(low)], enough: count > 30 }
    })
    await size(1200, 2000)
    for (const name of ['dark', 'light']) {
      await check(`Text and icons have enough contrast in the ${name} theme`, async () => {
        await theme(name)
        await open('short.json')
        await open('wide.json')
        const good = { low: [], enough: true }
        assert.deepEqual(await contrast(), good)
        await select([1, 0], [1, 5])
        assert.deepEqual(await contrast(), good, 'toolbar')
        await key('Mod+p')
        await wait(200)
        assert.deepEqual(await contrast(), good, 'palette')
        await key('Escape')
      })
    }
    await theme('dark')

    await check('Nothing overflows sideways in a narrow window, and the note is not covered', async () => {
      for (const width of [960, 640, 480, 360]) {
        await size(width, 600)
        const state = await call(() => {
          const canvas = document.querySelector('.mdn-main__canvas')
          const outside = [...document.querySelectorAll('button')].filter(el => !el.closest('.mdn-floating-toolbar') && el.getClientRects().length)
            .filter(el => el.getBoundingClientRect().right > innerWidth + 1).map(el => el.getAttribute('aria-label'))
          const page = document.querySelector('.mdn-page').getBoundingClientRect()
          const sidebar = document.querySelector('.mdn-sidebar')?.getBoundingClientRect()
          return {
            overflow: Math.max(canvas.scrollWidth - canvas.clientWidth, document.documentElement.scrollWidth - innerWidth),
            outside, covered: !!sidebar && sidebar.width > 0 && sidebar.right > page.left + 1
          }
        })
        assert.deepEqual({ width, ...state }, { width, overflow: 0, outside: [], covered: false })
      }
      await select([1, 0], [1, 5])
      const bar = await call(() => { const { left, right } = document.querySelector('.mdn-floating-toolbar').getBoundingClientRect(); return left >= 0 && right <= innerWidth })
      assert.ok(bar, 'the toolbar fits a 360px window')
    })
    await size(1200, 800)

    await check('Code is painted once in high contrast mode', async () => {
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] })
      const shown = await call(() => getComputedStyle(document.querySelector('.mdn-code__highlight')).display)
      await cdp('Emulation.setEmulatedMedia', { features: [] })
      assert.equal(shown, 'none')
    })

    // Last: when this breaks, the app cannot open another note.
    await check('A paste from another Slate app can be saved, and other notes still open', async () => {
      await open('paste.json')
      await select([0, 1])
      await call(() => {
        const data = new DataTransfer()
        const nodes = [{ type: 'callout', id: 1, children: [{ text: 'foreign', underline: true }] }]
        data.setData('application/x-slate-fragment', btoa(encodeURIComponent(JSON.stringify(nodes))))
        document.querySelector('[data-slate-editor]').dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertFromPaste', dataTransfer: data, bubbles: true, cancelable: true }))
      })
      await wait(150)
      await press('Save')
      await until(saved, 'save')
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'paste.json'), 'utf8')), [p('foreign')])
      await open('other.json')
      assert.deepEqual(dialogs.filter(message => /invalid/i.test(message)), [])
    })

    console.log(failed ? `${failed} checks failed` : 'All frontend checks passed')
    return failed
  }
}
