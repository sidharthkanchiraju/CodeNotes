const { isDeepStrictEqual } = require('node:util')
const { Node, Operation, Transforms } = require('slate')
const { validate } = require('./documents')

const isTextEdit = op => op.type === 'insert_text' || op.type === 'remove_text'
const index = n => Number.isSafeInteger(n) && n >= 0

function checkPath(path) {
  if (!path.length || !path.every(index)) throw Error('Invalid path')
}

function checkText(text, op) {
  if (typeof text !== 'string' || !index(op.offset) || op.offset > text.length ||
      (op.type === 'remove_text' && !text.startsWith(op.text, op.offset))) {
    throw Error('Text changed before edit')
  }
}

// Copy only the array of references and the edited blocks/leaves. A save or
// recovery write holding the previous array continues to see a stable snapshot.
function editText(value, operations) {
  const next = value.slice()
  const changed = new Set()
  for (const op of operations) {
    const [i, j, k] = op.path
    if (op.path.length !== 2 && op.path.length !== 3) throw Error('Invalid text path')
    const block = next[i]
    const child = block.children[j]
    const leaf = k === undefined ? child : child.children[k]
    checkText(leaf.text, op)
    const remove = op.type === 'remove_text'
    const text = leaf.text.slice(0, op.offset) + (remove ? '' : op.text) +
      leaf.text.slice(op.offset + (remove ? op.text.length : 0))
    if (!changed.has(i)) {
      next[i] = { ...block, children: block.children.slice() }
      changed.add(i)
    }
    if (k === undefined) next[i].children[j] = { ...leaf, text }
    else {
      const children = child.children.slice()
      children[k] = { ...leaf, text }
      next[i].children[j] = { ...child, children }
    }
  }
  return { value: next, changed }
}

function replay(value, operations) {
  if (!Array.isArray(operations) || !operations.length) throw Error('Empty edit')
  for (const op of operations) {
    if (!Operation.isOperation(op) || op.type === 'set_selection') throw Error('Invalid operation')
    checkPath(op.path)
  }
  if (operations.every(isTextEdit)) return editText(value, operations)

  // Structural batches can shift block indices. Replay Slate's raw transforms,
  // including normalization operations already produced in the renderer.
  const draft = { children: value, selection: null }
  for (const op of operations) {
    if (op.type === 'move_node') checkPath(op.newPath)
    if (op.type !== 'insert_node') {
      const node = Node.get(draft, op.path)
      if (isTextEdit(op)) checkText(node.text, op)
      if (op.type === 'remove_node' && !isDeepStrictEqual(op.node, node)) throw Error('Stale node')
      if (op.type === 'split_node' && (!index(op.position) ||
          op.position > (node.text ?? node.children).length)) throw Error('Invalid split')
    }
    Transforms.transform(draft, op)
  }
  return { value: validate(draft.children) }
}

module.exports = { replay }
