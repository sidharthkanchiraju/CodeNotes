// A small, dependency-free syntax highlighter for code blocks.
//
// Code is read one line at a time. The only thing a line needs from the lines
// above is which string or comment is still open, so after an edit every line
// whose text and starting state are unchanged keeps its old result. Token
// types map to the --syntax-* colors in tokens.css.

import { normalizeLanguage } from './languages.js';

const words = (list) => new Set(list.split(/\s+/).filter(Boolean));

const PY_KEYWORDS = words(`
  False None True and as assert async await break class continue def del elif else except finally
  for from global if import in is lambda nonlocal not or pass raise return try while with yield match case
`);
const PY_BUILTINS = words(`
  abs all any ascii bin bool breakpoint bytearray bytes callable chr classmethod compile complex delattr
  dict dir divmod enumerate eval exec filter float format frozenset getattr globals hasattr hash help hex id
  input int isinstance issubclass iter len list locals map max memoryview min next object oct open ord pow
  print property range repr reversed round set setattr slice sorted staticmethod str sum super tuple type
  vars zip __import__ self cls Exception ValueError TypeError KeyError IndexError RuntimeError
  StopIteration AttributeError ImportError NotImplementedError ZeroDivisionError OSError
`);

const JS_KEYWORDS = words(`
  async await break case catch class const continue debugger default delete do else export extends false
  finally for from function if import in instanceof let new null of return static super switch this throw
  true try typeof undefined var void while with yield as interface type enum implements private protected
  public readonly declare namespace abstract keyof satisfies
`);
const JS_BUILTINS = words(`
  console window document globalThis process require module exports Math JSON Promise Array Object String
  Number Boolean Symbol Map Set WeakMap WeakSet Date RegExp Error TypeError parseInt parseFloat setTimeout
  clearTimeout setInterval clearInterval fetch any unknown never string number boolean void
`);

const SH_KEYWORDS = words(`
  if then else elif fi for while until do done case esac in function select return break continue local
  export readonly declare unset shift source alias
`);
const SH_BUILTINS = words(`
  echo printf cd ls pwd cat grep sed awk find xargs mkdir rm cp mv touch chmod chown curl wget git npm npx
  node python python3 pip pip3 sudo exit test true false read set eval exec kill ps head tail sort uniq wc tee
`);

// Each rule: [type, sticky regex]. Order matters: the first match wins.
const PYTHON = [
  ['comment', /#[^\n]*/y],
  ['string', /[rRbBuUfF]{0,2}(?:"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)/y],
  ['decorator', /@[A-Za-z_][\w.]*/y],
  ['number', /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?[jJ]?)/y],
  ['ident', /[A-Za-z_][\w]*/y],
  ['space', /\s+/y],
  ['operator', /[+\-*/%=<>!&|^~@:.]+/y],
  ['punct', /[\s\S]/y],
];

const JAVASCRIPT = [
  ['comment', /\/\/[^\n]*/y],
  ['string', /"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?/y],
  ['number', /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?)/y],
  ['ident', /[A-Za-z_$][\w$]*/y],
  ['space', /\s+/y],
  ['operator', /[+\-*/%=<>!&|^~?:.]+/y],
  ['punct', /[\s\S]/y],
];

const JSON_RULES = [
  ['string', /"(?:[^"\\\n]|\\.)*"?/y],
  ['number', /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y],
  ['ident', /[A-Za-z_]\w*/y],
  ['space', /\s+/y],
  ['punct', /[\s\S]/y],
];

const SHELL = [
  ['comment', /#[^\n]*/y],
  ['variable', /\$(?:\{[^}\n]*\}?|[A-Za-z_]\w*|[@*#?$!0-9-])/y],
  ['number', /\b\d+\b/y],
  ['ident', /[A-Za-z_][\w.-]*/y],
  ['space', /\s+/y],
  ['operator', /[|&;<>()=]+/y],
  ['punct', /[\s\S]/y],
];

// Strings and comments that can run over several lines.
const span = (open, close, type, escapes = false) => ({ open, close, type, escapes });
const JS_SPANS = [span(/\/\*/y, '*/', 'comment'), span(/`/y, '`', 'string', true)];
const SPANS = {
  python: [span(/[rRbBuUfF]{0,2}"""/y, '"""', 'string'), span(/[rRbBuUfF]{0,2}'''/y, "'''", 'string')],
  javascript: JS_SPANS,
  typescript: JS_SPANS,
  bash: [span(/"/y, '"', 'string', true), span(/'/y, "'", 'string')],
};

const RULES = { python: PYTHON, javascript: JAVASCRIPT, typescript: JAVASCRIPT, json: JSON_RULES, bash: SHELL };

function classifyIdent(language, text, prev, isCall, lineStart) {
  switch (language) {
    case 'python':
      if (PY_KEYWORDS.has(text)) return 'keyword';
      if (prev === 'def') return 'function';
      if (prev === 'class') return 'type';
      if (PY_BUILTINS.has(text)) return 'builtin';
      if (isCall) return 'function';
      return 'plain';
    case 'javascript':
    case 'typescript':
      if (JS_KEYWORDS.has(text)) return 'keyword';
      if (prev === 'function') return 'function';
      if (prev === 'class' || prev === 'new' || prev === 'extends' || prev === 'interface' || prev === 'type') return 'type';
      if (JS_BUILTINS.has(text)) return 'builtin';
      if (isCall) return 'function';
      if (/^[A-Z]/.test(text)) return 'type';
      return 'plain';
    case 'json':
      return text === 'true' || text === 'false' || text === 'null' ? 'keyword' : 'plain';
    case 'bash':
      if (SH_KEYWORDS.has(text)) return 'keyword';
      if (lineStart || SH_BUILTINS.has(text)) return 'function';
      return 'plain';
    default:
      return 'plain';
  }
}

const CALL = /\s*\(/y;
const COLON = /\s*:/y;
const matchesAt = (re, line, pos) => {
  re.lastIndex = pos;
  return re.test(line);
};

/** Index just after the end of an open string or comment, or -1 if it runs on. */
function closeSpan(line, from, { close, escapes }) {
  for (let i = from; i < line.length; i++) {
    if (escapes && line[i] === '\\') i++;
    else if (line.startsWith(close, i)) return i + close.length;
  }
  return -1;
}

/** Tokens for one line. `open` is the string or comment left open above it, or null. */
function tokenizeLine(line, lang, open) {
  const tokens = [];
  const push = (type, text) => {
    const last = tokens[tokens.length - 1];
    if (last && last.type === type) last.text += text;
    else if (text) tokens.push({ type, text });
  };
  const rules = RULES[lang];
  if (!rules) {
    push('plain', line);
    return { tokens, end: null };
  }
  const spans = SPANS[lang] || [];

  let pos = 0;
  let prevWord = null;
  let lineStart = !open;
  let current = open;
  let contentStart = 0;
  while (pos < line.length || current) {
    if (!current) {
      current = spans.find((candidate) => matchesAt(candidate.open, line, pos)) || null;
      if (current) contentStart = current.open.lastIndex;
    }
    if (current) {
      const end = closeSpan(line, contentStart, current);
      push(current.type, end === -1 ? line.slice(pos) : line.slice(pos, end));
      if (end === -1) return { tokens, end: current };
      pos = end;
      current = null;
      prevWord = null;
      lineStart = false;
      continue;
    }
    for (const [type, re] of rules) {
      re.lastIndex = pos;
      const match = re.exec(line);
      if (!match || match[0].length === 0) continue;
      const text = match[0];
      const after = pos + text.length;
      let tokenType = type === 'space' || type === 'punct' ? 'plain' : type;
      if (type === 'ident') {
        tokenType = classifyIdent(lang, text, prevWord, matchesAt(CALL, line, after), lineStart);
        prevWord = text;
      } else if (type !== 'space') {
        prevWord = null;
        if (type === 'string' && lang === 'json' && matchesAt(COLON, line, after)) tokenType = 'property';
      }
      if (type !== 'space') lineStart = type === 'operator' && /[|;&]/.test(text);
      push(tokenType, text);
      pos = after;
      break;
    }
  }
  return { tokens, end: null };
}

/**
 * Returns highlight(code, language) -> [{ key, text, tokens }], one per line.
 * Lines an edit did not affect are the same objects as last time, so a
 * memoized line component skips them. Keys stay with their line when lines
 * are added or removed above it.
 */
export function createLineHighlighter() {
  let previous = [];
  let previousLanguage = null;
  let nextKey = 0;
  return (code, language) => {
    const lang = normalizeLanguage(language);
    const old = lang === previousLanguage ? previous : [];
    const texts = code.split('\n');
    const shared = Math.min(old.length, texts.length);
    let head = 0;
    while (head < shared && old[head].text === texts[head]) head++;
    let tail = 0;
    while (tail < shared - head && old[old.length - 1 - tail].text === texts[texts.length - 1 - tail]) tail++;

    let open = null;
    const lines = texts.map((text, i) => {
      const fromEnd = texts.length - i;
      let match = null;
      if (i < head || fromEnd > tail) match = i < old.length - tail ? old[i] : null;
      else match = old[old.length - fromEnd];
      if (match && match.text === text && match.start === open) {
        open = match.end;
        return match;
      }
      const { tokens, end } = tokenizeLine(text, lang, open);
      const line = { key: match ? match.key : nextKey++, text, tokens, start: open, end };
      open = end;
      return line;
    });
    previous = lines;
    previousLanguage = lang;
    return lines;
  };
}

/** Split `code` into highlighted tokens, grouped by line. */
export const tokenizeLines = (code, language) => createLineHighlighter()(code, language).map((line) => line.tokens);
