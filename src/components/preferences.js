// Appearance preferences kept in localStorage and applied to <html>:
//   theme: 'dark' | 'light' | 'system'   -> data-theme="dark|light"
//   editorWidth: 'readable' | 'full'     -> data-editor-width
//
// These are display settings only. If Codex later stores settings in the
// main process, call setThemePreference / setEditorWidth with the saved value.

import { useSyncExternalStore } from 'react';

const storage = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      // Storage can be unavailable; the preference still applies for this session.
    }
  },
};

function createPreference(key, fallback, allowed, apply) {
  let value = allowed.includes(storage.get(key)) ? storage.get(key) : fallback;
  const listeners = new Set();
  const notify = () => listeners.forEach((listener) => listener());
  return {
    get: () => value,
    set(next) {
      if (!allowed.includes(next) || next === value) return;
      value = next;
      storage.set(key, next);
      apply(value);
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    apply: () => apply(value),
    notify,
  };
}

const systemLight = () =>
  typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;

export const resolveTheme = (preference) => (preference === 'system' ? (systemLight() ? 'light' : 'dark') : preference);

const root = () => (typeof document !== 'undefined' ? document.documentElement : null);

const theme = createPreference('mdn:theme', 'dark', ['dark', 'light', 'system'], (pref) => {
  const el = root();
  if (el) el.dataset.theme = resolveTheme(pref);
});

const editorWidth = createPreference('mdn:editor-width', 'readable', ['readable', 'full'], (pref) => {
  const el = root();
  if (el) el.dataset.editorWidth = pref;
});

let initialized = false;
/** Apply stored preferences once. Safe to call many times. */
export function initPreferences() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  theme.apply();
  editorWidth.apply();
  if (window.matchMedia) {
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      if (theme.get() === 'system') {
        theme.apply();
        theme.notify();
      }
    };
    if (query.addEventListener) query.addEventListener('change', onChange);
    else if (query.addListener) query.addListener(onChange);
  }
}

export const setThemePreference = (value) => theme.set(value);
export const setEditorWidth = (value) => editorWidth.set(value);

// Includes the resolved theme so "system" users re-render when the OS switches.
const themeSnapshot = () => `${theme.get()}:${resolveTheme(theme.get())}`;

export function useTheme() {
  initPreferences();
  const [preference, resolved] = useSyncExternalStore(theme.subscribe, themeSnapshot, themeSnapshot).split(':');
  return {
    preference,
    theme: resolved,
    setPreference: setThemePreference,
    toggle: () => setThemePreference(resolved === 'dark' ? 'light' : 'dark'),
  };
}

export function useEditorWidth() {
  initPreferences();
  const width = useSyncExternalStore(editorWidth.subscribe, editorWidth.get, editorWidth.get);
  return {
    width,
    isFull: width === 'full',
    setWidth: setEditorWidth,
    toggle: () => setEditorWidth(width === 'full' ? 'readable' : 'full'),
  };
}
