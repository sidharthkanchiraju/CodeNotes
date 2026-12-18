// Formatting commands shared by the toolbar, keyboard shortcuts, markdown
// shortcuts and the command palette.

import { Editor, Element, Node, Path, Range, Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import {
  BLOCK,
  DEFAULT_CODE_LANGUAGE,
  HEADING_TYPES,
  LIST_TYPES,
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

/** Every lowest-level text block the selection touches. */
export function getSelectedTextBlocks(editor, at = editor.selection) {
  if (!at) return [];
  // A triple-click selection ends at the start of the next block: ignore that block.
  const range = Range.isRange(at) ? Editor.unhangRange(editor, at) : at;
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

export function isMarkActive(editor, mark) {
  const marks = Editor.marks(editor);
  return marks ? marks[mark] === true : false;
}

export function toggleMark(editor, mark) {
  // Code blocks are plain text; marks would only be hidden there.
  if (getEnclosingCodeBlock(editor)) return;
  if (isMarkActive(editor, mark)) Editor.removeMark(editor, mark);
  else Editor.addMark(editor, mark, true);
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

export function isBlockActive(editor, type) {
  const blocks = getSelectedTextBlocks(editor);
  if (blocks.length === 0) return false;
  return blocks.every(([node, path]) => {
    if (LIST_TYPES.includes(type)) {
      if (node.type !== BLOCK.LIST_ITEM) return false;
      const parent = Node.parent(editor, path);
      return parent.type === type;
    }
    return getBlockType(node) === type;
  });
}

/** Turn list items in the selection back into top-level blocks. */
function unwrapLists(editor) {
  Transforms.unwrapNodes(editor, {
    match: (n) => isElement(n) && LIST_TYPES.includes(n.type),
    split: true,
  });
}

/** Set every selected text block to `type` (paragraph, heading or quote). */
export function setBlockType(editor, type) {
  if (!editor.selection) return;
  Editor.withoutNormalizing(editor, () => {
    if (isInCodeBlock(editor)) convertCodeToParagraphs(editor);
    unwrapLists(editor);
    Transforms.setNodes(
      editor,
      { type },
      { match: (n) => isTextBlock(editor, n), mode: 'lowest' }
    );
    if (type !== BLOCK.CODE) {
      Transforms.unsetNodes(editor, 'language', { match: (n) => isTextBlock(editor, n), mode: 'lowest' });
    }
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
    if (isInCodeBlock(editor)) convertCodeToParagraphs(editor);
    unwrapLists(editor);
    if (active) {
      Transforms.setNodes(editor, { type: BLOCK.PARAGRAPH }, { match: (n) => isTextBlock(editor, n), mode: 'lowest' });
      return;
    }
    Transforms.setNodes(editor, { type: BLOCK.LIST_ITEM }, { match: (n) => isTextBlock(editor, n), mode: 'lowest' });
    Transforms.wrapNodes(
      editor,
      { type: listType, children: [] },
      { match: (n) => isElement(n) && n.type === BLOCK.LIST_ITEM }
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

/** Split each code block in the selection into one paragraph per line. */
export function convertCodeToParagraphs(editor, at = editor.selection) {
  if (!at) return;
  const codeBlocks = Array.from(
    Editor.nodes(editor, { at, match: (n) => isElement(n) && n.type === BLOCK.CODE })
  );
  if (codeBlocks.length === 0) return;
  const focusEntry = editor.selection
    ? Editor.above(editor, { at: editor.selection.focus, match: (n) => isElement(n) && n.type === BLOCK.CODE })
    : null;
  const focusOffset = focusEntry
    ? Editor.string(editor, { anchor: Editor.start(editor, focusEntry[1]), focus: editor.selection.focus }).length
    : null;

  Editor.withoutNormalizing(editor, () => {
    let caret = null;
    for (let i = codeBlocks.length - 1; i >= 0; i--) {
      const [node, path] = codeBlocks[i];
      const lines = Node.string(node).split('\n');
      Transforms.removeNodes(editor, { at: path });
      Transforms.insertNodes(
        editor,
        lines.map((line) => ({ type: BLOCK.PARAGRAPH, children: [{ text: line }] })),
        { at: path }
      );
      const depth = path.length - 1;
      if (focusEntry && Path.equals(focusEntry[1], path)) {
        // Find the line and column the caret was on.
        let remaining = focusOffset;
        let lineIndex = 0;
        while (lineIndex < lines.length - 1 && remaining > lines[lineIndex].length) {
          remaining -= lines[lineIndex].length + 1;
          lineIndex++;
        }
        const linePath = [...path.slice(0, -1), path[depth] + lineIndex];
        caret = { path: [...linePath, 0], offset: Math.max(0, Math.min(remaining, lines[lineIndex].length)) };
      } else if (caret && Path.isBefore(path, caret.path) && Path.isSibling(path, caret.path.slice(0, path.length))) {
        // An earlier code block became several paragraphs: shift the caret down.
        const shifted = [...caret.path];
        shifted[depth] += lines.length - 1;
        caret = { ...caret, path: shifted };
      }
    }
    if (caret) Transforms.select(editor, caret);
  });
}

export function toggleCodeBlock(editor, language) {
  if (isCodeBlockActive(editor)) convertCodeToParagraphs(editor);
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
