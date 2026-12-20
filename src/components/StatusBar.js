// Status bar and save status.

import React from 'react';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { Icon } from './Icon.js';

const SAVE_LABELS = {
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  saving: 'Saving…',
  error: 'Couldn’t save',
};

/**
 * Props:
 *   state     'saved' | 'unsaved' | 'saving' | 'error'
 *   message   optional detail for the error state (shown as a tooltip)
 *   onRetry() shows a Retry button in the error state
 */
export function SaveStatus({ state = 'saved', message, onRetry }) {
  return (
    <span className="mdn-save" data-state={state}>
      <span className="mdn-save__label" role="status" title={state === 'error' && message ? message : undefined}>
        {state === 'saved' && <Icon icon={Check} size={12} />}
        {state === 'unsaved' && <span className="mdn-save__dot" aria-hidden="true" />}
        {state === 'saving' && <Icon icon={LoaderCircle} size={12} className="mdn-spin" />}
        {state === 'error' && <Icon icon={CircleAlert} size={12} />}
        <span>{SAVE_LABELS[state] || SAVE_LABELS.saved}</span>
      </span>
      {state === 'error' && onRetry && (
        <button type="button" className="mdn-save__retry" onClick={onRetry}>
          Retry
        </button>
      )}
    </span>
  );
}

/**
 * Props:
 *   save         props for <SaveStatus>, or null when no note is open
 *   items        right-aligned text items, e.g. ['Python 3', '128 words']
 *   children     extra content on the left
 */
export function StatusBar({ save, items = [], children }) {
  return (
    <footer className="mdn-statusbar">
      {save && <SaveStatus {...save} />}
      {children}
      <span className="mdn-statusbar__spacer" />
      {items.filter(Boolean).map((item, index) => (
        <span key={index} className="mdn-statusbar__item">
          {item}
        </span>
      ))}
    </footer>
  );
}

export const formatWordCount = (count) => `${count.toLocaleString()} ${count === 1 ? 'word' : 'words'}`;
