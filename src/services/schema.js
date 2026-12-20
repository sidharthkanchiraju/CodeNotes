// CommonJS so the main process and the bundled Slate editor share one model.
// Native notes remain bare arrays for compatibility with existing files.
const BLOCK = {
  PARAGRAPH: 'paragraph', HEADING_1: 'heading1', HEADING_2: 'heading2', HEADING_3: 'heading3',
  QUOTE: 'blockquote', BULLETED_LIST: 'bulleted-list', NUMBERED_LIST: 'numbered-list',
  LIST_ITEM: 'list-item', CODE: 'code'
}
const MARK = { BOLD: 'bold', ITALIC: 'italic', STRIKETHROUGH: 'strikethrough', CODE: 'code' }
const MARKS = Object.values(MARK)
const LIST_TYPES = [BLOCK.BULLETED_LIST, BLOCK.NUMBERED_LIST]
const HEADING_TYPES = [BLOCK.HEADING_1, BLOCK.HEADING_2, BLOCK.HEADING_3]
const LANGUAGES = [
  { id: 'python', label: 'Python' }, { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' }, { id: 'json', label: 'JSON' },
  { id: 'bash', label: 'Shell' }, { id: 'plain', label: 'Plain text' }
]
const DEFAULT_CODE_LANGUAGE = 'python'
const paragraph = text => ({ type: BLOCK.PARAGRAPH, children: [{ text }] })
const getBlockType = node => node?.type ?? BLOCK.PARAGRAPH
const textTypes = [BLOCK.PARAGRAPH, ...HEADING_TYPES, BLOCK.QUOTE, BLOCK.CODE]

function validate(value) {
  function invalid() { throw new Error('Invalid note. Check the block types, text, formatting and code languages.') }
  function block(node, item) {
    if (!node || !Array.isArray(node.children) || !node.children.length) invalid()
    const type = getBlockType(node)
    const list = LIST_TYPES.includes(type)
    if (item ? type !== BLOCK.LIST_ITEM : !list && !textTypes.includes(type)) invalid()
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'children') continue
      if (key !== 'language' || type !== BLOCK.CODE || !LANGUAGES.some(l => l.id === node.language)) invalid()
    }
    for (const child of node.children) {
      if (list) block(child, true)
      else if (typeof child?.text !== 'string' || Object.keys(child).some(k =>
        k !== 'text' && (!MARKS.includes(k) || typeof child[k] !== 'boolean'))) invalid()
    }
  }
  if (!Array.isArray(value) || !value.length) invalid()
  for (const node of value) block(node, false)
  return value
}

function plain(value) {
  return value.every(block => getBlockType(block) === BLOCK.PARAGRAPH &&
    block.children.every(leaf => MARKS.every(key => !leaf[key])))
}

module.exports = { BLOCK, MARK, MARKS, LIST_TYPES, HEADING_TYPES, LANGUAGES,
  DEFAULT_CODE_LANGUAGE, paragraph, getBlockType, validate, plain }
