# Frontend integration guide

This guide is for Codex: how to connect the redesigned frontend to application state on branch `feature/ui-redesign-claude`.

> **Status.** App.js now renders this workspace, so sections 1 and 2 describe finished work and are kept as reference. For the current state, open requests and test results, read [FRONTEND_QA.md](FRONTEND_QA.md).

The frontend work touched only the files the task allowed: `src/index.css`, `src/toolbar.js`, `src/editorChanges.js`, and new files under `src/components/` and `src/styles/`. It did not touch `App.js`, `fileexplorer.js`, `public/`, `package.json`, the lockfiles or `qa/`. There are no new dependencies.

Every component takes props and callbacks. None of them reads files, calls IPC or starts processes.

## 1. What works today, without changing App.js

App.js still renders `<FileExplorer>`, `<Toolbar>` and `<Editable>`. The redesign reaches it in three ways:

- **Styles.** `src/index.css` imports the design system. (`src/styles/legacy.css`, which restyled the old App.js markup, was removed once App.js rendered `<AppShell>`.)
- **Editor plugins.** `withCodeBlocks`, which App.js already calls, now adds:
  - undo and redo;
  - code block editing behaviour;
  - markdown shortcuts;
  - lists and quotes;
  - plain-text paste into code.
- **`<Toolbar editor={editor} />`.** It is already rendered inside `<Slate>`. It now renders:
  - the floating selection toolbar;
  - the editor keyboard shortcuts, installed as a capture-phase `keydown` listener;
  - the command palette (Mod+P).

`CodeElement`, which App.js already uses for code blocks, is now the full code cell:
- syntax highlighting, line numbers and a language picker;
- Run and Copy buttons;
- a collapsible output panel with running, success and error states.

The original exports keep their names and signatures: `CustomEditor`, `withCodeBlocks`, `CodeElement`, `DefaultElement` and `Leaf` from `editorChanges.js`, and `Toolbar` from `toolbar.js`.

## 2. App.js changes, in order

### 2.1 Editor props

```jsx
import { createEmptyDocument } from './components';
import { renderElement, renderLeaf, handleEditorKeyDown } from './editorChanges.js';

const initialValue = createEmptyDocument(); // replaces the "A line of text…" starter

<Slate editor={editor} initialValue={initialValue} onChange={…}>
  <Toolbar editor={editor} shortcuts={false} />
  <Editable
    className="mdn-editor"
    aria-label="Note"
    placeholder="Start writing, or type ``` and Enter for a code block"
    renderElement={renderElement}
    renderLeaf={renderLeaf}
    spellCheck
    onKeyDown={(event) => handleEditorKeyDown(editor, event)}
  />
</Slate>
```

- Remove the inline `style` on `<Editable>`. `.mdn-editor` and `.mdn-page` handle width and spacing.
- Remove the Ctrl+B and Ctrl+` cases from App.js. `handleEditorKeyDown` covers them with Mod, which is Cmd on macOS and Ctrl elsewhere.
- Remove the Shift+Enter case. It inserted a paragraph inside code blocks and headings. The editor now adds a line inside the block instead. Mod+Enter now leaves a code block, and Enter at the end of a heading starts a paragraph.
- App.js's `renderElement` must send unknown types to `DefaultElement`, as it already does. Otherwise lists and quotes stop rendering. The simplest option is the exported `renderElement`.
- Pass `shortcuts={false}` to `<Toolbar>` once `onKeyDown` is wired, so the capture listener does not run as well. A double toggle cannot happen either way, because the handler checks `defaultPrevented`.
- Leave `resetEditor`'s `editor.history = { undos: [], redos: [] }` in place. The history plugin reads `editor.history` each time, so that line still clears undo history. `CustomEditor.clearHistory(editor)` does the same thing.

### 2.2 Layout: AppShell

`src/components/WorkspacePreview.js` is a complete working example. Copy its structure.

```jsx
import {
  AppShell, IconRail, SidebarPanel, FileTree, DocumentTabs, DocumentHeader,
  DocumentTitle, EditorCanvas, StatusBar, EmptyState, ThemeToggle, CodeRunnerProvider,
  formatWordCount,
} from './components';

<CodeRunnerProvider runner={runner}>
  <AppShell
    titleBarInset                       // only with titleBarStyle 'hiddenInset' (section 3)
    rail={<IconRail items={[{ id: 'files', label: 'Files', icon: Files }]} activeId="files" onSelect={…} footer={<ThemeToggle />} />}
    sidebar={<SidebarPanel title={workspaceName} actions={[…]}><FileTree … /></SidebarPanel>}
    sidebarLabel="File explorer"
    tabs={<DocumentTabs tabs={…} activeId={…} onSelect={…} onClose={…} />}
    header={doc ? <DocumentHeader breadcrumbs={…} /> : null}
    statusBar={<StatusBar save={doc ? { state, onRetry } : null} items={[formatWordCount(words)]} />}
  >
    {doc ? (
      <EditorCanvas title={<DocumentTitle value={title} onRename={rename} onEnter={focusEditor} />}>
        {/* <Editable> as in 2.1 */}
      </EditorCanvas>
    ) : (
      <EmptyState icon={Files} title="No note open" description="Create a note, or pick one from the file explorer."
        actions={[{ id: 'new', label: 'New note', shortcut: 'Mod+N', onClick: newNote }]} />
    )}
  </AppShell>
</CodeRunnerProvider>
```

`<Slate>` has to wrap both `<Toolbar>` (or `<FloatingToolbar>`) and `<Editable>`. It can sit inside `EditorCanvas` or around it.

### 2.3 File tree (replaces FileExplorer)

`FileTree` items: `{ id, name, type: 'file' | 'folder', children?, loading? }`. Use the absolute path as `id`. The `read-directory` result maps directly: `{ id: path, name, type, children }`.

| Prop | Meaning |
|---|---|
| `activeId` | Path of the open note. Highlighted, with `aria-current`. This fixes the QA finding that there was no active-file indicator. |
| `onOpen(item)` | A file was chosen with click, Enter or Space. Read it and load it here. |
| `onToggle(item, open)` | A folder opened or closed. Load its children and set `loading: true` on the item while that runs. |
| `expandedIds` / `onExpandedChange` | Optional control of which folders are open. Use `new Set()` for "collapse all". |
| `dirtyIds` | Paths with unsaved changes. Each gets a small accent dot. |
| `loading`, `error`, `onRetry`, `emptyState` | Alternate states. |

The tree implements the WAI-ARIA tree pattern:
- arrow keys move between rows; Right and Left expand and collapse;
- Home and End jump to the first and last row;
- typing a name jumps to it;
- one tab stop for the whole tree.

The QA finding that Explorer entries were exposed only as text is fixed once FileTree replaces FileExplorer.

Note: `FileTreeItem` in `fileexplorer.js` renders `item.children` instead of the children it loaded. That is why expanded folders show nothing. FileTree avoids the problem because the host owns the data.

Only offer the `SidebarPanel` actions that work:

| Action | When to show it |
|---|---|
| New note (`SquarePen`, Mod+N) | Show it now. The New menu item already exists. |
| Collapse all (`ChevronsDownUp`) | Show it now. It is UI only. |
| New folder (`FolderPlus`) | Once a create-folder IPC exists. |
| Sort (`ArrowUpDown`) | Once sorting is implemented. |

### 2.4 Tabs, breadcrumbs, title, status

- **`DocumentTabs`** needs several open documents, which App.js does not have yet. Until it does, pass one tab for the current file, or leave `tabs` out. Tabs support:
  - arrow keys to move between them;
  - Delete or Backspace to close the focused tab;
  - middle-click to close;
  - a dot for unsaved changes, which turns into a close button on hover.
- **`DocumentHeader breadcrumbs`**: the path relative to the workspace root, split into `[{ id, label, onSelect? }]`. The last item is the note. It includes the full-width editing toggle, which is frontend only (see `useEditorWidth`).
- **`DocumentTitle`**: pass `onRename(next)` once a rename IPC exists. Return `false`, or reject, to revert. Without `onRename` the title is a plain heading. Escape reverts. Enter commits and calls `onEnter`, which should move focus into the editor.
- **`StatusBar save`**:

  | State | Meaning |
  |---|---|
  | `'saved'` | No unsaved changes. |
  | `'unsaved'` | There are unsaved changes. |
  | `'saving'` | A save is in progress. |
  | `'error'` | The save failed. Pass `{ state: 'error', message, onRetry }`. |

  The error state covers the QA finding that a failed save showed nothing. `onRequestSave` and `onRequestSaveAs` must pass `result.success` and `result.error` back to the UI for it to work.
- **Word count**: `CustomEditor.wordCount(editor)`, formatted with `formatWordCount(n)`.

### 2.5 Running code: CodeRunnerProvider

Code blocks get their runner from context. The default, `legacyPythonRunner`, keeps today's behaviour: `window.api.saveFile('script.py')`, then `window.api.runCommand('python3 "<path>"')`. It returns the output to the cell, where the old code only logged it, and it queues runs so they never overwrite the shared script. To replace it:

```js
const runner = {
  runtimeLabel: 'Python 3.12',            // optional, for the status bar
  canCancel: true,                         // shows Stop while running
  supports: (language) => language === 'python',   // Run is hidden for other languages
  run: (code, { language, signal }) => window.api.runCode({ code, language }, signal),
};
// run() resolves to:
// { status: 'success' | 'error' | 'cancelled' | 'timeout',
//   stdout, stderr, exitCode?, durationMs?, error? }
```

Recommendations for the main process. These are Codex's to implement:
- Use `execFile` or `spawn` with an argument array, not a shell string, so quotes in paths cannot break the command.
- Write a temporary file per run, set a timeout, and keep stdout and stderr separate.
- Report the exit code. The current `run-command` handler drops it on failure: `resolve({ success: false, stdout: '', stderr })`.
- Support cancellation, for example `ipcRenderer.invoke('cancel-run', id)` when `signal` aborts.

The Run button starts a run only on a primary click, Enter or Space. Right-click and other mouse buttons never run code, which fixes the QA finding.

Run output lives in component state. It is not saved in the document, and it is lost when the note is closed or reloaded. If outputs should persist, store them on the code element, for example as `element.output`, and tell the frontend. The cell can then read from the element.

## 3. Electron changes (public/electron.js, public/preload.js, public/index.html)

1. **Native window integration (macOS):**
   ```js
   new BrowserWindow({
     titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
     trafficLightPosition: { x: 14, y: 13 },   // centers the lights in the 40px title bar
     backgroundColor: '#1e1e1e',                // no white flash; '#ffffff' when the light theme is stored
     minWidth: 640, minHeight: 420,
     …
   })
   ```
   Then pass `titleBarInset` to `<AppShell>`. The title bar is already marked `-webkit-app-region: drag`, and its buttons and tabs are `no-drag`.
2. **Edit menu undo and redo.** Keyboard Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z work, because slate-react handles the key before the menu does. Choosing Redo from the Edit menu does nothing, and Undo only works after typing: `role: 'undo'` sends a native `historyUndo` input event, which `useNativeHistory` in `src/toolbar.js` passes to the note, but Chromium sends it only while its own undo stack has an entry. Replace those two items with click handlers that send IPC to the renderer, for example `webContents.send('editor-undo')`. Expose `onUndo` and `onRedo` in the preload and call `editor.undo()` and `editor.redo()`. Keep the same accelerators, and then remove `useNativeHistory`.
3. **Window title.** `public/index.html` has `<title>React App</title>`. Change it to `MDCodeNotes`, and set `document.title` or `win.setTitle()` to `"<note> — MDCodeNotes"` when a note opens. QA flagged this.
4. **Remove the Pyodide `<script>`** from `public/index.html`. Nothing uses it, it loads remote code at startup, and it fails offline.
5. **Theme without a flash.** Optionally, add an inline script to `public/index.html`, before the bundle, that sets `document.documentElement.dataset.theme` from `localStorage['mdn:theme']`: `'dark' | 'light' | 'system'`, where `system` follows `prefers-color-scheme`. Optionally, also sync `nativeTheme.themeSource` through IPC so menus and dialogs match.
6. **Preload subscriptions** (`onRequestSave`, `onNewDocument`, …) return no unsubscribe function. React StrictMode runs effects twice, so handlers are registered twice. That is Codex's area, but it affects the UI's save status.

## 4. API reference

Import from `src/components/index.js`. The editor pieces are also re-exported from `src/editorChanges.js`.

| Export | Purpose |
|---|---|
| `AppShell` | Title bar, rail, resizable and collapsible sidebar, main area, status bar. The sidebar width ranges from 200 to 480 px and defaults to 260. Mod+\ toggles the sidebar. At 960 px wide or less the sidebar closes by itself, and overlays the page when opened. Escape or choosing a note closes it. |
| `IconRail` | Panel switcher. List only panels that work. |
| `SidebarPanel` | Panel title, actions and scrolling body. |
| `FileTree` | Accessible tree (2.3). |
| `DocumentTabs` | Open-note tabs (2.4). |
| `DocumentHeader`, `Breadcrumbs`, `DocumentTitle`, `EditorCanvas` | Bar above the note, editable title, readable-width page. |
| `StatusBar`, `SaveStatus`, `formatWordCount` | Status bar and save state. |
| `EmptyState` | Empty and error messages: no note open, empty folder, no results. |
| `CommandPalette`, `filterCommands` | Generic palette. Pass `commands: [{ id, label, group?, shortcut?, keywords?, disabled?, run }]`. On close it returns focus to the element that had it; pass `onRestoreFocus(element)` to do that yourself. |
| `EditorCommandPalette`, `getEditorCommands` | Palette with the editor and appearance commands. To add app commands such as New note or Save, pass `extraCommands` to `<Toolbar>` or `<EditorCommandPalette>`. |
| `FloatingToolbar`, `TOOLBAR_GROUPS` | Selection toolbar. Alt+F10 focuses it, and Escape returns to the editor with the selection intact. It stays over the editor column. |
| `restoreEditorSelection(editor, range?)` | Focus the editor and put the caret back. Focusing a contenteditable alone puts the caret at the start of the note. Use it whenever app UI (a dialog, the title field) hands focus back to the editor. |
| `CodeBlock` (= `CodeElement`), `CodeOutput` | Code cell and its output panel. |
| `CodeRunnerProvider`, `legacyPythonRunner`, `RUN_STATUS` | Runner contract (2.5). |
| `handleEditorKeyDown`, `SHORTCUTS` | Keyboard handling and shortcut definitions. |
| `renderElement`, `renderLeaf`, `DefaultElement`, `Leaf` | Renderers. Marks use `<strong>`, `<em>`, `<s>` and `<code>`. |
| `withHistory`, `EditorHistory`, `withEditorBehaviors` | The plugins `withCodeBlocks` combines. |
| `EditorCommands` | `toggleMark`, `toggleBlock`, `setBlockType`, `toggleList`, `toggleCodeBlock`, `insertCodeBlock`, `getActiveBlockType`, and others. |
| `BLOCK`, `MARK`, `createEmptyDocument`, `createCodeBlock`, `LANGUAGES` | Document model. |
| `useTheme`, `useEditorWidth`, `ThemeToggle`, `setThemePreference`, `setEditorWidth` | Appearance preferences, stored in localStorage under `mdn:theme` and `mdn:editor-width`. |
| `IconButton`, `Icon`, `formatShortcut`, `matchesShortcut`, `isMac` | Building blocks. |

### Document model

| Element type | Notes |
|---|---|
| `paragraph` | Elements with no type, or `type: null`, render as paragraphs, so older notes open unchanged. |
| `heading1`, `heading2`, `heading3` | |
| `blockquote` | |
| `bulleted-list`, `numbered-list` | Hold `list-item` children. |
| `code` | Holds one text child. Has `language`: `python`, `javascript`, `typescript`, `json`, `bash` or `plain`. A missing language means Python. |

Marks: `bold`, `italic`, `strikethrough`, `code` (inline).

The old `toggleHeading` set `type: null` when turning a heading off. It now sets `paragraph`.

## 5. Keyboard shortcuts

Mod is Cmd on macOS and Ctrl elsewhere.

| Action | Keys |
|---|---|
| Bold, italic, strikethrough | Mod+B, Mod+I, Mod+Shift+X |
| Inline code | Mod+E, or type `` `text` `` |
| Text, heading 1–3 | Mod+Alt+0, Mod+Alt+1–3, or type `#`, `##`, `###` and Space |
| Bulleted list, numbered list, quote | Mod+Shift+8, Mod+Shift+7, Mod+Shift+9, or type `-`, `1.`, `>` and Space |
| Code block | Mod+Alt+C, or type ```` ``` ```` (optionally with a language, such as ```` ```py ````) and Enter |
| In code: indent, outdent | Tab, Shift+Tab. Several selected lines move together. |
| In code: leave the block | Mod+Enter, or ArrowDown on the last line of the last block |
| In code: let Tab move focus | Escape, then Tab |
| Line break inside a block | Shift+Enter |
| Select all | Mod+A. In code it selects the code first, then the note. |
| Undo, redo | Mod+Z, Mod+Shift+Z (and Ctrl+Y on Windows and Linux) |
| Formatting toolbar | Alt+F10 |
| Command palette | Mod+P |
| Toggle sidebar | Mod+\ (AppShell) |

Enter in code keeps the line's indentation and adds a level after `{`, `(`, `[` or a Python block header such as `if x:`. Backspace in leading spaces removes one indent level. Backspace at the start of a heading, quote or list item turns it into a paragraph. Backspace and Delete never merge text into or out of a code block.

## 6. Smoke test (qa/smoke.cjs) compatibility

The current selectors still work:

- **`document.querySelectorAll("button")[6]`** is the code block toggle. The floating toolbar stays mounted, hidden with `visibility: hidden`, and its first seven buttons keep the old order: Bold, Italic, Strikethrough, H1, H2, H3, Code block. It acts on a primary-button `mousedown`, as before.
- **`document.querySelector("pre button")`** is the Run button, the first button in the code cell header. It runs only on `click`, so the right-button `mousedown` check passes.

Results on this branch, run from a scratch copy with the branch's build (qa/ unchanged), compared with `main` at 59ece14:

| Check | main | This branch | Owner of the fix |
|---|---|---|---|
| Packaged entry exists | Fail | Fail | Codex: electron.js entry path |
| Expanded folder shows its child | Fail | Fail | Codex: fileexplorer.js, or switch to `FileTree` |
| Note opens with expected text | Pass | Pass | |
| Just-opened note is clean | Fail | Fail | Codex: App.js change tracking |
| New and Save preserve A and prompt for a new file | Fail | Fail | Codex: App.js and electron.js |
| Markdown loads as text | Pass | Pass | |
| Saving preserves Markdown source | Fail | Fail | Codex: App.js save |
| Empty file opens | Fail | Fail | Codex: App.js load guard |
| Secondary button never starts Python | Fail | **Pass** | Fixed here (Run uses `click`) |

These selectors depend on DOM order. Suggested stable replacements:
- `[role="toolbar"] [aria-label="Code block"]`
- `pre .mdn-code__run`
- `[role="treeitem"]` (after FileTree)
- `[data-slate-editor]`

## 7. Hidden until the backend supports them

These are designed (see the mockup) but not shown, so no control looks like it works when it doesn't:

| Feature | Needs |
|---|---|
| Search panel in the rail | A search IPC. |
| New folder, Sort | Create-folder IPC and sorting. |
| Several tabs | Multi-document state in App.js. |
| Rename from the title | Rename IPC. |
| Stop button | Runner with `canCancel: true`. |
| Runtime label in the status bar | Runner `runtimeLabel`. |
| Exit code in the output | The runner must return `exitCode`. Until then a failure reads "Failed". |
| Save error state | Save results passed back to the renderer. |
| Active-file highlight | FileTree with `activeId`. |
| Quick switcher (Mod+O) | A list of every note. |

## 8. Future features (not built)

None of these are implemented or shown in the UI.

- **Quick switcher (Mod+O).** A `CommandPalette` instance listing notes from a recursive directory index.
- **Search.** A rail panel with a query input and results grouped by note, with matching lines. Reuse `SidebarPanel`, `EmptyState` and the tree row styles.
- **Split panes.** `AppShell` children could become two `EditorCanvas` columns with a separator, like the sidebar resizer.
- **Internal links and backlinks.** A `[[note]]` inline element (`isInline`) with autocomplete from the note index, plus a backlinks panel in the rail.
- **Custom themes.** Every color is a CSS variable in `src/styles/tokens.css`. A theme only has to override those variables under `[data-theme='<name>']`.
- **More languages.** Highlighting already covers Python, JavaScript, TypeScript, JSON and Shell. Running another language only needs the runner's `supports()` to accept it.
- **Nested lists.** Lists are one level deep. Tab in a list moves focus, as everywhere outside code blocks.
- **Saved run output.** See 2.5.

## 9. Notes

- **Syntax highlighting.** The highlighting is drawn in a layer behind the transparent editable text in each code block. That way it works without a `decorate` prop on `<Editable>`, which lives in App.js. Selection, the caret, IME input and undo still use Slate's own text.
- **Lucide icons.** All icons are Lucide. `Icon` sets one stroke width: 1.75 at 16 px and above, 2 below.
- **Reduced motion.** Under `prefers-reduced-motion`, transitions and the spinner are turned off.
- **ESLint.** The project's ESLint config doesn't load the `react-hooks` or `jsx-a11y` plugins, so `// eslint-disable-next-line react-hooks/...` comments fail the build ("Definition for rule ... was not found"). The new files have none. Keep it that way, or add the plugins to the config.
- **Automated UI tests.** Slate reads the caret from `selectionchange` events. Tools that send keys faster than those events arrive, or drive a page in a background tab, can type into the previous caret position. Wait briefly after clicks and caret moves, and type a Markdown shortcut's trigger character (Space, Enter) as its own keystroke.
