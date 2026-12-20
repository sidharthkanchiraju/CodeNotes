// File validation, recovery, and Slate use the same native note format.
import schema from '../../services/schema'

export const { BLOCK, LIST_TYPES, HEADING_TYPES, MARK, MARKS, DEFAULT_CODE_LANGUAGE, getBlockType } = schema

export const createEmptyDocument = () => [schema.paragraph('')]

export const createCodeBlock = (text = '', language = DEFAULT_CODE_LANGUAGE) => ({
  type: BLOCK.CODE,
  language,
  children: [{ text }],
});
