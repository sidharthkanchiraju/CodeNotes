// Editor commands for the command palette, plus the hooks that install the
// editor's keyboard shortcuts and the palette before App.js is integrated.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Editor, Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import { CommandPalette } from '../CommandPalette.js';
import { matchesShortcut } from '../platform.js';
import { useEditorWidth, useTheme, setThemePreference } from '../preferences.js';
import { EditorHistory } from './history.js';
import { BLOCK, MARK } from './schema.js';
import { insertCodeBlock, setBlockType, toggleBlock, toggleMark } from './commands.js';
import { handleEditorKeyDown, SHORTCUTS } from './keyboard.js';
import { restoreEditorSelection } from './focus.js';

/** Commands that only touch the editor and appearance settings. */
export function getEditorCommands(editor, { theme, editorWidth } = {}) {
  const withFocus = (fn) => () => {
    restoreEditorSelection(editor);
    // A note that was just opened has no caret yet; commands need one.
    if (!editor.selection) Transforms.select(editor, Editor.start(editor, []));
    fn();
  };
  const commands = [
    { id: 'block.paragraph', group: 'Turn into', label: 'Text', shortcut: SHORTCUTS.paragraph, keywords: ['paragraph'], run: withFocus(() => setBlockType(editor, BLOCK.PARAGRAPH)) },
    { id: 'block.heading1', group: 'Turn into', label: 'Heading 1', shortcut: SHORTCUTS.heading1, keywords: ['h1', 'title'], run: withFocus(() => toggleBlock(editor, BLOCK.HEADING_1)) },
    { id: 'block.heading2', group: 'Turn into', label: 'Heading 2', shortcut: SHORTCUTS.heading2, keywords: ['h2'], run: withFocus(() => toggleBlock(editor, BLOCK.HEADING_2)) },
    { id: 'block.heading3', group: 'Turn into', label: 'Heading 3', shortcut: SHORTCUTS.heading3, keywords: ['h3'], run: withFocus(() => toggleBlock(editor, BLOCK.HEADING_3)) },
    { id: 'block.bulleted', group: 'Turn into', label: 'Bulleted list', shortcut: SHORTCUTS.bulletedList, keywords: ['ul', 'bullet'], run: withFocus(() => toggleBlock(editor, BLOCK.BULLETED_LIST)) },
    { id: 'block.numbered', group: 'Turn into', label: 'Numbered list', shortcut: SHORTCUTS.numberedList, keywords: ['ol', 'ordered'], run: withFocus(() => toggleBlock(editor, BLOCK.NUMBERED_LIST)) },
    { id: 'block.quote', group: 'Turn into', label: 'Quote', shortcut: SHORTCUTS.quote, keywords: ['blockquote'], run: withFocus(() => toggleBlock(editor, BLOCK.QUOTE)) },
    { id: 'block.code', group: 'Turn into', label: 'Code block', shortcut: SHORTCUTS.codeBlock, keywords: ['python', 'snippet', 'cell'], run: withFocus(() => toggleBlock(editor, BLOCK.CODE)) },
    { id: 'insert.code', group: 'Insert', label: 'New code block', keywords: ['python', 'cell', 'snippet'], run: withFocus(() => insertCodeBlock(editor)) },
    { id: 'format.bold', group: 'Format', label: 'Bold', shortcut: SHORTCUTS.bold, run: withFocus(() => toggleMark(editor, MARK.BOLD)) },
    { id: 'format.italic', group: 'Format', label: 'Italic', shortcut: SHORTCUTS.italic, run: withFocus(() => toggleMark(editor, MARK.ITALIC)) },
    { id: 'format.strikethrough', group: 'Format', label: 'Strikethrough', shortcut: SHORTCUTS.strikethrough, run: withFocus(() => toggleMark(editor, MARK.STRIKETHROUGH)) },
    { id: 'format.code', group: 'Format', label: 'Inline code', shortcut: SHORTCUTS.inlineCode, run: withFocus(() => toggleMark(editor, MARK.CODE)) },
    { id: 'edit.undo', group: 'Edit', label: 'Undo', shortcut: SHORTCUTS.undo, disabled: !EditorHistory.canUndo(editor), run: withFocus(() => editor.undo && editor.undo()) },
    { id: 'edit.redo', group: 'Edit', label: 'Redo', shortcut: SHORTCUTS.redo, disabled: !EditorHistory.canRedo(editor), run: withFocus(() => editor.redo && editor.redo()) },
  ];
  if (theme) {
    commands.push(
      { id: 'view.theme', group: 'Appearance', label: theme.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', keywords: ['dark', 'light', 'mode', 'color'], run: theme.toggle },
      { id: 'view.theme.system', group: 'Appearance', label: 'Match system theme', keywords: ['auto', 'os'], disabled: theme.preference === 'system', run: () => setThemePreference('system') }
    );
  }
  if (editorWidth) {
    commands.push({
      id: 'view.width',
      group: 'Appearance',
      label: editorWidth.isFull ? 'Use readable line width' : 'Use full-width editing',
      keywords: ['wide', 'width', 'layout'],
      run: editorWidth.toggle,
    });
  }
  return commands;
}

/**
 * Installs handleEditorKeyDown as a capture-phase listener so the shortcuts
 * work before App.js passes it to <Editable onKeyDown>.
 */
export function useEditorShortcuts(editor, enabled = true) {
  useEffect(() => {
    if (!enabled) return undefined;
    const onKeyDown = (event) => {
      let editable = false;
      try {
        editable = ReactEditor.hasEditableTarget(editor, event.target);
      } catch (error) {
        editable = false;
      }
      if (!editable) return;
      // Stop the event so older handlers (Ctrl+B in App.js) do not run twice.
      if (handleEditorKeyDown(editor, event)) event.stopPropagation();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [editor, enabled]);
}

// A key press and the menu item can both report the same undo.
const SAME_UNDO_MS = 100;

/**
 * Edit > Undo and Redo in the app menu send native history events, which
 * slate-react cancels. Send them to the note's own history instead. Chromium
 * only fires them while its own undo stack has an entry; the complete fix is
 * in the main process (see FRONTEND_QA.md).
 */
export function useNativeHistory(editor) {
  useEffect(() => {
    let lastKey = 0;
    const isEditable = (event) => {
      try {
        return ReactEditor.hasEditableTarget(editor, event.target);
      } catch (error) {
        return false;
      }
    };
    const onKeyDown = (event) => {
      if (/^[zy]$/i.test(event.key) && (event.metaKey || event.ctrlKey)) lastKey = Date.now();
    };
    const onBeforeInput = (event) => {
      const action = { historyUndo: 'undo', historyRedo: 'redo' }[event.inputType];
      if (!action || !isEditable(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() - lastKey > SAME_UNDO_MS) editor[action]();
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('beforeinput', onBeforeInput, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('beforeinput', onBeforeInput, true);
    };
  }, [editor]);
}

/**
 * While an input method composes, Slate's value does not hold the text yet, so
 * a code block's highlighting cannot show it and the editable text is
 * transparent. Mark the block so its text shows directly until the
 * composition ends. The events fire on the editor, not on the block.
 */
export function useCodeComposition() {
  useEffect(() => {
    let block = null;
    const clear = () => {
      if (block) block.classList.remove('is-composing');
      block = null;
    };
    const start = () => {
      clear();
      const node = window.getSelection() && window.getSelection().anchorNode;
      const element = node && (node.nodeType === 1 ? node : node.parentElement);
      block = element && element.closest('[data-slate-editor] .mdn-code');
      if (block) block.classList.add('is-composing');
    };
    document.addEventListener('compositionstart', start, true);
    document.addEventListener('compositionend', clear, true);
    return () => {
      clear();
      document.removeEventListener('compositionstart', start, true);
      document.removeEventListener('compositionend', clear, true);
    };
  }, []);
}

/** Command palette with editor and appearance commands, opened with Mod+P. */
export function EditorCommandPalette({ editor, extraCommands = [] }) {
  const [open, setOpen] = useState(false);
  const savedSelection = useRef(null);
  const openRef = useRef(false);
  const theme = useTheme();
  const editorWidth = useEditorWidth();

  useEffect(() => {
    const onKeyDown = (event) => {
      if (matchesShortcut(event, SHORTCUTS.commandPalette)) {
        event.preventDefault();
        event.stopPropagation();
        if (!openRef.current) savedSelection.current = editor.selection;
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [editor]);

  openRef.current = open;

  const restoreFocus = useCallback(
    (target) => {
      const editorElement = (() => {
        try {
          return ReactEditor.toDOMNode(editor, editor);
        } catch (error) {
          return null;
        }
      })();
      if (editorElement && editorElement === target) restoreEditorSelection(editor, savedSelection.current);
      else if (target && typeof target.focus === 'function') target.focus();
    },
    [editor]
  );

  const commands = useMemo(
    () => (open ? [...getEditorCommands(editor, { theme, editorWidth }), ...extraCommands] : []),
    // Rebuild when the palette opens so labels (theme, undo) are current.
    [open, theme.theme, theme.preference, editorWidth.width, extraCommands]
  );

  return <CommandPalette open={open} onClose={() => setOpen(false)} onRestoreFocus={restoreFocus} commands={commands} />;
}
