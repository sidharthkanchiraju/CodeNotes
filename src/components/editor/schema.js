import { BLOCK, DEFAULT_CODE_LANGUAGE, paragraph } from '../../services/schema'
export { BLOCK, MARK, MARKS, LIST_TYPES, HEADING_TYPES, DEFAULT_CODE_LANGUAGE, getBlockType } from '../../services/schema'

export const createEmptyDocument = () => [paragraph('')]
export const createCodeBlock = (text = '', language = DEFAULT_CODE_LANGUAGE) => ({
  type: BLOCK.CODE,
  language,
  children: [{ text }],
})
