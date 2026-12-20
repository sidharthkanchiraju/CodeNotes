# Phase 1 integration guide

The integration branch combines `feature/core-stability` and `feature/ui-redesign-claude`. The production workspace has a single active note. The tab, read-only title, header controls, command palette and Explorer reflect the active document session. The example notes and mock runner in WorkspacePreview are for demonstrations only.

## Component boundary

`App` owns one `useDocument()` subscription and passes state down. Components can use ordinary React props. No Electron imports or file operations are needed in a toolbar, sidebar, header or status bar.

```jsx
const { document: note, actions, error } = useDocument()
// Wait until note?.value exists before rendering the editor.
<FileExplorer activePath={note.path} dirty={note.dirty} refresh={note.refresh} onFileClick={actions.open} />
<DocumentEditor key={note.id} note={note} actions={actions} commands={commands} />
```

The header and palette share the file commands in App.js. The main process shows native dialogs for file errors and unsaved changes. The title bar includes the active name and an asterisk for unsaved work.

| Field | Meaning |
| --- | --- |
| id | Numeric session identity. Changes on New and Open. Remount Slate with this key to reset selection and history. |
| name, path | Display name and absolute path. Untitled, recovered and imported copies have a null path. |
| value | Latest Slate block array. Treat as immutable. Never reset the editor in response to ordinary state updates. |
| dirty, busy | Unsaved changes and an exclusive command in progress. Disable competing commands while busy. Edits during a save remain dirty. |
| refresh | Increments after a disk write. Reload visible directories, including expanded children. |

- `actions.newDocument()`, `actions.open()`, `actions.open(absolutePath)`, `actions.save()` and `actions.saveAs()` resolve to a boolean. A false result means the operation did not complete cleanly. Do not clear the document or infer a discard. Open without a path launches the native picker. A path argument is for a workspace entry.
- `actions.edit(id, editor.operations, value)` reports a Slate content change. Pass the ordered operations synchronously from Slate’s onChange callback, including normalization edits. Ignore selection-only changes. The renderer retains value locally for exceptional resynchronization. Do not debounce this callback in the UI.
- Keep `Toolbar({ editor })`, `CustomEditor`, `withCodeBlocks`, `CodeElement`, `DefaultElement` and `Leaf` exports compatible. Coordinate shortcut changes with the App.js owner. The current New value is an empty paragraph. Use a Slate placeholder for hint text.
- A custom Explorer row needs an item with name, absolute path and type (file or folder), the nesting level, expanded state, active state and an activation callback. The core FileExplorer owns loading, retry, refresh and folder selection. Its onFileClick receives a path string.

## Files and recovery

- The renderer, file handlers and recovery use `src/services/schema.js`. Native JSON is a nonempty array of paragraphs, headings 1–3, blockquotes, code blocks and bulleted or numbered lists. Lists contain one level of list items. Text leaves support boolean bold, italic, strikethrough and inline code marks. Legacy missing or null paragraph types are accepted.
- A code block may have a language of python, javascript, typescript, json, bash or plain. Missing language defaults to Python. Aliases typed in a fence become canonical IDs. Output, execution state and highlighting stay out of the file.
- Only native notes and untitled documents automatically convert typed Markdown shortcuts. Save As updates this behavior without clearing history.
- UTF-8 .md, .markdown and .txt remain plain text. An edited file keeps its BOM and uses the first existing newline convention. Rich formatting prompts for a JSON copy. Other valid UTF-8 text opens as a detached import. Invalid JSON, binary content and symbolic links cannot replace the current note.
- Explorer starts at Electron's Documents/MDCodeNotes directory. Open Folder changes this window's workspace. File → Open can access another file without switching the workspace.
- New, Open, window close and quit share Save, Discard and Cancel handling. The app compares a content hash before replacing the active file. An external change offers Save a Copy or Cancel. Writes stage and sync a temporary sibling file before replacement. This is not a filesystem lock against concurrent writers.
- Recovery writes one versioned draft per app profile, in userData/draft-v1.json. It contains unencrypted note content. The first change starts a five-second deadline. A 500 ms typing pause, that deadline, window blur or renderer loss starts a snapshot of the latest accepted edits. Returning to the saved state, saving successfully or explicitly discarding cancels pending snapshots. An abrupt exit can lose changes since the last completed write. This is batched snapshot recovery without a per-edit journal. On restart, Restore opens an unsaved copy. Discard clears the draft. Old localStorage content is offered once when no newer disk draft exists. Save or explicit discard clears recovery state.

## Process boundary

The hook uses window.electronAPI.initialize, onDocument, onCommand, edit, resync, command and closeReady. Both subscriptions return cleanup functions. Native commands and window close go through the same renderer queue as toolbar actions. Each edit carries a document id, base revision and ordered operations. The queue waits for acknowledgement before sending the next batch or proceeding with a menu command. A revision mismatch or invalid batch requests one validated snapshot for the current document. A failed sync blocks the command and preserves the renderer copy for retry. window.api.workspace and readDirectory serve Explorer. Only the main process owns save paths and disk writes. Menu commands run in the main process. Use the hook for commands so menu actions wait for edits. If integrating a custom sidebar, preserve the current error, loading and empty states.

The Run button uses the Python bridge only for Python cells. The runner serializes requests through a shared script. Only run trusted code. Other language choices provide editing and highlighting.

## Verification

From this checkout, use npm ci on a fresh machine, then run the following commands.

```sh
npm test
npm run test:desktop
```

The first command runs Node file/session tests and the React suite. The second builds the UI, forces the packaged Electron path, and runs a two-process recovery test with a disposable profile, blocked network requests and scripted native dialog responses and a fixed print-only snippet if python3 is available. It requires a desktop session. An actual installed package and native picker interaction still need release testing. The desktop suite checks the Run button, the secondary mouse button, nested list edits, language changes, saving, reopening and incremental IPC.

Run `npm run benchmark` to measure edit round trips and recovery writes in a disposable profile. See [the before and after results](qa/PERFORMANCE.md).
