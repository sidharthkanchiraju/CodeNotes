import React, { useState, useCallback, useEffect } from 'react'
import { createEditor } from 'slate'
import { Slate, Editable, withReact } from 'slate-react'
import { Editor, Transforms } from 'slate'

import { FileExplorer } from './fileexplorer.js';
import { CustomEditor, withCodeBlocks, CodeElement, DefaultElement, Leaf } from './editorChanges.js';
import { Toolbar } from './toolbar.js';

const initialValue = [
  {
    type: 'paragraph',
    children: [{ text: 'A line of text in a paragraph.' }]
  }
];

const App = () => {
  const [editor] = useState(() => withCodeBlocks(withReact(createEditor())));

  // Helper function to clear and reset editor
  const resetEditor = useCallback((content = initialValue) => {
    // Clear the editor
    Transforms.delete(editor, {
      at: {
        anchor: Editor.start(editor, []),
        focus: Editor.end(editor, []),
      },
    });

    // Set new content
    editor.children = content;
    editor.onChange();
    
    // Reset selection
    Transforms.select(editor, Editor.start(editor, []));

    // Reset history
    editor.history = { undos: [], redos: [] };
  }, [editor]);

  // Helper to load content into editor
  const loadContent = useCallback((content) => {
    try {
      // Try to parse as JSON (Slate format)
      const parsedContent = JSON.parse(content);
      const newValue = Array.isArray(parsedContent) 
        ? parsedContent 
        : [{ type: 'paragraph', children: [{ text: content }] }];
      
      resetEditor(newValue);
    } catch (e) {
      // Treat as plain text
      const newValue = [{
        type: 'paragraph',
        children: [{ text: content }],
      }];
      resetEditor(newValue);
    }
  }, [resetEditor]);

  // Handle new document
  useEffect(() => {
    window.electronAPI.onNewDocument(async () => {
      const savedStatus = await window.electronAPI.getSaved();
      
      if (!savedStatus.value) {
        const confirmDiscard = window.confirm(
          "You have unsaved changes. Do you want to discard them and create a new document?"
        );
        if (!confirmDiscard) return;
      }

      resetEditor();
      await window.electronAPI.setSaved(true);
    });
  }, [resetEditor]);

  // Handle save operations
  useEffect(() => {
    if (!window.electronAPI) return;

    window.electronAPI.onRequestSave(async () => {
      const content = JSON.stringify(editor.children);
      const result = await window.electronAPI.saveFile(content);
      
      if (result.success) {
        console.log('Saved to:', result.path);
      }
    });

    window.electronAPI.onRequestSaveAs(async () => {
      const content = JSON.stringify(editor.children);
      const result = await window.electronAPI.saveFileAs(content);
      
      if (result.success) {
        console.log('Saved to:', result.path);
      }
    });
  }, [editor]);

  // Handle file click from explorer
  const handleFileClick = useCallback(async (file) => {
    if (!file.content) return;

    // Check for unsaved changes
    const savedStatus = await window.electronAPI.getSaved();
    if (!savedStatus.value) {
      const confirmDiscard = window.confirm(
        "You have unsaved changes. Do you want to discard them and open this file?"
      );
      if (!confirmDiscard) return;
    }

    // Set current file path (this also sets saved = true)
    await window.electronAPI.setCurrentFilePath(file.path);
    
    // Load content
    loadContent(file.content);
  }, [loadContent]);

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
    <div style={{ display: 'flex' }}>
      <FileExplorer 
        initialPath={"/Users/sidharthkanchiraju/Documents/MDCodeNotes/"} 
        onFileClick={handleFileClick} 
      />
      <div style={{ flex: 1, padding: '20px' }}>
        <Slate 
          editor={editor} 
          initialValue={initialValue}
          onChange={value => {
            const isAstChange = editor.operations.some(
              op => op.type !== 'set_selection'
            );
            if (isAstChange) {
              // Save to localStorage for recovery
              const content = JSON.stringify(value);
              localStorage.setItem('content', content);

              // Mark as unsaved
              window.electronAPI.setSaved(false);
            }
          }}
        >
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
      </div>
    </div>
  );
};

export default App;