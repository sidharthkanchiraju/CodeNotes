// Development reference: the full workspace assembled from the components
// with sample data. The app does not render this. It shows Codex how the
// pieces connect (see FRONTEND_INTEGRATION.md) and is used to check the
// design in a browser. Nothing here touches the filesystem or runs code.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createEditor, Editor } from 'slate';
import { Editable, ReactEditor, Slate, withReact } from 'slate-react';
import { ChevronsDownUp, Files } from 'lucide-react';
import { AppShell } from './AppShell.js';
import { IconRail } from './IconRail.js';
import { SidebarPanel } from './SidebarPanel.js';
import { FileTree } from './FileTree.js';
import { DocumentTabs } from './DocumentTabs.js';
import { DocumentHeader, DocumentTitle, EditorCanvas } from './DocumentHeader.js';
import { StatusBar, formatWordCount } from './StatusBar.js';
import { EmptyState } from './EmptyState.js';
import { ThemeToggle } from './ThemeToggle.js';
import { withHistory } from './editor/history.js';
import { withEditorBehaviors } from './editor/behaviors.js';
import { renderElement, renderLeaf } from './editor/elements.js';
import { handleEditorKeyDown } from './editor/keyboard.js';
import { CodeRunnerProvider } from './editor/CodeRunner.js';
import { FloatingToolbar } from './editor/FloatingToolbar.js';
import { EditorCommandPalette } from './editor/EditorCommands.js';

const ROOT = '/Notes';

export const SAMPLE_TREE = [
  {
    id: `${ROOT}/Experiments`,
    name: 'Experiments',
    type: 'folder',
    children: [
      { id: `${ROOT}/Experiments/Fibonacci experiments.json`, name: 'Fibonacci experiments.json', type: 'file' },
      { id: `${ROOT}/Experiments/Sorting benchmarks.json`, name: 'Sorting benchmarks.json', type: 'file' },
      {
        id: `${ROOT}/Experiments/Archive`,
        name: 'Archive',
        type: 'folder',
        children: [{ id: `${ROOT}/Experiments/Archive/2024 notes.md`, name: '2024 notes.md', type: 'file' }],
      },
    ],
  },
  {
    id: `${ROOT}/Projects`,
    name: 'Projects',
    type: 'folder',
    children: [{ id: `${ROOT}/Projects/Parser rewrite.json`, name: 'Parser rewrite.json', type: 'file' }],
  },
  { id: `${ROOT}/Inbox.md`, name: 'Inbox.md', type: 'file' },
  { id: `${ROOT}/Reading list.json`, name: 'Reading list.json', type: 'file' },
];

export const SAMPLE_DOCUMENT = [
  {
    type: 'paragraph',
    children: [
      { text: 'Comparing a naive recursive implementation with an iterative one before I move the helper into ' },
      { text: 'utils/math.py', code: true },
      { text: '. The ' },
      { text: 'memoized version', italic: true },
      { text: ' stays fast past n = 300, but the loop below is easier to read and needs no cache.' },
    ],
  },
  { type: 'heading2', children: [{ text: 'Iterative version' }] },
  {
    type: 'code',
    language: 'python',
    children: [
      {
        text: 'def fib(n: int) -> int:\n    """Return the nth Fibonacci number."""\n    if n < 0:\n        raise ValueError("n must be non-negative")\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n\nprint([fib(i) for i in range(10)])',
      },
    ],
  },
  {
    type: 'code',
    language: 'python',
    children: [{ text: 'print(fib(-1))  # raises ValueError' }],
  },
  {
    type: 'blockquote',
    children: [{ text: 'Naive recursion is O(2ⁿ). Anything above n = 35 takes seconds, so the recursive version stays out of the benchmark.' }],
  },
  { type: 'heading2', children: [{ text: 'Edge cases' }] },
  {
    type: 'bulleted-list',
    children: [
      { type: 'list-item', children: [{ text: 'Negative input raises ' }, { text: 'ValueError', code: true }, { text: ' instead of returning 0.' }] },
      { type: 'list-item', children: [{ text: 'fib(0)', code: true }, { text: ' returns 0 and ' }, { text: 'fib(1)', code: true }, { text: ' returns 1.' }] },
      { type: 'list-item', children: [{ text: 'A very long identifier such as ' }, { text: 'this_is_an_extremely_long_identifier_that_used_to_push_the_page_wider_than_the_window_and_hide_the_sidebar', code: true }, { text: ' now wraps.' }] },
    ],
  },
  { type: 'heading3', children: [{ text: 'Next' }] },
  {
    type: 'numbered-list',
    children: [
      { type: 'list-item', children: [{ text: 'Move ' }, { text: 'fib', code: true }, { text: ' into ' }, { text: 'utils/math.py', code: true }, { text: '.' }] },
      { type: 'list-item', children: [{ text: 'Add a benchmark cell for n = 10, 100 and 1,000.' }] },
    ],
  },
];

/**
 * Stand-in runner for this preview only: returns fixed output and never
 * executes anything. The real app uses legacyPythonRunner or Codex's runner.
 */
const previewRunner = {
  canCancel: false,
  supports: (language) => language === 'python',
  run: (code) =>
    new Promise((resolve) => {
      setTimeout(() => {
        if (code.includes('fib(-1)')) {
          resolve({
            status: 'error',
            exitCode: 1,
            stdout: '',
            stderr: 'Traceback (most recent call last):\n  File "script.py", line 1, in <module>\nValueError: n must be non-negative\n',
            durationMs: 41,
          });
        } else {
          resolve({ status: 'success', stdout: '[0, 1, 1, 2, 3, 5, 8, 13, 21, 34]\n', stderr: '', durationMs: 38 });
        }
      }, 700);
    }),
};

const findItem = (items, id) => {
  for (const item of items) {
    if (item.id === id) return item;
    if (item.children) {
      const found = findItem(item.children, id);
      if (found) return found;
    }
  }
  return null;
};

const stripExt = (name) => name.replace(/\.[^.]+$/, '');

const EMPTY_NOTE = [{ type: 'paragraph', children: [{ text: '' }] }];

/** One editor per open note, as the app will need for tabs. */
const countWords = (editor) => (Editor.string(editor, []).trim().match(/\S+/g) || []).length;

function NoteEditor({ initialValue, title, onRename, onDirty, onWords }) {
  const [editor] = useState(() => withEditorBehaviors(withHistory(withReact(createEditor()))));
  // Count once on open; onChange keeps it current after that.
  useEffect(() => onWords(countWords(editor)), [editor, onWords]);
  return (
    <Slate
      editor={editor}
      initialValue={initialValue}
      onChange={() => {
        if (editor.operations.some((op) => op.type !== 'set_selection')) onDirty();
        onWords(countWords(editor));
      }}
    >
      <FloatingToolbar />
      <EditorCommandPalette editor={editor} />
      <EditorCanvas
        title={<DocumentTitle value={title} onRename={onRename} onEnter={() => ReactEditor.focus(editor)} />}
      >
        <Editable
          className="mdn-editor"
          aria-label="Note"
          placeholder="Start writing, or type ``` and Enter for a code block"
          renderElement={renderElement}
          renderLeaf={renderLeaf}
          spellCheck
          onKeyDown={(event) => handleEditorKeyDown(editor, event)}
        />
      </EditorCanvas>
    </Slate>
  );
}

export function WorkspacePreview({ initialDocument = SAMPLE_DOCUMENT, runner = previewRunner }) {
  const [panel, setPanel] = useState('files');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [expanded, setExpanded] = useState(() => new Set([`${ROOT}/Experiments`]));
  const firstNote = `${ROOT}/Experiments/Fibonacci experiments.json`;
  const [openIds, setOpenIds] = useState([firstNote, `${ROOT}/Inbox.md`]);
  const [activeId, setActiveId] = useState(firstNote);
  const [dirty, setDirty] = useState(false);
  const [words, setWords] = useState(0);
  const [titles, setTitles] = useState({});
  const titleOf = (id) => {
    const item = findItem(SAMPLE_TREE, id);
    return titles[id] || (item ? stripExt(item.name) : id);
  };

  const tabs = useMemo(
    () =>
      openIds.map((id) => ({ id, title: titleOf(id), dirty: id === activeId && dirty })),
    [openIds, activeId, dirty, titles]
  );

  const breadcrumbs = activeId
    ? activeId
        .slice(ROOT.length + 1)
        .split('/')
        .map((part, i, parts) => ({ id: parts.slice(0, i + 1).join('/'), label: i === parts.length - 1 ? titleOf(activeId) : part }))
    : [];

  const openNote = useCallback((item) => {
    setOpenIds((ids) => (ids.includes(item.id) ? ids : [...ids, item.id]));
    setActiveId(item.id);
    setDirty(false);
  }, []);

  const closeTab = (id) => {
    const next = openIds.filter((x) => x !== id);
    setOpenIds(next);
    if (id === activeId) setActiveId(next[next.length - 1] || null);
  };

  const sidebar =
    panel === 'files' ? (
      <SidebarPanel
        title="MDCodeNotes"
        actions={[
          { id: 'collapse', label: 'Collapse all folders', icon: ChevronsDownUp, onClick: () => setExpanded(new Set()) },
        ]}
      >
        <FileTree
          items={SAMPLE_TREE}
          activeId={activeId}
          dirtyIds={dirty && activeId ? [activeId] : []}
          expandedIds={expanded}
          onExpandedChange={setExpanded}
          onOpen={openNote}
        />
      </SidebarPanel>
    ) : null;

  return (
    <CodeRunnerProvider runner={runner}>
      <AppShell
        sidebarOpen={sidebarOpen && !!sidebar}
        onSidebarOpenChange={setSidebarOpen}
        rail={
          <IconRail
            items={[{ id: 'files', label: 'Files', icon: Files }]}
            activeId={sidebarOpen ? panel : null}
            onSelect={(id) => {
              if (id === panel && sidebarOpen) setSidebarOpen(false);
              else {
                setPanel(id);
                setSidebarOpen(true);
              }
            }}
            footer={<ThemeToggle />}
          />
        }
        sidebar={sidebar}
        sidebarLabel="File explorer"
        tabs={<DocumentTabs tabs={tabs} activeId={activeId} onSelect={setActiveId} onClose={closeTab} />}
        header={activeId ? <DocumentHeader breadcrumbs={breadcrumbs} /> : null}
        statusBar={
          <StatusBar
            save={activeId ? { state: dirty ? 'unsaved' : 'saved' } : null}
            items={activeId ? [formatWordCount(words)] : []}
          />
        }
      >
        {activeId ? (
          <NoteEditor
            key={activeId}
            initialValue={activeId === firstNote ? initialDocument : EMPTY_NOTE}
            title={titleOf(activeId)}
            onRename={(next) => setTitles((t) => ({ ...t, [activeId]: next }))}
            onDirty={() => setDirty(true)}
            onWords={setWords}
          />
        ) : (
          <EmptyState
            icon={Files}
            title="No note open"
            description="Create a note, or pick one from the file explorer."
            actions={[{ id: 'new', label: 'New note', shortcut: 'Mod+N', onClick: () => setActiveId(firstNote) }]}
          />
        )}
      </AppShell>
    </CodeRunnerProvider>
  );
}

