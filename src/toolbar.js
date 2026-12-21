// The editor's formatting UI.
//
// <Toolbar editor={editor} /> must be rendered inside <Slate>. It now renders
// a floating toolbar that appears over a text selection (instead of a
// permanent bar), installs the editor's keyboard shortcuts, and provides a
// command palette (Mod+P). Each part can be switched off once App.js wires it
// up another way; see FRONTEND_INTEGRATION.md.

import React from 'react';
import { FloatingToolbar, TOOLBAR_GROUPS } from './components/editor/FloatingToolbar.js';
import { EditorCommandPalette, useCodeComposition, useEditorShortcuts, useNativeHistory, getEditorCommands } from './components/editor/EditorCommands.js';
import { initPreferences } from './components/preferences.js';

initPreferences();

const Toolbar = ({ editor, floating = true, shortcuts = true, commandPalette = true, extraCommands }) => {
  useEditorShortcuts(editor, shortcuts);
  useNativeHistory(editor);
  useCodeComposition();
  return (
    <>
      <FloatingToolbar enabled={floating} />
      {commandPalette && <EditorCommandPalette editor={editor} extraCommands={extraCommands} />}
    </>
  );
};

export { Toolbar, FloatingToolbar, TOOLBAR_GROUPS, getEditorCommands };
