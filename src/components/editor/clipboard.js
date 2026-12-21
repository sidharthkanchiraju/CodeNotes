// Copy and paste between notes, code blocks and other apps.
//
// Copy: slate-react clones the page's DOM, which for a code block includes the
// Run button, the language list, the line numbers and the highlighting layer
// (the code a second time). The text and HTML here come from the document.
//
// Paste: a fragment from another Slate-based app can hold block types and
// attributes this app's schema rejects. One of those would make the note
// impossible to save, so every fragment is rebuilt from known parts first.

import { Editor, Element, Node, Path, Range, Text, Transforms } from 'slate';
import { BLOCK, HEADING_TYPES, LIST_TYPES, MARKS, createCodeBlock, getBlockType } from './schema.js';
import { getCurrentBlock, getEnclosingCodeBlock } from './commands.js';
import { normalizeLanguage } from './languages.js';

export const FRAGMENT_TYPE = 'application/x-slate-fragment';

const TEXT_BLOCKS = [BLOCK.PARAGRAPH, ...HEADING_TYPES, BLOCK.QUOTE];
const textBlock = (type, children) => ({ type, children });
const paragraphOf = (text) => textBlock(BLOCK.PARAGRAPH, [{ text }]);
const isList = (node) => LIST_TYPES.includes(node.type);
const blockText = (node) => (isList(node) ? node.children.map((item) => Node.string(item)).join('\n') : Node.string(node));

// ---- Reading fragments -----------------------------------------------------

/** Text leaves of a node, with known marks only. */
function toLeaves(node) {
  if (isText(node)) {
    const leaf = { text: node.text };
    for (const mark of MARKS) if (node[mark] === true) leaf[mark] = true;
    return [leaf];
  }
  return node && Array.isArray(node.children) ? node.children.flatMap(toLeaves) : [];
}

const isText = (node) => !!node && typeof node.text === 'string';

/**
 * True for a container such as a table row, whose children are blocks. In a
 * Slate document a block that holds text always has a text node of its own,
 * even around a link.
 */
const holdsBlocks = (node) => {
  const children = (Array.isArray(node.children) ? node.children : []).filter(Boolean);
  return children.length > 0 && (!children.some(isText) || children.some((c) => isList(c) || c.type === BLOCK.CODE || TEXT_BLOCKS.includes(c.type)));
};

const orEmpty = (leaves) => (leaves.length ? leaves : [{ text: '' }]);

/** Blocks as list items: the items of a list, or one item for any other block. */
const asItems = (blocks) => blocks.flatMap((block) => (isList(block) ? block.children : [textBlock(BLOCK.LIST_ITEM, block.children)]));

/** Rebuild any Slate nodes as blocks that the shared schema accepts. */
export function sanitizeFragment(nodes) {
  const blocks = [];
  let inline = [];
  const flush = () => {
    if (inline.length) blocks.push(textBlock(BLOCK.PARAGRAPH, inline));
    inline = [];
  };
  for (const node of Array.isArray(nodes) ? nodes : []) {
    if (!node || typeof node !== 'object') continue;
    if (isText(node)) {
      inline.push(...toLeaves(node));
      continue;
    }
    if (!Array.isArray(node.children)) continue;
    flush();
    if (node.type === BLOCK.CODE) {
      // Some editors keep one element per line of code.
      const text = node.children.map((child) => toLeaves(child).map((leaf) => leaf.text).join('')).join(holdsBlocks(node) ? '\n' : '');
      blocks.push(createCodeBlock(text, normalizeLanguage(typeof node.language === 'string' ? node.language : undefined)));
    } else if (isList(node)) {
      // Nested lists are flattened to the one level this app has.
      const items = asItems(sanitizeFragment(node.children));
      if (items.length) blocks.push(textBlock(node.type, items));
    } else if (holdsBlocks(node)) {
      blocks.push(...sanitizeFragment(node.children));
    } else {
      const type = getBlockType(node);
      blocks.push(textBlock(TEXT_BLOCKS.includes(type) ? type : BLOCK.PARAGRAPH, orEmpty(toLeaves(node))));
    }
  }
  flush();
  return blocks;
}

// ---- Pasting ---------------------------------------------------------------

const insertLeaves = (editor, leaves) => {
  const kept = leaves.filter((leaf) => leaf.text !== '');
  if (kept.length) Transforms.insertNodes(editor, kept, { select: true });
};

/** In a list, pasted blocks become items of that list. */
function insertIntoList(editor, blocks, path) {
  const items = asItems(blocks);
  insertLeaves(editor, items[0].children);
  if (items.length === 1) return;
  if (!Editor.isEnd(editor, editor.selection.anchor, path)) {
    Transforms.splitNodes(editor, { match: (n) => Element.isElement(n) && n.type === BLOCK.LIST_ITEM, always: true });
  } else {
    Transforms.insertNodes(editor, textBlock(BLOCK.LIST_ITEM, [{ text: '' }]), { at: Path.next(path) });
  }
  // The text after the caret now has its own item. The last pasted item joins it.
  const rest = Path.next(path);
  Transforms.insertNodes(editor, items.slice(1), { at: rest });
  const last = [...path.slice(0, -1), path[path.length - 1] + items.length - 1];
  Transforms.select(editor, Editor.end(editor, last));
  Transforms.mergeNodes(editor, { at: Path.next(last) });
}

/**
 * Insert blocks at the caret and keep their types. A leading or trailing
 * block of plain text joins the text around the caret, as in other editors.
 */
export function insertBlocks(editor, blocks) {
  if (!blocks.length || !editor.selection) return;
  Editor.withoutNormalizing(editor, () => {
    if (Range.isExpanded(editor.selection)) Transforms.delete(editor);
    const code = getEnclosingCodeBlock(editor);
    if (code) {
      Transforms.insertText(editor, blocks.map(blockText).join('\n'));
      return;
    }
    const [node, path] = getCurrentBlock(editor);
    if (node.type === BLOCK.LIST_ITEM) {
      insertIntoList(editor, blocks, path);
      return;
    }

    const type = getBlockType(node);
    if (type === BLOCK.PARAGRAPH && Node.string(node) === '') {
      Transforms.insertNodes(editor, blocks, { at: path });
      const last = [path[0] + blocks.length - 1];
      Transforms.select(editor, Editor.end(editor, last));
      Transforms.removeNodes(editor, { at: Path.next(last) });
      return;
    }

    const [first] = blocks;
    if (blocks.length === 1 && !isList(first) && !(first.type === BLOCK.CODE && blockText(first).includes('\n'))) {
      insertLeaves(editor, first.children);
      return;
    }

    const joins = (block) => block.type === BLOCK.PARAGRAPH || (block.type === type && !isList(block));
    const caret = editor.selection.anchor;
    let rest = blocks;
    let at = path;
    let tail = path;
    if (!Editor.isStart(editor, caret, path)) {
      if (joins(first)) {
        insertLeaves(editor, first.children);
        rest = blocks.slice(1);
      }
      at = Path.next(path);
      tail = null;
      if (!Editor.isEnd(editor, editor.selection.anchor, path)) {
        Transforms.splitNodes(editor, { match: (n) => Element.isElement(n) && Editor.isBlock(editor, n), always: true });
        tail = at;
      }
    }
    if (!rest.length) return;
    Transforms.insertNodes(editor, rest, { at });
    const last = [at[0] + rest.length - 1];
    Transforms.select(editor, Editor.end(editor, last));
    // Rejoin the text that followed the caret when both sides are the same kind.
    if (tail && joins(rest[rest.length - 1]) && getBlockType(rest[rest.length - 1]) === type) {
      Transforms.mergeNodes(editor, { at: Path.next(last) });
    }
  });
}

/** Paste plain text: one block per line, continuing a quote or list. */
export function insertPlainText(editor, text) {
  if (!editor.selection) return;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length === 1) {
    // Not editor.insertText: a pasted backtick or space must not trigger a Markdown shortcut.
    if (Range.isExpanded(editor.selection)) Transforms.delete(editor);
    if (text) insertLeaves(editor, [{ ...(Editor.marks(editor) || {}), text }]);
    return;
  }
  const block = getCurrentBlock(editor, Range.start(editor.selection));
  const type = block && block[0].type === BLOCK.QUOTE ? BLOCK.QUOTE : BLOCK.PARAGRAPH;
  insertBlocks(editor, lines.map((line) => ({ ...paragraphOf(line), type })));
}

// ---- Copying ---------------------------------------------------------------

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const TAGS = {
  [BLOCK.HEADING_1]: 'h1',
  [BLOCK.HEADING_2]: 'h2',
  [BLOCK.HEADING_3]: 'h3',
  [BLOCK.QUOTE]: 'blockquote',
  [BLOCK.BULLETED_LIST]: 'ul',
  [BLOCK.NUMBERED_LIST]: 'ol',
  [BLOCK.LIST_ITEM]: 'li',
};

function toHtml(node) {
  if (Text.isText(node)) {
    let html = escapeHtml(node.text).replace(/\n/g, '<br>');
    if (node.code) html = `<code>${html}</code>`;
    if (node.bold) html = `<strong>${html}</strong>`;
    if (node.italic) html = `<em>${html}</em>`;
    if (node.strikethrough) html = `<s>${html}</s>`;
    return html;
  }
  if (node.type === BLOCK.CODE) return `<pre><code>${escapeHtml(Node.string(node))}</code></pre>`;
  const tag = TAGS[node.type] || 'p';
  return `<${tag}>${node.children.map(toHtml).join('')}</${tag}>`;
}

/** Plain text of copied blocks. List markers appear once more than one block is copied. */
export function fragmentToText(fragment) {
  const single = fragment.length === 1 && !(isList(fragment[0]) && fragment[0].children.length > 1);
  if (single) return blockText(fragment[0]);
  return fragment
    .map((node) => {
      if (!isList(node)) return blockText(node);
      return node.children.map((item, i) => `${node.type === BLOCK.NUMBERED_LIST ? `${i + 1}.` : '-'} ${Node.string(item)}`).join('\n');
    })
    .join('\n');
}

/** Fill a clipboard event's data from the selection. */
export function writeSelection(editor, data) {
  const { selection } = editor;
  if (!selection || Range.isCollapsed(selection)) return;
  const fragment = editor.getFragment();
  const encoded = window.btoa(encodeURIComponent(JSON.stringify(fragment)));
  data.setData(FRAGMENT_TYPE, encoded);
  data.setData('text/html', `<div data-slate-fragment="${encoded}">${fragment.map(toHtml).join('')}</div>`);
  data.setData('text/plain', fragmentToText(fragment));
}
