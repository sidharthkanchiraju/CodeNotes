// Keyboard shortcuts for the note editor.
//
// handleEditorKeyDown(editor, event) returns true when it handled the event
// (and has called preventDefault). Pass it to <Editable onKeyDown>; until
// App.js does, <Toolbar> installs it as a capture-phase listener.

import { Editor, Node, Point, Range, Transforms } from 'slate';
import { matchesShortcut } from '../platform.js';
import { BLOCK, MARK } from './schema.js';
import {
  getEnclosingCodeBlock,
  insertParagraphAfter,
  setBlockType,
  toggleBlock,
  toggleCodeBlock,
  toggleMark,
} from './commands.js';
import { getCodeLine, getIndentUnit } from './behaviors.js';

/** Every editor shortcut, for tooltips, menus and the command palette. */
export const SHORTCUTS = {
  bold: 'Mod+B',
  italic: 'Mod+I',
  strikethrough: 'Mod+Shift+X',
  inlineCode: 'Mod+E',
  paragraph: 'Mod+Alt+0',
  heading1: 'Mod+Alt+1',
  heading2: 'Mod+Alt+2',
  heading3: 'Mod+Alt+3',
  bulletedList: 'Mod+Shift+8',
  numberedList: 'Mod+Shift+7',
  quote: 'Mod+Shift+9',
  codeBlock: 'Mod+Alt+C',
  exitCodeBlock: 'Mod+Enter',
  undo: 'Mod+Z',
  redo: 'Mod+Shift+Z',
  selectAll: 'Mod+A',
  focusToolbar: 'Alt+F10',
  commandPalette: 'Mod+P',
};

const MARK_KEYS = [
  [SHORTCUTS.bold, MARK.BOLD],
  [SHORTCUTS.italic, MARK.ITALIC],
  [SHORTCUTS.strikethrough, MARK.STRIKETHROUGH],
  [SHORTCUTS.inlineCode, MARK.CODE],
];

const BLOCK_KEYS = [
  [SHORTCUTS.paragraph, BLOCK.PARAGRAPH],
  [SHORTCUTS.heading1, BLOCK.HEADING_1],
  [SHORTCUTS.heading2, BLOCK.HEADING_2],
  [SHORTCUTS.heading3, BLOCK.HEADING_3],
  [SHORTCUTS.bulletedList, BLOCK.BULLETED_LIST],
  [SHORTCUTS.numberedList, BLOCK.NUMBERED_LIST],
  [SHORTCUTS.quote, BLOCK.QUOTE],
];

// After Escape in a code block, Tab moves focus out of the editor again.
const TAB_RELEASED = new WeakMap();

function lineStartsInRange(editor, codePath, range) {
  const text = Node.string(Node.get(editor, codePath));
  const start = Editor.string(editor, { anchor: Editor.start(editor, codePath), focus: Range.start(range) }).length;
  const end = Editor.string(editor, { anchor: Editor.start(editor, codePath), focus: Range.end(range) }).length;
  const starts = [];
  // lastIndexOf treats a negative index as 0, so the first line needs its own case.
  starts.push(start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1);
  for (let i = start; i < end; i++) {
    if (text[i] === '\n' && i + 1 <= end) starts.push(i + 1);
  }
  // A selection that ends at the very start of a line does not include that line.
  if (starts.length > 1 && starts[starts.length - 1] === end && !Range.isCollapsed(range)) starts.pop();
  return { text, starts };
}

/** Point at character `offset` of a code block's text (which may span several text nodes). */
function pointAtOffset(editor, codePath, offset) {
  let remaining = offset;
  for (const [node, path] of Node.texts(Node.get(editor, codePath))) {
    if (remaining <= node.text.length) return { path: [...codePath, ...path], offset: remaining };
    remaining -= node.text.length;
  }
  return Editor.end(editor, codePath);
}

function indentCode(editor, [node, path], outdent) {
  const unit = getIndentUnit(node.language);
  const { selection } = editor;

  if (!outdent && Range.isCollapsed(selection)) {
    // Insert spaces up to the next indent stop.
    const { textBefore } = getCodeLine(editor, path, selection.anchor);
    const width = unit.length - (textBefore.length % unit.length);
    editor.insertText(' '.repeat(width || unit.length));
    return;
  }

  const { text, starts } = lineStartsInRange(editor, path, selection);
  Editor.withoutNormalizing(editor, () => {
    // Work from the last line up so earlier offsets stay valid.
    for (let i = starts.length - 1; i >= 0; i--) {
      const lineStart = starts[i];
      if (outdent) {
        const leading = text.slice(lineStart).match(/^ */)[0].length;
        const tabs = text[lineStart] === '\t' ? 1 : 0;
        const remove = tabs || Math.min(leading, unit.length);
        if (remove > 0) {
          Transforms.delete(editor, {
            at: { anchor: pointAtOffset(editor, path, lineStart), focus: pointAtOffset(editor, path, lineStart + remove) },
          });
        }
      } else if (starts.length === 1 || (text[lineStart] !== '\n' && lineStart < text.length)) {
        // Blank lines inside a selection stay empty instead of gaining trailing spaces.
        Transforms.insertText(editor, unit, { at: pointAtOffset(editor, path, lineStart) });
      }
    }
  });
}

function isOnLastLine(editor, codePath, point) {
  const { textAfter } = getCodeLine(editor, codePath, point);
  const after = Editor.string(editor, { anchor: point, focus: Editor.end(editor, codePath) });
  return after === textAfter;
}

/**
 * Select the whole note. Inside a code block the first press selects only the
 * code, and a second press selects the note. The app menu has no Select All
 * item, so on macOS the shortcut does nothing unless the editor handles it.
 */
export function selectAll(editor) {
  const code = getEnclosingCodeBlock(editor);
  if (code && Node.string(code[0]) !== '') {
    const inside = Editor.range(editor, code[1]);
    const [start, end] = Range.edges(editor.selection);
    if (!Point.equals(start, inside.anchor) || !Point.equals(end, inside.focus)) {
      Transforms.select(editor, inside);
      return;
    }
  }
  Transforms.select(editor, Editor.range(editor, []));
}

/** True while an input method (Japanese, Chinese, accents…) is composing text. React events carry the flag on nativeEvent. */
const isComposing = (event) => !!(event.isComposing || (event.nativeEvent && event.nativeEvent.isComposing));

/**
 * Handle editor shortcuts. Returns true when the event was handled.
 */
export function handleEditorKeyDown(editor, event) {
  if (event.defaultPrevented || isComposing(event)) return false;
  const { selection } = editor;
  const done = () => {
    event.preventDefault();
    return true;
  };

  if (event.key !== 'Tab') TAB_RELEASED.delete(editor);

  for (const [shortcut, mark] of MARK_KEYS) {
    if (matchesShortcut(event, shortcut)) {
      toggleMark(editor, mark);
      return done();
    }
  }

  for (const [shortcut, type] of BLOCK_KEYS) {
    if (matchesShortcut(event, shortcut)) {
      if (type === BLOCK.PARAGRAPH) setBlockType(editor, BLOCK.PARAGRAPH);
      else toggleBlock(editor, type);
      return done();
    }
  }

  if (matchesShortcut(event, SHORTCUTS.codeBlock)) {
    toggleCodeBlock(editor);
    return done();
  }

  if (matchesShortcut(event, SHORTCUTS.selectAll)) {
    selectAll(editor);
    return done();
  }

  if (!selection) return false;
  const code = getEnclosingCodeBlock(editor);
  if (!code) return false;
  const [, codePath] = code;

  if (event.key === 'Escape' && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
    TAB_RELEASED.set(editor, true);
    return false;
  }

  if (event.key === 'Tab' && !event.altKey && !event.metaKey && !event.ctrlKey) {
    if (TAB_RELEASED.get(editor)) return false;
    indentCode(editor, code, event.shiftKey);
    return done();
  }

  if (matchesShortcut(event, SHORTCUTS.exitCodeBlock)) {
    insertParagraphAfter(editor, codePath);
    return done();
  }

  // ArrowDown on the last line of a code block that ends the note adds a paragraph.
  if (event.key === 'ArrowDown' && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && Range.isCollapsed(selection)) {
    const isLastBlock = codePath.length === 1 && codePath[0] === editor.children.length - 1;
    if (isLastBlock && isOnLastLine(editor, codePath, selection.anchor)) {
      insertParagraphAfter(editor, codePath);
      return done();
    }
  }

  // ArrowUp on the first line of a code block that starts the note adds a paragraph above.
  if (event.key === 'ArrowUp' && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && Range.isCollapsed(selection)) {
    const isFirstBlock = codePath.length === 1 && codePath[0] === 0;
    const { offsetInBlock, lineStart } = getCodeLine(editor, codePath, selection.anchor);
    if (isFirstBlock && lineStart === 0 && offsetInBlock >= 0) {
      Transforms.insertNodes(editor, { type: BLOCK.PARAGRAPH, children: [{ text: '' }] }, { at: codePath });
      Transforms.select(editor, Editor.start(editor, codePath));
      return done();
    }
  }

  return false;
}

export const isTabReleased = (editor) => !!TAB_RELEASED.get(editor);
