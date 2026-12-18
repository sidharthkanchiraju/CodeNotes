// Editor plugins, commands and renderers.
//
// The original exports (CustomEditor, withCodeBlocks, CodeElement,
// DefaultElement, Leaf) keep their names and signatures. The implementations
// now live in src/components/editor/.

import { Editor } from 'slate';
import { withHistory, EditorHistory } from './components/editor/history.js';
import { withEditorBehaviors } from './components/editor/behaviors.js';
import * as commands from './components/editor/commands.js';
import { BLOCK, MARK } from './components/editor/schema.js';
import { CodeBlock } from './components/editor/CodeBlock.js';
import { DefaultElement, Leaf, renderElement, renderLeaf } from './components/editor/elements.js';
import { handleEditorKeyDown, SHORTCUTS } from './components/editor/keyboard.js';
import { CodeRunnerProvider, legacyPythonRunner } from './components/editor/CodeRunner.js';

const CustomEditor = {
  // Original API
  isBoldMarkActive: (editor) => commands.isMarkActive(editor, MARK.BOLD),
  isItalicMarkActive: (editor) => commands.isMarkActive(editor, MARK.ITALIC),
  isStrikethroughMarkActive: (editor) => commands.isMarkActive(editor, MARK.STRIKETHROUGH),
  isCodeBlockActive: (editor) => commands.isCodeBlockActive(editor),
  isHeadingActive: (editor, level) => commands.isHeadingActive(editor, level),
  toggleHeading: (editor, level) => commands.toggleHeading(editor, level),
  toggleBoldMark: (editor) => commands.toggleMark(editor, MARK.BOLD),
  toggleItalicMark: (editor) => commands.toggleMark(editor, MARK.ITALIC),
  toggleStrikethroughMark: (editor) => commands.toggleMark(editor, MARK.STRIKETHROUGH),
  toggleCodeBlock: (editor) => commands.toggleCodeBlock(editor),

  // Additions
  isInlineCodeActive: (editor) => commands.isMarkActive(editor, MARK.CODE),
  toggleInlineCode: (editor) => commands.toggleMark(editor, MARK.CODE),
  isMarkActive: commands.isMarkActive,
  toggleMark: commands.toggleMark,
  isBlockActive: commands.isBlockActive,
  toggleBlock: commands.toggleBlock,
  setBlockType: commands.setBlockType,
  getActiveBlockType: commands.getActiveBlockType,
  toggleList: commands.toggleList,
  insertCodeBlock: commands.insertCodeBlock,
  isInCodeBlock: commands.isInCodeBlock,
  canUndo: EditorHistory.canUndo,
  canRedo: EditorHistory.canRedo,
  undo: (editor) => editor.undo && editor.undo(),
  redo: (editor) => editor.redo && editor.redo(),
  clearHistory: EditorHistory.clear,
  wordCount: (editor) => {
    const text = Editor.string(editor, []);
    const words = text.trim().match(/\S+/g);
    return words ? words.length : 0;
  },
};

/** Adds undo/redo, code block editing and markdown shortcuts. */
const withCodeBlocks = (editor) => withEditorBehaviors(withHistory(editor));

/** The code block cell. Same props as before ({ attributes, children, element }). */
const CodeElement = CodeBlock;

export {
  CustomEditor,
  withCodeBlocks,
  CodeElement,
  DefaultElement,
  Leaf,
  // New for integration (see FRONTEND_INTEGRATION.md)
  renderElement,
  renderLeaf,
  handleEditorKeyDown,
  SHORTCUTS,
  BLOCK,
  MARK,
  CodeRunnerProvider,
  legacyPythonRunner,
};
