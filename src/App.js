import React, { useState, useCallback } from 'react'
import { createEditor } from 'slate'
import { Slate, Editable, withReact } from 'slate-react'
import { Transforms } from 'slate'
import { useDocument } from './hooks/useDocument'

import { FileExplorer } from './fileexplorer.js';
import { CustomEditor, withCodeBlocks, CodeElement, DefaultElement, Leaf } from './editorChanges.js';
import { Toolbar } from './toolbar.js';

// A fresh Slate instance per document prevents selection, undo state and
// queued operations from crossing file boundaries.
function DocumentEditor({ id, initialValue, onEdit }) {
  const [editor] = useState(() => withCodeBlocks(withReact(createEditor())))

  const renderElement = useCallback(props => {
    switch (props.element.type) {
      case 'code':
        return <CodeElement {...props} />
      case 'heading1':
        return <h1 {...props.attributes}>{props.children}</h1>
      case 'heading2':
        return <h2 {...props.attributes}>{props.children}</h2>
      case 'heading3':
        return <h3 {...props.attributes}>{props.children}</h3>
      default:
        return <DefaultElement {...props} />
    }
  }, []);

  const renderLeaf = useCallback(props => {
    return <Leaf {...props} />
  }, []);

  return (
    <Slate editor={editor} initialValue={initialValue} onChange={value => {
      if (editor.operations.some(op => op.type !== 'set_selection')) onEdit(id, editor.operations, value)
    }}>
      <Toolbar editor={editor} />
      <Editable
        editor={editor}
        renderElement={renderElement}
        renderLeaf={renderLeaf}
        style={{
          padding: '15px',
          border: '1px solid #ccc',
          minHeight: '150px',
          margin: '10px',
          outline: 'none'
        }}
        onKeyDown={event => {
          if (event.shiftKey && event.key === 'Enter') {
            event.preventDefault();
            Transforms.insertNodes(editor, {
              type: 'paragraph',
              children: [{ text: '' }],
            });
          }

          if (!event.ctrlKey) return;

          switch (event.key) {
            case '`':
              event.preventDefault();
              CustomEditor.toggleCodeBlock(editor);
              break;
            case 'b':
              event.preventDefault();
              CustomEditor.toggleBoldMark(editor);
              break;
          }
        }}
      />
    </Slate>
  )
}

function App() {
  const { document: note, actions, error } = useDocument()
  if (!note?.value) return <div role="status">{error || 'Opening notes…'}</div>
  return (
    <div style={{ display: 'flex' }}>
      <FileExplorer activePath={note.path} refresh={note.refresh} onFileClick={actions.open} />
      <div style={{ flex: 1, minWidth: 0, padding: '20px', overflowWrap: 'anywhere' }}>
        {error && <div role="alert">{error}</div>}
        <DocumentEditor key={note.id} id={note.id} initialValue={note.value} onEdit={actions.edit} />
      </div>
    </div>
  )
}

export default App
