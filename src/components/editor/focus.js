// Moving focus back into the editor without losing the caret.

import { Editor, Range, Transforms } from 'slate';
import { ReactEditor } from 'slate-react';

export function focusEditor(editor) {
  try {
    ReactEditor.focus(editor);
  } catch (error) {
    // Not mounted.
  }
}

const isValidRange = (editor, range) =>
  Range.isRange(range) && Editor.hasPath(editor, range.anchor.path) && Editor.hasPath(editor, range.focus.path);

/**
 * Focus the editor and put the caret back at `range` (default: the editor's
 * current selection). Focusing a contenteditable after focus was elsewhere
 * puts the DOM caret at its start, and Slate would follow it, so the DOM
 * selection is set explicitly as well.
 */
export function restoreEditorSelection(editor, range = editor.selection) {
  focusEditor(editor);
  if (!range) return;
  try {
    if (!isValidRange(editor, range)) return;
    Transforms.select(editor, range);
    const domRange = ReactEditor.toDOMRange(editor, range);
    const domSelection = window.getSelection();
    if (domSelection) {
      domSelection.removeAllRanges();
      domSelection.addRange(domRange);
    }
  } catch (error) {
    // The document changed underneath; leave the caret where focus put it.
  }
}
