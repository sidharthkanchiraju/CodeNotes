// Undo and redo for the Slate editor.
//
// slate-history is not a dependency of this project, so this is a small
// equivalent. It keeps the same `editor.history = { undos, redos }` shape, so
// App.js can keep resetting history by assigning that object, and slate-react's
// built-in Mod+Z / Mod+Shift+Z / Ctrl+Y handling calls editor.undo/redo.

import { Editor, Operation, Path, Transforms } from 'slate';

const SAVING = new WeakMap();
const SPLIT_NEXT = new WeakMap();
const LAST_APPLY = new WeakMap();

const MAX_STEPS = 200;
// Typing pauses longer than this start a new undo step.
const MERGE_WINDOW_MS = 1000;

const getHistory = (editor) => {
  if (!editor.history || !Array.isArray(editor.history.undos) || !Array.isArray(editor.history.redos)) {
    editor.history = { undos: [], redos: [] };
  }
  return editor.history;
};

export const EditorHistory = {
  isHistoryEditor: (editor) => typeof editor.undo === 'function' && typeof editor.redo === 'function',
  canUndo: (editor) => !!(editor.history && editor.history.undos && editor.history.undos.length),
  canRedo: (editor) => !!(editor.history && editor.history.redos && editor.history.redos.length),

  /** Apply changes without recording them. */
  withoutSaving(editor, fn) {
    const prev = SAVING.get(editor);
    SAVING.set(editor, false);
    try {
      fn();
    } finally {
      SAVING.set(editor, prev);
    }
  },

  /** Record the next change as its own undo step. */
  splitNextStep(editor) {
    SPLIT_NEXT.set(editor, true);
  },

  clear(editor) {
    editor.history = { undos: [], redos: [] };
  },
};

const shouldMerge = (op, prev) => {
  if (!prev) return false;
  if (op.type === 'insert_text' && prev.type === 'insert_text') {
    if (op.text.includes('\n')) return false;
    return op.offset === prev.offset + prev.text.length && Path.equals(op.path, prev.path);
  }
  if (op.type === 'remove_text' && prev.type === 'remove_text') {
    return op.offset + op.text.length === prev.offset && Path.equals(op.path, prev.path);
  }
  return false;
};

export function withHistory(editor) {
  if (EditorHistory.isHistoryEditor(editor)) return editor;
  const e = editor;
  const { apply } = e;
  getHistory(e);

  e.undo = () => {
    const history = getHistory(e);
    const batch = history.undos[history.undos.length - 1];
    if (!batch) return;
    EditorHistory.withoutSaving(e, () => {
      Editor.withoutNormalizing(e, () => {
        const inverse = batch.operations.map(Operation.inverse).reverse();
        for (const op of inverse) e.apply(op);
        if (batch.selectionBefore) Transforms.setSelection(e, batch.selectionBefore);
      });
    });
    history.undos.pop();
    history.redos.push(batch);
    SPLIT_NEXT.set(e, true);
  };

  e.redo = () => {
    const history = getHistory(e);
    const batch = history.redos[history.redos.length - 1];
    if (!batch) return;
    if (batch.selectionBefore) Transforms.setSelection(e, batch.selectionBefore);
    EditorHistory.withoutSaving(e, () => {
      Editor.withoutNormalizing(e, () => {
        for (const op of batch.operations) e.apply(op);
      });
    });
    history.redos.pop();
    history.undos.push(batch);
    SPLIT_NEXT.set(e, true);
  };

  e.apply = (op) => {
    const saving = SAVING.get(e);
    if (saving !== false && op.type !== 'set_selection') {
      const history = getHistory(e);
      const { undos } = history;
      const lastBatch = undos[undos.length - 1];
      const lastOp = lastBatch && lastBatch.operations[lastBatch.operations.length - 1];
      const now = Date.now();
      const recent = now - (LAST_APPLY.get(e) || 0) < MERGE_WINDOW_MS;
      let merge;
      if (!lastBatch || SPLIT_NEXT.get(e)) merge = false;
      // Operations from one transform arrive before the editor flushes: keep them together.
      else if (e.operations.length !== 0) merge = true;
      else merge = recent && shouldMerge(op, lastOp);
      SPLIT_NEXT.set(e, false);

      if (merge) {
        lastBatch.operations.push(op);
      } else {
        undos.push({ operations: [op], selectionBefore: e.selection });
        while (undos.length > MAX_STEPS) undos.shift();
      }
      history.redos = [];
      LAST_APPLY.set(e, now);
    }
    apply(op);
  };

  return e;
}
