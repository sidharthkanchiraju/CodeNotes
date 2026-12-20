import React, { useLayoutEffect, useState } from 'react'
import { createEditor } from 'slate'
import { Slate, Editable, withReact } from 'slate-react'
import { Files, FolderOpen, Save, SaveAll } from 'lucide-react'
import { useDocument } from './hooks/useDocument'
import { FileExplorer } from './fileexplorer'
import { withCodeBlocks, renderElement, renderLeaf, handleEditorKeyDown } from './editorChanges'
import { Toolbar } from './toolbar'
import {
  AppShell, DocumentHeader, DocumentTabs, DocumentTitle, EditorCanvas,
  IconButton, IconRail, StatusBar, ThemeToggle
} from './components'

// A fresh Slate instance per document prevents selection, undo state and
// queued operations from crossing file boundaries. Save As keeps the same id.
function DocumentEditor({ note, actions, commands }) {
  const [editor] = useState(() => withCodeBlocks(withReact(createEditor())))
  useLayoutEffect(() => {
    // Save As can change the format without replacing this editor or its history.
    editor.literalText = /\.(md|markdown|txt)$/i.test(note.path || '')
  }, [editor, note.path])
  return (
    <Slate editor={editor} initialValue={note.value} onChange={value => {
      if (editor.operations.some(op => op.type !== 'set_selection')) {
        actions.edit(note.id, editor.operations, value)
      }
    }}>
      <Toolbar editor={editor} shortcuts={false} extraCommands={commands} />
      <EditorCanvas title={<DocumentTitle value={note.name} />}>
        <Editable
          className="mdn-editor"
          aria-label="Note"
          placeholder="Start writing…"
          renderElement={renderElement}
          renderLeaf={renderLeaf}
          spellCheck
          onKeyDown={event => handleEditorKeyDown(editor, event)}
        />
      </EditorCanvas>
    </Slate>
  )
}

function App() {
  const { document: note, actions, error } = useDocument()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  if (!note?.value) return <div role="status">{error || 'Opening notes…'}</div>
  const commands = [
    { id: 'file.new', label: 'New note', shortcut: 'Mod+N', run: actions.newDocument },
    { id: 'file.open', label: 'Open note', shortcut: 'Mod+O', run: actions.open, icon: FolderOpen },
    { id: 'file.save', label: 'Save', shortcut: 'Mod+S', run: actions.save, icon: Save },
    { id: 'file.saveAs', label: 'Save As', shortcut: 'Mod+Shift+S', run: actions.saveAs, icon: SaveAll }
  ].map(command => ({ ...command, group: 'File', disabled: note.busy }))

  return (
    <AppShell
      sidebarOpen={sidebarOpen}
      onSidebarOpenChange={setSidebarOpen}
      rail={<IconRail items={[{ id: 'files', label: 'Files', icon: Files }]}
        activeId={sidebarOpen ? 'files' : null} onSelect={() => setSidebarOpen(open => !open)}
        footer={<ThemeToggle />} />}
      sidebarLabel="File explorer"
      sidebar={<FileExplorer activePath={note.path} dirty={note.dirty}
        refresh={note.refresh} onFileClick={actions.open} />}
      tabs={<DocumentTabs tabs={[{ id: note.id, title: note.name, dirty: note.dirty }]}
        activeId={note.id} onNew={actions.newDocument} />}
      header={<DocumentHeader
        breadcrumbs={(note.path || note.name || 'Untitled').split(/[\\/]/).filter(Boolean)
          .slice(-2).map(label => ({ label }))}
        actions={commands.filter(command => command.icon).map(({ id, icon, label, shortcut, run, disabled }) =>
          <IconButton key={id} icon={icon} label={label} shortcut={shortcut} onClick={run} disabled={disabled} />
        )} />}
      statusBar={<StatusBar save={{ state: error ? 'error' : note.dirty ? 'unsaved' : 'saved', message: error }} />}
    >
      {error && <div role="alert">{error}</div>}
      <DocumentEditor key={note.id} note={note} actions={actions} commands={commands} />
    </AppShell>
  )
}

export default App
