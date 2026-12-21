# Frontend QA report

Branch `feature/frontend-polish`, from `integration/editor-core` at `e21b224`. Tested on macOS with the real Electron app: a production build, a hidden window, a disposable profile and no network. No personal notes were opened, and the system clipboard was not used.

**Result:** 38 bugs fixed, each covered by an automated test. All suites pass (see [Test results](#test-results)). Nothing outside the frontend files was changed. Seven requests for Codex are listed below; the first two affect users the most.

## Requests for Codex

These need files the frontend does not own.

| # | Request | Why |
|---|---|---|
| 1 | **Give the user a way out when a change cannot reach the main process.** `useDocument.call` stops when `queue.flush()` fails, so New, Open, Save and closing the window all do nothing. The main process never received the change, so `getSaved` still answers `true`. | The known cause, an invalid paste, is fixed here. A full disk or any future invalid edit would still trap the user in the note. Suggested: after a failed flush, offer "Discard this change", "Copy the note's text" and "Close anyway". |
| 2 | **Edit menu.** Replace `role: 'undo'` and `role: 'redo'` with items that send IPC to the renderer (`editor.undo()`, `editor.redo()`). Add `{ role: 'selectAll' }`. | Redo in the menu does nothing. Undo now works after typing, but not after a command such as Heading 1, because Chromium only reports it while its own undo stack has an entry. Without `selectAll`, Cmd+A does nothing in the palette's search field. When this lands, remove `useNativeHistory` from `src/toolbar.js`. |
| 3 | **View and Window menus**, at least `zoomIn`, `zoomOut`, `resetZoom`, `togglefullscreen`, `minimize`. | Text cannot be enlarged at all today, which is an accessibility gap. |
| 4 | **Window options:** `minWidth: 480`, `minHeight: 360`, `backgroundColor` (`#1e1e1e` dark, `#ffffff` light). | The layout works down to 360 px. The background colour prevents a white flash at launch in the dark theme. |
| 5 | **Pass more state to the status bar** in App.js: `state: note.busy ? 'saving' : …`, and `items={[formatWordCount(CustomEditor.wordCount(editor))]}` if wanted. | The "Saving…" state exists but is never shown. "Couldn't save" is shown for every kind of error. |
| 6 | **Explorer:** leave out names that start with a dot. Show a short message instead of the raw `EACCES … scandir '/full/path'`. | `.keep` and `.DS_Store` appear as notes. |
| 7 | **Run the new Electron checks in `test:desktop`:** `npm run build && node qa/desktop.cjs && node src/components/frontend.desktop.cjs`. | `package.json` is outside the frontend's files, so they are a separate command for now. |

Still open from phase 1: a rename IPC (`DocumentTitle onRename`), several open notes in the tabs, and a cancellable runner with exit codes. See `FRONTEND_INTEGRATION.md`, sections 2.4, 2.5 and 7.

## Bugs fixed

"Unit" is a Jest test in `src/components/`. "Electron" is a check in `src/components/frontend.desktop.cjs`.

### Data safety

| Bug | Fix | Test |
|---|---|---|
| Pasting from another Slate-based app could insert a block type the schema rejects. The note could not be saved, and no other note could be opened. | Every pasted fragment is rebuilt from known blocks and marks. Unknown content keeps its text. | Unit, Electron |
| Delete before or after a code cell, and Backspace after one, merged text into or out of the code. | Text never crosses the edge of a code cell. An empty line beside it is still removed. | Unit |
| Shift+Enter split code cells, headings and quotes in two. | It adds a line inside the block. In `.md` and `.txt` files it starts a new line of the file. | Unit |

### Selection and formatting

| Bug | Fix | Test |
|---|---|---|
| Shift+Down and then a command also changed the block below, which the selection only touches. | Commands ignore a last block that has no selected characters. | Unit |
| List or heading on several selected lines of code changed only the caret's line. | It applies to every selected line. | Unit |
| The code block command on a selection that included code split it up. | The selection becomes one code cell. | Unit |
| Bold (and the other marks) toggled the wrong way when the selection started at the edge of bold text or was partly bold. | The state comes from all selected characters. Partly bold text becomes bold first. | Unit |
| Cmd+A did nothing. | It selects the code when the caret is in a cell, then the whole note on the second press. | Unit, Electron |
| Palette commands did nothing in a note that had not been clicked. | They start at the beginning of the note. | Unit |
| Edit > Undo in the menu did nothing. | Works after typing. See request 2 for the rest. | Unit, Electron |

### Copy and paste

| Bug | Fix | Test |
|---|---|---|
| Copying across a code cell also copied "Run", every language name, the line numbers, and the code twice. | Text and HTML are written from the document. | Unit, Electron |
| Pasted lists and code lost their type. | Blocks keep their type. In a list they become items. | Unit |
| Several lines pasted into a heading all became headings. | Only the first line joins the heading. | Unit |
| Pasting a space or backtick could trigger a Markdown shortcut. | Shortcuts react to typing only. | Unit |
| A failed Copy in a code cell looked the same as no click. | The button shows and announces the failure. | Unit |

### Code cells

| Bug | Fix | Test |
|---|---|---|
| Text typed with an input method (Japanese, Chinese, accents) was invisible until committed. | The cell shows its plain text while composing. | Unit, Electron |
| Input-method keys could trigger editor shortcuts and run palette commands. | Both ignore keys during composition. | Unit |
| Shift+Tab on an empty first line outdented the second line. | Only the caret's line changes. | Unit |
| Tab over several lines added trailing spaces to blank ones. | Blank lines stay blank. | Unit |
| Cmd+Backspace left one character of the line. | It deletes to the start of the line. | Unit, Electron |
| Enter indented after any colon, even in plain text or comments. | Only after a Python block header or an open bracket. | Unit |
| A wide gap separated the language from its arrow. | The label fits its text. | Electron |
| High contrast mode painted the code twice. | One layer is hidden. | Electron |
| Long output could not be scrolled with the keyboard. | It takes focus when it scrolls. | Unit |

### Focus, toolbar and layout

| Bug | Fix | Test |
|---|---|---|
| Saving with the keyboard dropped focus to the page. | Focus returns to Save. | Electron |
| Clicking the empty page below a short note did nothing. | The editor fills the page. | Electron |
| For a long selection the toolbar was off-screen. After scrolling it floated over the header. | It stays in the visible part of the note, and hides when the selection is out of view. | Unit, Electron |
| A note opened at the previous note's scroll position. | It opens at the top. | Unit, Electron |
| In every window of 960 px or less, the sidebar opened on top of the note. | It closes by itself and returns when there is room. Escape, or choosing a note, closes it. | Unit, Electron |
| Hiding the sidebar collapsed every folder. | It keeps its state. | Unit |
| Twelve folders deep, names were 36 px wide. | At least 112 px. The tree scrolls sideways. | Electron |
| Long file names were cut off in the title. | The title wraps. It is now a heading, not a read-only text field. | Unit, Electron |
| The tab did not show unsaved changes. | It has the same dot as the Explorer. | Unit |
| The "Hide sidebar" tooltip was cut off by 30 px. | It opens from the button's left edge. | Electron |
| The page moved 5 px sideways when a scrollbar appeared. | Space for it is reserved. | Electron |
| Each line of a quote looked like a separate quote. | Neighbouring lines share one bar. | Electron |
| Loading and empty folders looked the same: nothing. | A spinner, or "Empty". | Unit |
| Pressing one letter repeatedly in the tree got stuck on the first match. | It steps through the matches. | Unit |

Small improvements without a bug behind them: styled launch and error messages, an announced result count in the palette, and clearer disabled buttons.

## Accessibility

- **Contrast.** Every visible text and icon was measured on the rendered page in both themes, with the toolbar, palette and code output open. The lowest text ratio is 4.76:1 in dark and 4.56:1 in light (the target is 4.5:1). Icons are all at least 3:1. This was already true before this branch, and is now an automated check.
- **Keyboard.** The tab order follows the layout. The tree, tabs, toolbar and palette use arrow keys. All 16 controls in the tab order show their focus in both themes. Focus is not lost after Save, after closing the sidebar or after the palette.
- **Screen readers.** Roles, names and live messages were checked in the page's markup. **VoiceOver itself was not run**, so spoken output still needs a person.

## Performance

Time per typed key, in a profiling build. "Total" includes layout and painting. 16.7 ms is one frame at 60 Hz.

| Situation | Script before | Script after | Total before | Total after |
|---|---|---|---|---|
| Small note | 2.1 ms | 1.9 ms | 3.2 ms | 3.1 ms |
| Small note, 2,000 files in the Explorer | 10.4 ms | 3.1 ms | 12.9 ms | 5.7 ms |
| 5,000-line code cell | 58.3 ms | 10.8 ms | 136.0 ms | 32.7 ms |
| 100 code cells, typing in one | 7.1 ms | 5.4 ms | 27.5 ms | 13.5 ms |
| 100 code cells, typing in text | 5.6 ms | 5.5 ms | 19.0 ms | 12.7 ms |
| 2,000 blocks | 6.9 ms | 6.8 ms | 11.6 ms | 11.4 ms |
| 8,000 blocks | about 18 ms | about 17 ms | about 35 ms | about 34 ms |
| 8,000 blocks selected, Shift+Left | 118.5 ms | 16.4 ms | 161.4 ms | 71.9 ms |
| Paste of 1,000 lines (once) | about 400 ms | about 200 ms | about 430 ms | about 230 ms |

The 8,000-block row comes from alternating runs of both builds, because single runs differed by up to 15%.

What was slow, and what changed:
- **Every row of the Explorer rendered on each key press.** Rows are now memoized.
- **The whole code cell was highlighted and rendered on each key press.** Now only the changed lines are, and lines outside the window are not painted.
- **The hidden toolbar walked the whole selection on each change.** It now reads the state only while it is visible, and stops early.
- **Not fixed: very long notes.** Above roughly 4,000 blocks, the time goes to slate-react building every block again. The fix is to render only visible blocks, which needs a newer Slate or a custom `<Editable>`.

The bundle grew by 4.1 kB (gzip).

## Checked and already correct

Moving the caret between all block types with arrow keys, Cmd and Option. Undo and redo, one step per action. Typing Markdown shortcuts. Leaving code with Cmd+Enter or ArrowDown. Tab on a code cell's own controls. No scroll jumps in long code. Line numbers aligned with the text. No sideways page overflow at 1200, 960, 640, 480 and 360 px. A 100,000-character paragraph.

## Test results

| Command | Result |
|---|---|
| `npm test` | Pass: 31 Node tests, 73 React tests |
| `npm run test:desktop` | Pass: 42 checks |
| `node src/components/frontend.desktop.cjs` (after a build) | Pass: 21 checks |

New test files:
- `src/components/editor/editing.test.js`: editing, clipboard and keyboard.
- `src/components/editor/rendering.test.js`: highlighting and toolbar position.
- `src/components/editor/fuzz.test.js`: 12 random sessions of 150 steps. After each step the note must be valid, the main process must reach the same value from the operations alone, and undo must lead back to the start.
- `src/components/workspace.test.js`: the workspace in jsdom.
- `src/components/frontend.desktop.cjs`: 21 checks in Electron.

**Proof that the tests catch the bugs:** they were also run on the original code at `e21b224`. There, 42 of the 47 unit tests, all 12 random sessions and 19 of the 21 Electron checks fail. The rest guard behaviour that was already correct.

## Remaining limitations

- Tested on macOS only. Windows and Linux shortcuts are covered by unit tests, not by running the app there.
- Not tested: VoiceOver, a real Japanese or Chinese keyboard (composition was simulated through Chromium), a packaged installer, and dragging text.
- Lists have one level. Pasted nested lists are flattened.
- Pasting rich content from a web page or Word inserts plain text, as before.
- In a `.md` note, pasted lists and headings become plain lines without Markdown markers.
- At 360 px the toolbar wraps onto two rows.
