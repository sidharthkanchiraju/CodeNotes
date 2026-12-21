// Formatting commands shared by the toolbar, keyboard shortcuts, markdown
// shortcuts and the command palette.

import { Editor, Element, Node, Path, Range, Text, Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import {
  BLOCK,
  DEFAULT_CODE_LANGUAGE,
  HEADING_TYPES,
  LIST_TYPES,
  MARKS,
  createCodeBlock,
  getBlockType,
} from './schema.js';

const isElement = (n) => Element.isElement(n);
// A block that holds text directly: anything but a list container.
const isTextBlock = (editor, n) => isElement(n) && Editor.isBlock(editor, n) && !LIST_TYPES.includes(n.type);

/** The lowest block that holds the selection's focus, with its path. */
export function getCurrentBlock(editor, at = editor.selection) {
  if (!at) return null;
  const entry = Editor.above(editor, {
    at,
    match: (n) => isElement(n) && Editor.isBlock(editor, n) && !LIST_TYPES.includes(n.type),
    mode: 'lowest',
  });
  return entry || null;
}

/**
 * The range without a last block that it only touches at the very start.
 * Shift+Down from the start of a line selects like that, and a command must
 * not change the block below. (Editor.unhangRange only handles ranges that
 * also begin at offset 0.)
 */
export function trimHangingRange(editor, range) {
  if (!range || Range.isCollapsed(range)) return range;
  const [start, end] = Range.edges(range);
  const last = getCurrentBlock(editor, end);
  if (!last || Path.isAncestor(last[1], start.path) || !Editor.isStart(editor, end, last[1])) return range;
  const before = Editor.before(editor, last[1]);
  return before ? { anchor: start, focus: before } : range;
}

/** Every lowest-level text block the selection covers. */
export function getSelectedTextBlocks(editor, at = editor.selection) {
  if (!at) return [];
  const range = Range.isRange(at) ? trimHangingRange(editor, at) : at;
  return Array.from(
    Editor.nodes(editor, {
      at: range,
      match: (n) => isTextBlock(editor, n),
      mode: 'lowest',
    })
  );
}

export function isInCodeBlock(editor, at = editor.selection) {
  if (!at) return false;
  const [match] = Editor.nodes(editor, { at, match: (n) => isElement(n) && n.type === BLOCK.CODE });
  return !!match;
}

/** The code block that contains the whole selection, or null. */
export function getEnclosingCodeBlock(editor, at = editor.selection) {
  if (!at) return null;
  const start = Editor.above(editor, { at: Range.start(at), match: (n) => isElement(n) && n.type === BLOCK.CODE });
  if (!start) return null;
  const end = Editor.above(editor, { at: Range.end(at), match: (n) => isElement(n) && n.type === BLOCK.CODE });
  if (!end || !Path.equals(start[1], end[1])) return null;
  return start;
}

// ---- Marks ---------------------------------------------------------------

const isCodeText = (editor, path) => Node.parent(editor, path).type === BLOCK.CODE;

/**
 * The marks that apply to all of the selected text, e.g. { bold: true }.
 * Text that is only touched at its edge, and text in code blocks, is ignored.
 */
export function getActiveMarks(editor) {
  const { selection } = editor;
  if (!selection) return {};
  if (Range.isCollapsed(selection)) return Editor.marks(editor) || {};
  const [start, end] = Range.edges(selection);
  let active = null;
  for (const [node, path] of Editor.nodes(editor, { at: selection, match: Text.isText })) {
    const from = Path.equals(path, start.path) ? start.offset : 0;
    const to = Path.equals(path, end.path) ? end.offset : node.text.length;
    if (to <= from || isCodeText(editor, path)) continue;
    active = (active || MARKS).filter((mark) => node[mark] === true);
    // Nothing left to rule out: a long selection stops here.
    if (active.length === 0) break;
  }
  return Object.fromEntries((active || []).map((mark) => [mark, true]));
}

export function isMarkActive(editor, mark) {
  return getActiveMarks(editor)[mark] === true;
}

export function toggleMark(editor, mark) {
  // Code blocks are plain text; marks would only be hidden there.
  if (!editor.selection || getEnclosingCodeBlock(editor)) return;
  const active = isMarkActive(editor, mark);
  if (Range.isCollapsed(editor.selection)) {
    if (active) Editor.removeMark(editor, mark);
    else Editor.addMark(editor, mark, true);
    return;
  }
  const options = { match: (n, path) => Text.isText(n) && !isCodeText(editor, path), split: true };
  if (active) Transforms.unsetNodes(editor, mark, options);
  else Transforms.setNodes(editor, { [mark]: true }, options);
}

// ---- Blocks --------------------------------------------------------------

/** The block type at the selection, e.g. "heading1" or "bulleted-list". */
export function getActiveBlockType(editor) {
  const entry = getCurrentBlock(editor);
  if (!entry) return BLOCK.PARAGRAPH;
  const [node, path] = entry;
  if (node.type === BLOCK.LIST_ITEM) {
    const parent = Node.parent(editor, path);
    return parent.type || BLOCK.BULLETED_LIST;
  }
  return getBlockType(node);
}

/**
 * The type shared by every selected block ("bulleted-list" for its items), or
 * null when they differ. Walks top-level blocks only, so it stays cheap when
 * a whole long note is selected.
 */
export function getSelectionBlockType(editor) {
  if (!editor.selection) return null;
  const [start, end] = Range.edges(trimHangingRange(editor, editor.selection));
  const type = getBlockType(editor.children[start.path[0]]);
  for (let i = start.path[0] + 1; i <= end.path[0]; i++) {
    if (getBlockType(editor.children[i]) !== type) return null;
  }
  return type;
}

export function isBlockActive(editor, type) {
  return getSelectionBlockType(editor) === type;
}

/** Turn list items in the selection back into top-level blocks. */
function unwrapLists(editor) {
  Transforms.unwrapNodes(editor, {
    at: trimHangingRange(editor, editor.selection),
    match: (n) => isElement(n) && LIST_TYPES.includes(n.type),
    split: true,
  });
}

function setTextBlocks(editor, type) {
  Transforms.setNodes(
    editor,
    { type },
    { at: trimHangingRange(editor, editor.selection), match: (n) => isTextBlock(editor, n), mode: 'lowest', hanging: true }
  );
}

/** Set every selected text block to `type` (paragraph, heading or quote). */
export function setBlockType(editor, type) {
  if (!editor.selection) return;
  Editor.withoutNormalizing(editor, () => {
    convertCodeToParagraphs(editor);
    unwrapLists(editor);
    setTextBlocks(editor, type);
  });
}

export function toggleBlock(editor, type) {
  if (LIST_TYPES.includes(type)) return toggleList(editor, type);
  if (type === BLOCK.CODE) return toggleCodeBlock(editor);
  const active = isBlockActive(editor, type);
  setBlockType(editor, active ? BLOCK.PARAGRAPH : type);
}

export function isHeadingActive(editor, level) {
  return isBlockActive(editor, `heading${level}`);
}

export function toggleHeading(editor, level) {
  toggleBlock(editor, `heading${level}`);
}

export function toggleList(editor, listType) {
  if (!editor.selection) return;
  const active = isBlockActive(editor, listType);
  Editor.withoutNormalizing(editor, () => {
    convertCodeToParagraphs(editor);
    unwrapLists(editor);
    if (active) {
      setTextBlocks(editor, BLOCK.PARAGRAPH);
      return;
    }
    setTextBlocks(editor, BLOCK.LIST_ITEM);
    Transforms.wrapNodes(
      editor,
      { type: listType, children: [] },
      { at: trimHangingRange(editor, editor.selection), match: (n) => isElement(n) && n.type === BLOCK.LIST_ITEM }
    );
  });
}

// ---- Code blocks -----------------------------------------------------------

export function isCodeBlockActive(editor) {
  return isInCodeBlock(editor);
}

/**
 * Replace the selected blocks with one code block that holds their text,
 * one line per block. Lists are flattened first.
 */
export function convertToCodeBlock(editor, language = DEFAULT_CODE_LANGUAGE) {
  if (!editor.selection) return;
  Editor.withoutNormalizing(editor, () => {
    unwrapLists(editor);
    const blocks = getSelectedTextBlocks(editor);
    if (blocks.length === 0) return;

    const text = blocks.map(([node]) => Node.string(node)).join('\n');
    const firstPath = blocks[0][1];
    const caretOffset = (() => {
      // Keep the caret on the same character where possible.
      const { focus } = editor.selection;
      let offset = 0;
      for (const [node, path] of blocks) {
        if (Path.isAncestor(path, focus.path) || Path.equals(path, focus.path)) {
          const inBlock = Editor.string(editor, { anchor: Editor.start(editor, path), focus });
          return offset + inBlock.length;
        }
        offset += Node.string(node).length + 1;
      }
      return text.length;
    })();

    for (let i = blocks.length - 1; i >= 0; i--) {
      Transforms.removeNodes(editor, { at: blocks[i][1] });
    }
    Transforms.insertNodes(editor, createCodeBlock(text, language), { at: firstPath });
    const point = { path: [...firstPath, 0], offset: Math.min(caretOffset, text.length) };
    Transforms.select(editor, point);
  });
}

/**
 * Split each selected code block into one paragraph per line. The selection
 * stays on the same characters, so a following command sees the same lines.
 */
export function convertCodeToParagraphs(editor, at = editor.selection) {
  if (!at) return;
  const range = Range.isRange(at) ? trimHangingRange(editor, at) : at;
  const codeBlocks = Array.from(Editor.nodes(editor, { at: range, match: (n) => isElement(n) && n.type === BLOCK.CODE }));
  if (codeBlocks.length === 0) return;

  Editor.withoutNormalizing(editor, () => {
    let { selection } = editor;
    // From the last block up, so the paths of earlier blocks stay valid.
    for (const [node, path] of codeBlocks.reverse()) {
      const lines = Node.string(node).split('\n');
      const depth = path.length - 1;
      const movePoint = (point) => {
        if (Path.isAncestor(path, point.path)) {
          let column = point.offset;
          for (let i = 0; i < point.path[path.length]; i++) column += Node.string(node.children[i]).length;
          let line = 0;
          while (line < lines.length - 1 && column > lines[line].length) column -= lines[line++].length + 1;
          return { path: [...path.slice(0, depth), path[depth] + line, 0], offset: column };
        }
        const after = point.path.length > depth && Path.equals(point.path.slice(0, depth), path.slice(0, depth)) && point.path[depth] > path[depth];
        if (!after) return point;
        const shifted = [...point.path];
        shifted[depth] += lines.length - 1;
        return { ...point, path: shifted };
      };
      if (selection) selection = { anchor: movePoint(selection.anchor), focus: movePoint(selection.focus) };
      Transforms.removeNodes(editor, { at: path });
      Transforms.insertNodes(
        editor,
        lines.map((line) => ({ type: BLOCK.PARAGRAPH, children: [{ text: line }] })),
        { at: path }
      );
    }
    if (selection) Transforms.select(editor, selection);
  });
}

export function toggleCodeBlock(editor, language) {
  if (!editor.selection) return;
  if (isBlockActive(editor, BLOCK.CODE)) convertCodeToParagraphs(editor);
  else convertToCodeBlock(editor, language);
}

export function setCodeLanguage(editor, element, language) {
  try {
    const path = ReactEditor.findPath(editor, element);
    Transforms.setNodes(editor, { language }, { at: path });
  } catch (error) {
    // The element is no longer in the document.
  }
}

/** Insert an empty paragraph after the block at `path` and move the caret there. */
export function insertParagraphAfter(editor, path) {
  const next = Path.next(path);
  Transforms.insertNodes(editor, { type: BLOCK.PARAGRAPH, children: [{ text: '' }] }, { at: next });
  Transforms.select(editor, Editor.start(editor, next));
}

/** Insert an empty code block after the current block. */
export function insertCodeBlock(editor, language = DEFAULT_CODE_LANGUAGE) {
  const entry = getCurrentBlock(editor);
  if (!entry) return;
  const [node, path] = entry;
  if (node.type !== BLOCK.CODE && Node.string(node) === '' && node.type !== BLOCK.LIST_ITEM) {
    Transforms.setNodes(editor, { type: BLOCK.CODE, language }, { at: path });
    return;
  }
  const topPath = [path[0]];
  const next = Path.next(topPath);
  Transforms.insertNodes(editor, createCodeBlock('', language), { at: next });
  Transforms.select(editor, Editor.start(editor, next));
}

export const isHeadingType = (type) => HEADING_TYPES.includes(type);
