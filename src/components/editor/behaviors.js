// Editing behaviour for the note editor: Enter, Backspace, markdown
// shortcuts, plain-text paste into code, and document normalization.

import { Editor, Element, Node, Path, Range, Text, Transforms } from 'slate';
import { BLOCK, HEADING_TYPES, LIST_TYPES, MARK, MARKS, createCodeBlock } from './schema.js';
import { getCurrentBlock, setBlockType, toggleList } from './commands.js';
import { insertBlocks, insertPlainText, sanitizeFragment, writeSelection } from './clipboard.js';
import { normalizeLanguage } from './languages.js';

const isElement = (n) => Element.isElement(n);

// ---- Code indentation helpers ---------------------------------------------

export function getIndentUnit(language) {
  const lang = normalizeLanguage(language);
  return lang === 'python' || lang === 'plain' ? '    ' : '  ';
}

/** The text of the line the point is on, split at the point. */
export function getCodeLine(editor, codePath, point) {
  const before = Editor.string(editor, { anchor: Editor.start(editor, codePath), focus: point });
  const after = Editor.string(editor, { anchor: point, focus: Editor.end(editor, codePath) });
  const lineStart = before.lastIndexOf('\n') + 1;
  const lineEndRel = after.indexOf('\n');
  return {
    offsetInBlock: before.length,
    lineStart,
    textBefore: before.slice(lineStart),
    textAfter: lineEndRel === -1 ? after : after.slice(0, lineEndRel),
  };
}

// A Python block header. Not every colon: "note:" in a comment or a dict key must not indent.
const PYTHON_HEADER = /^\s*(?:async|class|def|elif|else|except|finally|for|if|match|case|try|while|with)\b.*:$/;
const PAIRS = { '{': '}', '(': ')', '[': ']' };

function insertCodeBreak(editor, codeEntry) {
  const [node, path] = codeEntry;
  const { selection } = editor;
  if (!Range.isCollapsed(selection)) Transforms.delete(editor);
  const point = editor.selection.anchor;
  const { textBefore, textAfter } = getCodeLine(editor, path, point);
  const unit = getIndentUnit(node.language);
  const indent = (textBefore.match(/^[ \t]*/) || [''])[0];
  const trimmed = textBefore.replace(/\s+$/, '');
  const lastChar = trimmed.slice(-1);
  const language = normalizeLanguage(node.language);
  const opens = language !== 'plain' && (!!PAIRS[lastChar] || (language === 'python' && PYTHON_HEADER.test(trimmed)));
  const closesNext = opens && PAIRS[lastChar] && textAfter.trimStart().startsWith(PAIRS[lastChar]);

  if (closesNext) {
    // Between a bracket pair: put the closing bracket on its own line.
    editor.insertText(`\n${indent}${unit}\n${indent}`);
    Transforms.move(editor, { distance: indent.length + 1, reverse: true });
    return;
  }
  editor.insertText(`\n${indent}${opens ? unit : ''}`);
}

// ---- Markdown shortcuts -----------------------------------------------------

const BLOCK_SHORTCUTS = {
  '#': BLOCK.HEADING_1,
  '##': BLOCK.HEADING_2,
  '###': BLOCK.HEADING_3,
  '>': BLOCK.QUOTE,
  '-': BLOCK.BULLETED_LIST,
  '*': BLOCK.BULLETED_LIST,
  '+': BLOCK.BULLETED_LIST,
  '1.': BLOCK.NUMBERED_LIST,
  '1)': BLOCK.NUMBERED_LIST,
};

const FENCE = /^```([\w#+.-]*)$/;

function applyBlockShortcut(editor, prefixRange, type) {
  Transforms.select(editor, prefixRange);
  Transforms.delete(editor);
  if (LIST_TYPES.includes(type)) toggleList(editor, type);
  else setBlockType(editor, type);
}

function convertFenceToCode(editor, path, language) {
  Editor.withoutNormalizing(editor, () => {
    Transforms.delete(editor, { at: { anchor: Editor.start(editor, path), focus: Editor.end(editor, path) } });
    Transforms.removeNodes(editor, { at: path });
    Transforms.insertNodes(editor, createCodeBlock('', normalizeLanguage(language || undefined)), { at: path });
    Transforms.select(editor, Editor.start(editor, path));
  });
}

/** `code` typed with a closing backtick becomes inline code. */
function applyInlineCodeShortcut(editor) {
  const { selection } = editor;
  const [textNode, textPath] = Editor.node(editor, selection.anchor.path);
  if (!Text.isText(textNode) || textNode.code) return false;
  const before = textNode.text.slice(0, selection.anchor.offset);
  const match = before.match(/(^|[^`\w])`([^`]+)$/);
  if (!match) return false;
  const content = match[2];
  const start = selection.anchor.offset - content.length - 1;
  Editor.withoutNormalizing(editor, () => {
    Transforms.delete(editor, {
      at: { anchor: { path: textPath, offset: start }, focus: selection.anchor },
    });
    Transforms.insertNodes(editor, { ...omitMarks(textNode), text: content, code: true }, { select: true });
    // Typing continues without the code mark.
    Editor.removeMark(editor, MARK.CODE);
  });
  return true;
}

const omitMarks = (textNode) => {
  const copy = { ...textNode };
  delete copy.text;
  return copy;
};

// ---- Plugin ----------------------------------------------------------------

export function withEditorBehaviors(editor) {
  const { insertBreak, deleteBackward, deleteForward, insertText, insertData, normalizeNode } = editor;

  const codeAbove = (at = editor.selection) =>
    at && Editor.above(editor, { at, match: (n) => isElement(n) && n.type === BLOCK.CODE });

  editor.insertBreak = () => {
    const { selection } = editor;
    if (!selection) return insertBreak();

    const code = codeAbove();
    if (code) return insertCodeBreak(editor, code);

    const block = getCurrentBlock(editor);
    if (block && Range.isCollapsed(selection)) {
      const [node, path] = block;
      const type = node.type || BLOCK.PARAGRAPH;
      const text = Node.string(node);
      const atEnd = Editor.isEnd(editor, selection.anchor, path);
      const atStart = Editor.isStart(editor, selection.anchor, path);

      // ``` or ```python then Enter starts a code block.
      if (!editor.literalText && type === BLOCK.PARAGRAPH) {
        const fence = text.match(FENCE);
        if (fence) return convertFenceToCode(editor, path, fence[1]);
      }

      // Enter on an empty list item or quote ends it.
      if ((type === BLOCK.LIST_ITEM || type === BLOCK.QUOTE) && text === '') {
        if (type === BLOCK.LIST_ITEM) return toggleList(editor, Node.parent(editor, path).type);
        return setBlockType(editor, BLOCK.PARAGRAPH);
      }

      // Enter at the end of a heading or quote continues with a paragraph.
      if ((HEADING_TYPES.includes(type) || type === BLOCK.QUOTE) && atEnd) {
        Transforms.insertNodes(editor, { type: BLOCK.PARAGRAPH, children: [{ text: '' }] }, { at: Path.next(path), select: true });
        return undefined;
      }
      // Enter at the start of a non-empty heading leaves the heading intact.
      if (HEADING_TYPES.includes(type) && atStart && text !== '') {
        Transforms.insertNodes(editor, { type: BLOCK.PARAGRAPH, children: [{ text: '' }] }, { at: path });
        return undefined;
      }
    }
    return insertBreak();
  };

  // Shift+Enter: a line break inside the block. Slate's default splits the
  // block, which would cut a code cell in two.
  editor.insertSoftBreak = () => {
    if (!editor.selection) return;
    // In .md and .txt files every line is its own block.
    if (codeAbove() || editor.literalText) editor.insertBreak();
    else insertText('\n');
  };

  const neighbour = (path, step) => {
    const index = path[0] + step;
    return index >= 0 && index < editor.children.length ? [editor.children[index], [index]] : null;
  };
  const isCode = (entry) => !!entry && entry[0].type === BLOCK.CODE;
  const isEmpty = (entry) => Node.string(entry[0]) === '';

  // Delete at the end of a block. Text never merges into or out of a code
  // block, matching Backspace at the start of one.
  editor.deleteForward = (unit) => {
    const { selection } = editor;
    const block = selection && Range.isCollapsed(selection) ? getCurrentBlock(editor) : null;
    if (block && Editor.isEnd(editor, selection.anchor, block[1])) {
      const last = block[0].type !== BLOCK.LIST_ITEM || block[1][1] === editor.children[block[1][0]].children.length - 1;
      const next = last ? neighbour(block[1], 1) : null;
      if (next && (isCode(block) || isCode(next))) {
        if (isEmpty(next) && !isCode(next)) Transforms.removeNodes(editor, { at: next[1] });
        else if (isEmpty(block) && !isCode(block) && block[0].type !== BLOCK.LIST_ITEM) {
          Transforms.removeNodes(editor, { at: block[1] });
          Transforms.select(editor, Editor.start(editor, block[1]));
        }
        return;
      }
    }
    deleteForward(unit);
  };

  editor.deleteBackward = (unit) => {
    const { selection } = editor;
    if (selection && Range.isCollapsed(selection)) {
      const block = getCurrentBlock(editor);
      if (block) {
        const [node, path] = block;
        const type = node.type || BLOCK.PARAGRAPH;
        if (Editor.isStart(editor, selection.anchor, path)) {
          if (type === BLOCK.CODE) {
            if (Node.string(node) === '') {
              Transforms.setNodes(editor, { type: BLOCK.PARAGRAPH }, { at: path });
              Transforms.unsetNodes(editor, 'language', { at: path });
              return;
            }
            // Never merge code into the block above. Remove an empty line above instead.
            const prev = path[path.length - 1] > 0 ? Path.previous(path) : null;
            if (prev) {
              const prevNode = Node.get(editor, prev);
              if (isElement(prevNode) && Editor.isBlock(editor, prevNode) && Node.string(prevNode) === '' && prevNode.type !== BLOCK.CODE) {
                Transforms.removeNodes(editor, { at: prev });
              }
            }
            return;
          }
          if (type === BLOCK.LIST_ITEM) {
            toggleList(editor, Node.parent(editor, path).type);
            return;
          }
          if (HEADING_TYPES.includes(type) || type === BLOCK.QUOTE) {
            setBlockType(editor, BLOCK.PARAGRAPH);
            return;
          }
          // Below a code block: remove an empty line, otherwise step into the
          // code instead of pulling this text into it.
          const above = neighbour(path, -1);
          if (isCode(above)) {
            const end = Editor.end(editor, above[1]);
            if (Node.string(node) === '') Transforms.removeNodes(editor, { at: path });
            Transforms.select(editor, end);
            return;
          }
        }
        // Cmd+Backspace deletes to the start of the code line. slate-react finds
        // lines by measuring, and stops one character short after a line break.
        if (type === BLOCK.CODE && unit === 'line') {
          const { textBefore } = getCodeLine(editor, path, selection.anchor);
          Transforms.delete(editor, { distance: textBefore.length || 1, unit: 'offset', reverse: true });
          return;
        }
        // Deleting the indent before the caret in code removes a whole indent step.
        if (type === BLOCK.CODE && unit === 'character') {
          const { textBefore } = getCodeLine(editor, path, selection.anchor);
          const size = getIndentUnit(node.language).length;
          if (textBefore.length > 0 && /^ +$/.test(textBefore)) {
            const remove = textBefore.length % size || size;
            Transforms.delete(editor, { distance: Math.min(remove, textBefore.length), unit: 'character', reverse: true });
            return;
          }
        }
      }
    }
    deleteBackward(unit);
  };

  editor.insertText = (text, options) => {
    const { selection } = editor;
    if (editor.literalText || (options && options.at) || !selection || !Range.isCollapsed(selection) || codeAbove()) {
      insertText(text, options);
      return;
    }

    if (text === ' ') {
      const block = getCurrentBlock(editor);
      if (block) {
        const [node, path] = block;
        const type = node.type || BLOCK.PARAGRAPH;
        if (type === BLOCK.PARAGRAPH) {
          const start = Editor.start(editor, path);
          const prefixRange = { anchor: start, focus: selection.anchor };
          const prefix = Editor.string(editor, prefixRange);
          if (Object.prototype.hasOwnProperty.call(BLOCK_SHORTCUTS, prefix)) {
            applyBlockShortcut(editor, prefixRange, BLOCK_SHORTCUTS[prefix]);
            return;
          }
          if (prefix === '```') {
            convertFenceToCode(editor, path, '');
            return;
          }
        }
      }
    }

    if (text === '`' && applyInlineCodeShortcut(editor)) return;
    insertText(text, options);
  };

  editor.insertData = (data) => {
    if (!editor.selection) return;
    const text = data.getData('text/plain');
    // Code cells, and .md and .txt files, hold plain text only.
    if (text && (codeAbove(Range.start(editor.selection)) || editor.literalText)) {
      if (codeAbove()) editor.insertText(text.replace(/\r\n?/g, '\n'));
      else insertPlainText(editor, text);
      return;
    }
    try {
      insertData(data);
    } catch (error) {
      // An unreadable fragment: the text is still worth having.
      if (text) insertPlainText(editor, text);
    }
  };

  editor.insertTextData = (data) => {
    const text = data.getData('text/plain');
    if (!text) return false;
    insertPlainText(editor, text);
    return true;
  };

  editor.insertFragment = (fragment) => {
    const blocks = sanitizeFragment(fragment);
    if (editor.literalText) insertPlainText(editor, blocks.flatMap((b) => (LIST_TYPES.includes(b.type) ? b.children : [b])).map((b) => Node.string(b)).join('\n'));
    else insertBlocks(editor, blocks);
  };

  editor.setFragmentData = (data) => writeSelection(editor, data);

  editor.normalizeNode = (entry, options) => {
    const [node, path] = entry;

    if (isElement(node) && node.type === BLOCK.CODE) {
      // Code blocks hold plain text only.
      if (node.children.some(isElement)) {
        const text = node.children.map((child) => Node.string(child)).join('\n');
        Editor.withoutNormalizing(editor, () => {
          Transforms.removeNodes(editor, { at: path });
          Transforms.insertNodes(editor, createCodeBlock(text, node.language), { at: path });
        });
        return;
      }
      for (const [child, childPath] of Node.children(editor, path)) {
        if (Text.isText(child) && MARKS.some((m) => child[m])) {
          Transforms.unsetNodes(editor, MARKS, { at: childPath });
          return;
        }
      }
    }

    if (isElement(node) && LIST_TYPES.includes(node.type)) {
      for (const [child, childPath] of Node.children(editor, path)) {
        if (!isElement(child) || child.type !== BLOCK.LIST_ITEM) {
          if (isElement(child)) Transforms.setNodes(editor, { type: BLOCK.LIST_ITEM }, { at: childPath });
          else Transforms.wrapNodes(editor, { type: BLOCK.LIST_ITEM, children: [] }, { at: childPath });
          return;
        }
      }
      // Join neighbouring lists of the same kind.
      const parent = Node.parent(editor, path);
      const index = path[path.length - 1];
      if (index + 1 < parent.children.length) {
        const next = parent.children[index + 1];
        if (isElement(next) && next.type === node.type) {
          Transforms.mergeNodes(editor, { at: Path.next(path) });
          return;
        }
      }
    }

    if (isElement(node) && node.type === BLOCK.LIST_ITEM && path.length > 0) {
      const parent = Node.parent(editor, path);
      if (!isElement(parent) || !LIST_TYPES.includes(parent.type)) {
        Transforms.setNodes(editor, { type: BLOCK.PARAGRAPH }, { at: path });
        return;
      }
    }

    normalizeNode(entry, options);
  };

  return editor;
}

