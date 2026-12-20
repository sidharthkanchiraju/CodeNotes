import schema from '../../services/schema'

export const { LANGUAGES } = schema

const ALIASES = {
  py: 'python',
  python3: 'python',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  node: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  text: 'plain',
  txt: 'plain',
  plaintext: 'plain',
};

/** Map a language name or alias to one of LANGUAGES. Older notes have no language: they were Python. Unknown names become plain text. */
export function normalizeLanguage(language) {
  if (!language) return schema.DEFAULT_CODE_LANGUAGE;
  const id = String(language).trim().toLowerCase();
  if (LANGUAGES.some((l) => l.id === id)) return id;
  if (Object.prototype.hasOwnProperty.call(ALIASES, id)) return ALIASES[id];
  return 'plain';
}

export function getLanguageLabel(language) {
  const id = normalizeLanguage(language);
  const found = LANGUAGES.find((l) => l.id === id);
  return found ? found.label : 'Plain text';
}
