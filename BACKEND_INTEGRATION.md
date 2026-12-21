# MDCodeNotes workspace integration

The integrated checkout is on `feature/core-stability`. The application uses one Electron main process, one renderer and one visible Slate editor. Each tab owns a separate document session and a cached editor instance. Inactive tabs retain their content, history, selection, scroll position and code output in memory. Closing a tab releases its cache entry and stops its Python jobs.

## React

Call `useDocument()` once in App. It returns `{ workspace, note, tab, actions, error }`. Wait for initialization, and show the empty state if the last tab closes.

| Field | Contract |
| --- | --- |
| workspace | `{ activeId, tabs, refresh }` with ordered tab metadata. The active ID can be null. |
| note | Active metadata with a stable UUID, name, path, revision, dirty, busy, error and refresh. Untitled, imported and recovered notes have a null path. |
| tab | Cached editor, edit queue, Python runner, selection and scroll position. Key DocumentEditor by note.id. Use editor.children for the initial Slate value on remount. |
| error | Visible synchronization or initialization failure. The main process uses native dialogs for file errors and prompts. |

- `actions.newDocument()` opens a blank tab. `actions.open()` uses the native picker. `actions.open(path)` opens a workspace file. Opening a file that already has a tab focuses its existing edits.
- `actions.select(id)` switches tabs. `actions.closeTab(id)` prompts only for that note. Closing the last tab leaves the workspace available for New or Open.
- `actions.save()` and `actions.saveAs()` capture the active ID before waiting for edits. A false result means the action did not finish cleanly. Never clear editor state on that basis.
- FileExplorer consumes activePath, dirtyPaths, workspace.refresh and onFileClick. The main process provides `window.api.workspace(choose)` and `readDirectory(absolutePath)`. The default folder is Documents/MDCodeNotes. Open Folder changes the root for this window. Native Open can select a note elsewhere.
- Cmd/Ctrl+N, O, S, Shift+S, W and Shift+W invoke New, Open, Save, Save As, Close Tab and Close Window. Ctrl+Tab and Ctrl+Shift+Tab cycle notes. Cmd/Ctrl+P opens the command palette.

## Synchronization and persistence

`public/workspace.js` owns the session map, active ID, path checks, and close coordination. `window.electronAPI.initialize` provides values for all open notes. Later `onDocument` events carry full values only for newly created tabs. Keep the editor across metadata changes. Subscribe once to `onCommand` and dispose both listeners when the hook unmounts.

The Slate onChange handler passes the ordered operations and current value to `tab.queue.edit(note.id, editor.operations, value)` synchronously. Selection-only changes stay local. Each queue sends its ID and base revision with each batch and waits for acknowledgement. A mismatch requests a validated snapshot via resync. A failed flush blocks the command and keeps the renderer copy for retry. Before window close or quit, flush all queues and call closeReady. The main process checks every dirty session and defers discards until all prompts succeed. Cancel retains the remaining drafts. Saves already completed stay on disk.

`src/services/schema.js` defines the shared model for both processes. Include this module with the Electron main files when packaging. Native JSON remains a nonempty array. Supported blocks are paragraph, heading1 through heading3, blockquote, code, bulleted-list and numbered-list. Lists contain list-item blocks. All other blocks and list items have text leaves with optional boolean bold, italic, strikethrough and code marks. Missing or null legacy paragraph types are accepted. Code language IDs are python, javascript, typescript, json, bash and plain. Missing language defaults to Python. Update schema tests and operation replay together with model changes.

Markdown and text remain UTF-8, retaining a BOM and the first newline convention on edits. Rich formatting requires a JSON copy. Other UTF-8 sources open as detached imports. Save As rejects destinations owned by other tabs. Writes stage a synced sibling file and check the current version of an associated file before replacement. An external change offers Save a Copy. Another process could still change the file between the check and replacement.

Each dirty note has an unencrypted `userData/draft-<uuid>.json` recovery snapshot. Legacy draft-v1.json and older localStorage content are supported. Snapshot writes start after 500 ms idle, after five seconds of continuous edits, on blur or on renderer loss. An abrupt exit can lose edits since the last completed snapshot. Restore opens each note as a dirty, detached copy. Clean tabs, undo history and Python output are session-only.

## Running code

The renderer calls `window.api.runPython(tabId, jobId, code)` and `cancelPython(tabId, jobId)`. The shared manager runs up to three independent python3 interpreters, passing source on stdin with a 15-second timeout and a 1 MiB buffer per output stream. Results belong to the originating cell. Closing a tab stops its interpreters. Only run trusted code. Python has the local account's permissions, shares the userData working directory and can spawn other processes.

## Verification

Run `npm ci` on a fresh checkout, then `npm test` for model, workspace, queue and React tests. Run `npm run test:desktop` to build the renderer and exercise two Electron processes with temporary profiles, files and scripted native dialogs. Install python3 for live execution checks. The desktop suite uses the production entry point and does not build an installer.
