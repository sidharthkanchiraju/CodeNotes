// Platform detection and keyboard shortcut formatting.
//
// Shortcuts are written once in a portable form such as "Mod+Shift+X".
// "Mod" is Command on macOS and Control elsewhere.

const nav = typeof navigator === 'undefined' ? null : navigator;

export const isMac = !!nav && /Mac|iPhone|iPad|iPod/i.test(
  (nav.userAgentData && nav.userAgentData.platform) || nav.platform || nav.userAgent || ''
);

const MAC_SYMBOLS = {
  Mod: '⌘',
  Meta: '⌘',
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Enter: '↵',
  Escape: 'Esc',
  Backspace: '⌫',
  Delete: '⌦',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Tab: '⇥',
};

const PC_NAMES = {
  Mod: 'Ctrl',
  Meta: 'Win',
  Escape: 'Esc',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};

const MAC_ORDER = ['Ctrl', 'Alt', 'Shift', 'Mod', 'Meta'];

export function parseShortcut(shortcut) {
  // "Mod+\" and "Mod++" both need the last token kept intact.
  const parts = shortcut.split('+');
  const key = parts.pop() || '+';
  return { modifiers: parts.filter(Boolean), key };
}

/** "Mod+Shift+X" -> "⇧⌘X" on macOS, "Ctrl+Shift+X" elsewhere. */
export function formatShortcut(shortcut) {
  if (!shortcut) return '';
  const { modifiers, key } = parseShortcut(shortcut);
  const keyLabel = key.length === 1 ? key.toUpperCase() : key;
  if (isMac) {
    const sorted = [...modifiers].sort((a, b) => MAC_ORDER.indexOf(a) - MAC_ORDER.indexOf(b));
    return sorted.map((m) => MAC_SYMBOLS[m] || m).join('') + (MAC_SYMBOLS[key] || keyLabel);
  }
  return [...modifiers.map((m) => PC_NAMES[m] || m), PC_NAMES[key] || keyLabel].join('+');
}

/** Value for the aria-keyshortcuts attribute, e.g. "Meta+Shift+X". */
export function toAriaKeyShortcuts(shortcut) {
  if (!shortcut) return undefined;
  const { modifiers, key } = parseShortcut(shortcut);
  const names = modifiers.map((m) => {
    if (m === 'Mod') return isMac ? 'Meta' : 'Control';
    if (m === 'Ctrl') return 'Control';
    return m;
  });
  return [...names, key.length === 1 ? key.toUpperCase() : key].join('+');
}

const CODE_FOR_KEY = {
  '.': 'Period',
  ',': 'Comma',
  '/': 'Slash',
  '\\': 'Backslash',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '`': 'Backquote',
  '-': 'Minus',
  '=': 'Equal',
  ';': 'Semicolon',
};

/**
 * True when a KeyboardEvent matches a portable shortcut. Modifiers must match
 * exactly, so "Mod+B" does not fire for Mod+Shift+B.
 */
export function matchesShortcut(event, shortcut) {
  if (!shortcut || !event) return false;
  const { modifiers, key } = parseShortcut(shortcut);
  const want = {
    mod: modifiers.includes('Mod'),
    shift: modifiers.includes('Shift'),
    alt: modifiers.includes('Alt'),
    ctrl: modifiers.includes('Ctrl'),
    meta: modifiers.includes('Meta'),
  };
  const modPressed = isMac ? event.metaKey : event.ctrlKey;
  if (want.mod !== modPressed) return false;
  if (want.shift !== event.shiftKey) return false;
  if (want.alt !== event.altKey) return false;
  if (isMac) {
    if (want.ctrl !== event.ctrlKey) return false;
  } else if (want.meta !== event.metaKey) {
    return false;
  }
  // AltGr reports Ctrl+Alt on Windows; never treat it as a shortcut.
  if (event.altKey && event.getModifierState && event.getModifierState('AltGraph')) return false;

  if (key.length === 1) {
    const lower = key.toLowerCase();
    if (/[a-z]/.test(lower)) {
      // Option changes event.key on macOS, so fall back to the physical key.
      if (event.altKey) return event.code === `Key${lower.toUpperCase()}`;
      return (event.key || '').toLowerCase() === lower;
    }
    if (/[0-9]/.test(key)) return event.code === `Digit${key}` || event.code === `Numpad${key}`;
    return event.key === key || event.code === CODE_FOR_KEY[key];
  }
  return event.key === key;
}
