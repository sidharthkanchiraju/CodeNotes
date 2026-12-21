// The parts that keep typing fast in long notes, and toolbar placement.
import { createLineHighlighter } from './syntax'
import { placeToolbar } from './FloatingToolbar'

const plain = lines => lines.map(line => line.tokens)

test('an edit re-highlights only the lines it affects', () => {
  const highlight = createLineHighlighter()
  const source = Array.from({ length: 1000 }, (_, i) => `x${i} = ${i}`)
  const before = highlight(source.join('\n'), 'python')
  source[500] += '0'
  const typed = highlight(source.join('\n'), 'python')
  expect(typed.filter((line, i) => line !== before[i])).toHaveLength(1)
  // React keeps the element of the edited line.
  expect(typed[500].key).toBe(before[500].key)

  source.splice(10, 0, 'new line')
  const inserted = highlight(source.join('\n'), 'python')
  expect(inserted.filter(line => !typed.includes(line))).toHaveLength(1)
  expect(highlight(source.join('\n'), 'javascript')[0]).not.toBe(inserted[0])
})

test('incremental highlighting always equals highlighting from scratch', () => {
  let seed = 11
  const pick = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
  const PIECES = ['"""', "'''", '`', '/*', '*/', '\n', '\n', '"', "'", '# c', '// d', 'def f', '\\', ' x ', '1']
  for (const language of ['python', 'javascript', 'bash', 'json', 'plain']) {
    const highlight = createLineHighlighter()
    let text = ''
    for (let i = 0; i < 300; i++) {
      const start = pick(text.length + 1)
      text = text.slice(0, start) + PIECES[pick(PIECES.length)] + text.slice(start + pick(4))
      const lines = highlight(text, language)
      expect(plain(lines)).toEqual(plain(createLineHighlighter()(text, language)))
      expect(new Set(lines.map(line => line.key)).size).toBe(lines.length)
    }
  }
})

test('the toolbar stays inside the visible part of the note', () => {
  const view = { top: 80, bottom: 780 }
  const line = top => ({ top, bottom: top + 20 })
  const place = (first, last = first) => placeToolbar({ first: line(first), last: line(last) }, 36, view)
  expect(place(300)).toEqual({ top: 256, placement: 'top' })
  // No room above: below the selection.
  expect(place(90)).toEqual({ top: 118, placement: 'bottom' })
  // The selection fills the view (Select All in a long note).
  expect(place(-500, 4000)).toEqual({ top: 88, placement: 'bottom' })
  // Scrolled away: hidden, rather than floating over the header.
  expect(place(-200)).toBeNull()
  expect(place(900)).toBeNull()
})
