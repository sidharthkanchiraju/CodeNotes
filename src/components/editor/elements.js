// Element and leaf renderers for the note editor.

import React from 'react';
import { BLOCK } from './schema.js';
import { CodeBlock } from './CodeBlock.js';

/**
 * Renders every non-code block. App.js's renderElement sends unknown types
 * here, so lists and quotes work before App.js is updated.
 */
export function DefaultElement({ attributes, children, element }) {
  switch (element.type) {
    case BLOCK.HEADING_1:
      return <h1 {...attributes}>{children}</h1>;
    case BLOCK.HEADING_2:
      return <h2 {...attributes}>{children}</h2>;
    case BLOCK.HEADING_3:
      return <h3 {...attributes}>{children}</h3>;
    case BLOCK.QUOTE:
      return <blockquote {...attributes}>{children}</blockquote>;
    case BLOCK.BULLETED_LIST:
      return <ul {...attributes}>{children}</ul>;
    case BLOCK.NUMBERED_LIST:
      return <ol {...attributes}>{children}</ol>;
    case BLOCK.LIST_ITEM:
      return <li {...attributes}>{children}</li>;
    default:
      return <p {...attributes}>{children}</p>;
  }
}

/** Marks render as semantic elements; styling lives in editor.css. */
export function Leaf({ attributes, children, leaf }) {
  let content = children;
  if (leaf.code) content = <code className="mdn-inline-code">{content}</code>;
  if (leaf.bold) content = <strong>{content}</strong>;
  if (leaf.italic) content = <em>{content}</em>;
  if (leaf.strikethrough) content = <s>{content}</s>;
  return <span {...attributes}>{content}</span>;
}

/** Drop-in renderElement for <Editable>. */
export function renderElement(props) {
  if (props.element.type === BLOCK.CODE) return <CodeBlock {...props} />;
  return <DefaultElement {...props} />;
}

/** Drop-in renderLeaf for <Editable>. */
export function renderLeaf(props) {
  return <Leaf {...props} />;
}
