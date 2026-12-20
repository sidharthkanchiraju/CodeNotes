// The document model the editor understands.
//
// Elements without a `type` (older notes saved by toggleHeading) are treated
// as paragraphs, so existing files keep opening unchanged.

export const BLOCK = {
  PARAGRAPH: 'paragraph',
  HEADING_1: 'heading1',
  HEADING_2: 'heading2',
  HEADING_3: 'heading3',
  QUOTE: 'blockquote',
  BULLETED_LIST: 'bulleted-list',
  NUMBERED_LIST: 'numbered-list',
  LIST_ITEM: 'list-item',
  CODE: 'code',
};

export const LIST_TYPES = [BLOCK.BULLETED_LIST, BLOCK.NUMBERED_LIST];
export const HEADING_TYPES = [BLOCK.HEADING_1, BLOCK.HEADING_2, BLOCK.HEADING_3];

export const MARK = {
  BOLD: 'bold',
  ITALIC: 'italic',
  STRIKETHROUGH: 'strikethrough',
  CODE: 'code',
};

export const MARKS = Object.values(MARK);

export const DEFAULT_CODE_LANGUAGE = 'python';

export const getBlockType = (element) => (element && element.type) || BLOCK.PARAGRAPH;

/** An empty document: one paragraph. Use with Editable's placeholder prop. */
export const createEmptyDocument = () => [{ type: BLOCK.PARAGRAPH, children: [{ text: '' }] }];

export const createCodeBlock = (text = '', language = DEFAULT_CODE_LANGUAGE) => ({
  type: BLOCK.CODE,
  language,
  children: [{ text }],
});
