import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Node } from 'slate'
import { Slate, Editable, ReactEditor } from 'slate-react'
import { Files, FolderOpen, Save, SaveAll } from 'lucide-react'
import { useDocument } from './hooks/useDocument'
import { FileExplorer } from './fileexplorer'
import { Toolbar } from './toolbar'
import {
  AppShell, DocumentHeader, DocumentTitle, DocumentTabs, EditorCanvas, ThemeToggle,
  EmptyState, IconRail, IconButton, StatusBar, formatWordCount, CodeRunnerProvider,
  renderElement, renderLeaf, handleEditorKeyDown, restoreEditorSelection
} from './components'

function wordCount(editor) {
  let words = 0
  for (const [node] of Node.elements(editor)) {
    if (node.children[0]?.text !== undefined) words += (Node.string(node).match(/\S+/g) || []).length
  }
  return words
}

// Only one Slate DOM tree is mounted. The hook owns editor instances, queues,
// selections, scroll positions and Python output for the lifetime of each tab.
function DocumentEditor({ note, tab, actions, onWords }) {
  const { editor, queue, runner } = tab
  const container = useRef(null)
  const timer = useRef(null)
  useLayoutEffect(() => {
    const root = container.current
    const scroll = root.closest('.mdn-main__canvas')
    if (tab.selection) restoreEditorSelection(editor, tab.selection)
    scroll.scrollTop = tab.scroll
    onWords(wordCount(editor))
    return () => {
      clearTimeout(timer.current)
      tab.scroll = scroll.scrollTop
      // Slate throttles selectionchange. Capture the last DOM position even
      // when switching tabs immediately after moving the caret.
      const selection = window.getSelection()
      const range = selection && root.contains(selection.anchorNode) && root.contains(selection.focusNode)
        ? ReactEditor.toSlateRange(editor, selection, { exactMatch: false, suppressThrow: true }) : null
      tab.selection = range ?? editor.selection ?? tab.selection
    }
  }, [editor, tab, onWords])

  return (
    <CodeRunnerProvider runner={runner}>
      <Slate editor={editor} initialValue={editor.children} onChange={value => {
        if (editor.selection) tab.selection = editor.selection
        if (!editor.operations.some(op => op.type !== 'set_selection')) return
        queue.edit(note.id, editor.operations, value)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => onWords(wordCount(editor)), 200)
      }}>
        <Toolbar editor={editor} shortcuts={false} extraCommands={[
          { id: 'new', label: 'New note', group: 'File', shortcut: 'Mod+N', run: actions.newDocument },
          { id: 'open', label: 'Open note', group: 'File', shortcut: 'Mod+O', run: actions.open },
          { id: 'save', label: 'Save', group: 'File', shortcut: 'Mod+S', run: actions.save },
          { id: 'copy', label: 'Save As', group: 'File', shortcut: 'Mod+Shift+S', run: actions.saveAs },
          { id: 'close', label: 'Close tab', group: 'File', shortcut: 'Mod+W', run: () => actions.closeTab(note.id) }
        ]} />
        <EditorCanvas title={<DocumentTitle value={note.name.replace(/\.(json|txt|md|markdown)$/i, '')} />}>
          <div ref={container}>
            <Editable className="mdn-editor" aria-label="Note" placeholder="Start writing, or type three backticks and Enter for code"
              renderElement={renderElement} renderLeaf={renderLeaf} spellCheck
              onKeyDown={event => handleEditorKeyDown(editor, event)} />
          </div>
        </EditorCanvas>
      </Slate>
    </CodeRunnerProvider>
  )
}

export default function App() {
  const { workspace, note, tab, actions, error } = useDocument()
  const [words, setWords] = useState(0)
  const [sidebar, setSidebar] = useState(true)
  useEffect(() => {
    const cycle = event => {
      if (!event.ctrlKey || event.key !== 'Tab' || !workspace?.tabs.length) return
      event.preventDefault()
      const { tabs, activeId } = workspace
      const index = tabs.findIndex(t => t.id === activeId)
      actions.select(tabs[(index + (event.shiftKey ? -1 : 1) + tabs.length) % tabs.length].id)
    }
    window.addEventListener('keydown', cycle)
    return () => window.removeEventListener('keydown', cycle)
  }, [workspace, actions])
  if (!workspace) return <div role="status">{error || 'Opening notes…'}</div>
  const { tabs, activeId, refresh } = workspace
  const saveState = note?.error ? 'error' : note?.busy ? 'saving' : note?.dirty ? 'unsaved' : 'saved'
  const parts = note && (note.path || note.name).split(/[\\/]/).filter(Boolean).slice(-3)
  const open = async file => {
    if (await actions.open(file) && window.innerWidth <= 960) setSidebar(false)
  }

  return (
    <AppShell titleBarInset sidebarOpen={sidebar} onSidebarOpenChange={setSidebar}
      rail={<IconRail items={[{ id: 'files', label: 'Files', icon: Files }]} activeId={sidebar ? 'files' : null}
        onSelect={() => setSidebar(value => !value)} footer={<ThemeToggle />} />}
      sidebar={<FileExplorer activePath={note?.path} refresh={refresh}
        dirtyPaths={tabs.filter(t => t.dirty && t.path).map(t => t.path)} onFileClick={open} />}
      sidebarLabel="File explorer"
      tabs={<DocumentTabs tabs={tabs.map(t => ({ ...t, title: t.name }))} activeId={activeId}
        onNew={actions.newDocument} onSelect={actions.select} onClose={actions.closeTab} />}
      header={note && <DocumentHeader breadcrumbs={parts.map((label, i) => ({ id: String(i), label }))} actions={<>
        <IconButton icon={FolderOpen} label="Open note" shortcut="Mod+O" onClick={actions.open} />
        <IconButton icon={Save} label="Save" shortcut="Mod+S" disabled={note.busy} onClick={actions.save} />
        <IconButton icon={SaveAll} label="Save As" shortcut="Mod+Shift+S" disabled={note.busy} onClick={actions.saveAs} />
      </>} />}
      statusBar={<StatusBar items={note ? [formatWordCount(words)] : []}
        save={note && { state: saveState, message: note.error, onRetry: actions.save }} />}
    >
      {error && <div role="alert">{error}</div>}
      {tab ? <DocumentEditor key={activeId} note={note} tab={tab} actions={actions} onWords={setWords} /> :
        <EmptyState icon={Files} title="No note open" actions={[
          { id: 'new', label: 'New note', shortcut: 'Mod+N', primary: true, onClick: actions.newDocument },
          { id: 'open', label: 'Open note', shortcut: 'Mod+O', onClick: actions.open }
        ]} />}
    </AppShell>
  )
}
