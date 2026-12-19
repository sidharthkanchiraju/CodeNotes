# Phase 1 integration guide

The core branch is `feature/core-stability`. Claude can build presentation components on `feature/ui-redesign` using the props below. Both branches start at `59ece14`. Only the core branch needs the Electron changes. Keep mock props in the frontend checkout until integration.

## Component boundary

`App` owns one `useDocument()` subscription and passes state down. Components can use ordinary React props. No Electron imports or file operations are needed in a toolbar, sidebar, header or status bar.

```jsx
const { document: note, actions, error } = useDocument()
// Wait until note?.value exists before rendering the editor.
<DocumentHeader name={note.name} path={note.path} dirty={note.dirty}
  busy={note.busy} onNew={actions.newDocument} onOpen={() => actions.open()}
  onSave={actions.save} onSaveAs={actions.saveAs} />
<FileExplorer activePath={note.path} refresh={note.refresh} onFileClick={actions.open} />
<DocumentEditor key={note.id} id={note.id} initialValue={note.value} onEdit={actions.edit} />
```

DocumentHeader is an example integration point. FileExplorer and DocumentEditor are the current implementation. Use error for a visible bridge error. The main process shows native dialogs for file errors and unsaved changes. The title bar includes the active name and an asterisk for unsaved work.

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

- Native JSON is a nonempty array of paragraph, heading1, heading2, heading3 or code blocks. Each block has a nonempty children array. Leaves contain text and optional boolean bold, italic and strikethrough marks. Legacy missing or null paragraph types are accepted. Coordinate schema changes with public/documents.js and update round-trip tests before adding stored fields.
- UTF-8 .md, .markdown and .txt remain plain text. An edited file keeps its BOM and uses the first existing newline convention. Rich formatting prompts for a JSON copy. Other valid UTF-8 text opens as a detached import. Invalid JSON, binary content and symbolic links cannot replace the current note.
- Explorer starts at Electron's Documents/MDCodeNotes directory. Open Folder changes this window's workspace. File → Open can access another file without switching the workspace.
- New, Open, window close and quit share Save, Discard and Cancel handling. The app compares a content hash before replacing the active file. An external change offers Save a Copy or Cancel. Writes stage and sync a temporary sibling file before replacement. This is not a filesystem lock against concurrent writers.
- Recovery writes one versioned draft per app profile, in userData/draft-v1.json. It contains unencrypted note content. The first change starts a five-second deadline. A 500 ms typing pause, that deadline, window blur or renderer loss starts a snapshot of the latest accepted edits. Returning to the saved state, saving successfully or explicitly discarding cancels pending snapshots. An abrupt exit can lose changes since the last completed write. This is batched snapshot recovery without a per-edit journal. On restart, Restore opens an unsaved copy. Discard clears the draft. Old localStorage content is offered once when no newer disk draft exists. Save or explicit discard clears recovery state.

## Process boundary

The hook uses window.electronAPI.initialize, onDocument, onCommand, edit, resync, command and closeReady. Both subscriptions return cleanup functions. Native commands and window close go through the same renderer queue as toolbar actions. Each edit carries a document id, base revision and ordered operations. The queue waits for acknowledgement before sending the next batch or proceeding with a menu command. A revision mismatch or invalid batch requests one validated snapshot for the current document. A failed sync blocks the command and preserves the renderer copy for retry. window.api.workspace and readDirectory serve Explorer. Only the main process owns save paths and disk writes. Menu commands run in the main process. Use the hook for commands so menu actions wait for edits. If integrating a custom sidebar, preserve the current error, loading and empty states.

The previous Python call signatures remain available for the existing CodeElement. The main process now accepts only the app's Python script invocation. The shared script, right-click behavior, output UI and execution lifecycle still need the planned runner work. Run only trusted code. **Frontend follow-up** — CodeElement currently starts Python on secondary mouse-down. Preserve selection only on primary mouse-down and start execution on a button click so keyboard activation works. Retest keyboard, secondary click and concurrent runs before release.

## Verification

From this checkout, use npm ci on a fresh machine, then run the following commands.

```sh
npm test
npm run test:desktop
```

The first command runs Node file/session tests and the React suite. The second builds the UI, forces the packaged Electron path, and runs a two-process recovery test with a disposable profile, blocked network requests and scripted native dialog responses and a fixed print-only snippet if python3 is available. It requires a desktop session. An actual installed package and native picker interaction still need release testing. The earlier qa/smoke.cjs, where available, also probes the frontend Run button independently.

Run `npm run benchmark` to measure edit round trips and recovery writes in a disposable profile. See [the before and after results](qa/PERFORMANCE.md).
