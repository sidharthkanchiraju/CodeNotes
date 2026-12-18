// A small, dependency-free syntax highlighter for code blocks.
//
// tokenizeLines(code, language) returns one array of { type, text } tokens
// per line. Token types map to the --syntax-* colors in tokens.css.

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
  ['string', /[rRbBuUfF]{0,2}(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$))/y],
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
  ['comment', /\/\*[\s\S]*?(?:\*\/|$)/y],
  ['string', /`(?:[^`\\]|\\[\s\S])*`?/y],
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
  ['string', /"(?:[^"\\]|\\[\s\S])*"?|'[^']*'?/y],
  ['variable', /\$(?:\{[^}\n]*\}?|[A-Za-z_]\w*|[@*#?$!0-9-])/y],
  ['number', /\b\d+\b/y],
  ['ident', /[A-Za-z_][\w.-]*/y],
  ['space', /\s+/y],
  ['operator', /[|&;<>()=]+/y],
  ['punct', /[\s\S]/y],
];

const RULES = { python: PYTHON, javascript: JAVASCRIPT, typescript: JAVASCRIPT, json: JSON_RULES, bash: SHELL };

function classifyIdent(language, text, prev, nextChar, lineStart) {
  switch (language) {
    case 'python':
      if (PY_KEYWORDS.has(text)) return 'keyword';
      if (prev === 'def') return 'function';
      if (prev === 'class') return 'type';
      if (PY_BUILTINS.has(text)) return 'builtin';
      if (nextChar === '(') return 'function';
      return 'plain';
    case 'javascript':
    case 'typescript':
      if (JS_KEYWORDS.has(text)) return 'keyword';
      if (prev === 'function') return 'function';
      if (prev === 'class' || prev === 'new' || prev === 'extends' || prev === 'interface' || prev === 'type') return 'type';
      if (JS_BUILTINS.has(text)) return 'builtin';
      if (nextChar === '(') return 'function';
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

/** Split `code` into highlighted tokens, grouped by line. */
export function tokenizeLines(code, language) {
  const lang = normalizeLanguage(language);
  const lines = [[]];
  const push = (type, text) => {
    const parts = text.split('\n');
    parts.forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ type, text: part });
    });
  };

  const rules = RULES[lang];
  if (!rules) {
    push('plain', code);
    return lines;
  }

  let pos = 0;
  let prevWord = null;
  let lineStart = true;
  while (pos < code.length) {
    let matched = false;
    for (const [type, re] of rules) {
      re.lastIndex = pos;
      const m = re.exec(code);
      if (!m || m[0].length === 0) continue;
      const text = m[0];
      let tokenType = type;
      if (type === 'ident') {
        const nextChar = code.slice(pos + text.length).match(/^\s*(.)/);
        tokenType = classifyIdent(lang, text, prevWord, nextChar ? nextChar[1] : '', lineStart);
        prevWord = text;
      } else if (type === 'string' && lang === 'json') {
        const after = code.slice(pos + text.length).match(/^\s*:/);
        if (after) tokenType = 'property';
      }
      if (type !== 'space' && type !== 'ident') prevWord = null;
      push(tokenType === 'space' || tokenType === 'punct' ? 'plain' : tokenType, text);
      if (type === 'space') {
        if (text.includes('\n')) lineStart = true;
      } else {
        lineStart = type === 'operator' && /[|;&]/.test(text);
      }
      pos += text.length;
      matched = true;
      break;
    }
    if (!matched) {
      push('plain', code[pos]);
      pos += 1;
    }
  }
  return lines;
}
