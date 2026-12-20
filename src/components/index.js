// Public surface of the frontend components. Everything here is driven by
// props and callbacks; none of it reads files, calls IPC or runs code.

export { AppShell, SIDEBAR_DEFAULT_WIDTH, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH } from './AppShell.js';
export { IconRail } from './IconRail.js';
export { SidebarPanel } from './SidebarPanel.js';
export { FileTree } from './FileTree.js';
export { DocumentTabs } from './DocumentTabs.js';
export { Breadcrumbs, DocumentHeader, DocumentTitle, EditorCanvas } from './DocumentHeader.js';
export { StatusBar, SaveStatus, formatWordCount } from './StatusBar.js';
export { EmptyState } from './EmptyState.js';
export { ThemeToggle } from './ThemeToggle.js';
export { CommandPalette, filterCommands } from './CommandPalette.js';
export { CodeOutput, formatDuration } from './CodeOutput.js';
export { IconButton, tooltipText } from './IconButton.js';
export { Icon } from './Icon.js';
export { useTheme, useEditorWidth, setThemePreference, setEditorWidth, initPreferences } from './preferences.js';
export { formatShortcut, matchesShortcut, isMac } from './platform.js';

// Editor
export { CodeBlock } from './editor/CodeBlock.js';
export { CodeRunnerProvider, useCodeRunner, legacyPythonRunner, RUN_STATUS } from './editor/CodeRunner.js';
export { FloatingToolbar, TOOLBAR_GROUPS } from './editor/FloatingToolbar.js';
export { EditorCommandPalette, getEditorCommands, useEditorShortcuts } from './editor/EditorCommands.js';
export { focusEditor, restoreEditorSelection } from './editor/focus.js';
export { handleEditorKeyDown, SHORTCUTS } from './editor/keyboard.js';
export { renderElement, renderLeaf, DefaultElement, Leaf } from './editor/elements.js';
export { withHistory, EditorHistory } from './editor/history.js';
export { withEditorBehaviors } from './editor/behaviors.js';
export { BLOCK, MARK, createEmptyDocument, createCodeBlock } from './editor/schema.js';
export { LANGUAGES, normalizeLanguage } from './editor/languages.js';
export * as EditorCommands from './editor/commands.js';
