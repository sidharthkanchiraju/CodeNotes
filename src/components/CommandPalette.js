// Command palette: a filterable list of commands in a modal dialog.
//
// Props:
//   open, onClose()
//   onRestoreFocus(element)  optional; replaces the default element.focus()
//                            when the palette closes (the editor uses it to
//                            put the caret back where it was)
//   commands: [{ id, label, group?, shortcut?, keywords?, disabled?, run() }]
//   placeholder, emptyLabel
//
// The palette owns no commands itself. The host decides what to list, so
// backend-dependent commands (open file, search) appear only once they work.

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { Icon } from './Icon.js';
import { cx } from './IconButton.js';
import { formatShortcut } from './platform.js';

function score(command, terms) {
  if (terms.length === 0) return 1;
  const label = command.label.toLowerCase();
  const haystack = `${label} ${(command.group || '').toLowerCase()} ${(command.keywords || []).join(' ').toLowerCase()}`;
  let total = 0;
  for (const term of terms) {
    const at = haystack.indexOf(term);
    if (at === -1) return 0;
    total += label.startsWith(term) ? 3 : label.includes(` ${term}`) ? 2 : 1;
  }
  return total;
}

export function filterCommands(commands, query) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return commands
    .map((command, order) => ({ command, order, score: score(command, terms) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((entry) => entry.command);
}

export function CommandPalette({ open, onClose, onRestoreFocus, commands, placeholder = 'Type a command', emptyLabel = 'No matching commands', label = 'Command palette' }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const returnFocus = useRef(null);
  const listId = useId();
  const optionId = (i) => `${listId}-option-${i}`;

  const results = useMemo(() => filterCommands(commands || [], query), [commands, query]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    returnFocus.current = document.activeElement;
    setQuery('');
    setActive(0);
    // Focus now rather than on the next frame, so keys typed straight after
    // the shortcut land in the search field.
    if (inputRef.current) inputRef.current.focus();
    return undefined;
  }, [open]);

  useEffect(() => {
    if (active >= results.length) setActive(Math.max(0, results.length - 1));
  }, [results.length, active]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-index="${active}"]`);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  if (!open) return null;

  const close = (restore = true) => {
    onClose();
    const target = returnFocus.current;
    returnFocus.current = null;
    if (!restore || !target || !target.isConnected) return;
    if (onRestoreFocus) onRestoreFocus(target);
    else if (typeof target.focus === 'function') target.focus();
  };

  const runAt = (index) => {
    const command = results[index];
    if (!command || command.disabled) return;
    // Focus goes back first, so editor commands act on the editor's selection.
    // The Enter or click that got here has had its default action prevented,
    // so it does not reach the editor.
    close();
    command.run();
  };

  const onKeyDown = (event) => {
    // Enter and the arrows belong to the input method while it is composing.
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((i) => (results.length ? (i + 1) % results.length : 0));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
        break;
      case 'Home':
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          setActive(0);
        }
        break;
      case 'End':
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          setActive(Math.max(0, results.length - 1));
        }
        break;
      case 'Enter':
        event.preventDefault();
        runAt(active);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        close();
        break;
      case 'Tab':
        // Focus stays in the palette while it is open.
        event.preventDefault();
        break;
      default:
    }
  };

  const node = (
    <div className="mdn-palette" onKeyDown={onKeyDown}>
      <div className="mdn-palette__scrim" aria-hidden="true" onMouseDown={() => close()} />
      <div className="mdn-palette__dialog" role="dialog" aria-modal="true" aria-label={label}>
        <div className="mdn-palette__search">
          <Icon icon={Search} size={15} />
          <input
            ref={inputRef}
            className="mdn-palette__input"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={results.length ? optionId(active) : undefined}
            aria-label={placeholder}
            placeholder={placeholder}
            value={query}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
          />
        </div>
        <ul className="mdn-palette__list" id={listId} role="listbox" aria-label="Commands" ref={listRef}>
          {results.map((command, i) => (
            <li
              key={command.id}
              id={optionId(i)}
              data-index={i}
              role="option"
              aria-selected={i === active}
              aria-disabled={command.disabled || undefined}
              className={cx('mdn-palette__option', i === active && 'is-active', command.disabled && 'is-disabled')}
              onMouseMove={() => i !== active && setActive(i)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runAt(i)}
            >
              {command.group && <span className="mdn-palette__group">{command.group}</span>}
              <span className="mdn-palette__label">{command.label}</span>
              {command.shortcut && <kbd className="mdn-kbd mdn-palette__keys">{formatShortcut(command.shortcut)}</kbd>}
            </li>
          ))}
        </ul>
        {results.length === 0 && <div className="mdn-palette__empty">{emptyLabel}</div>}
        <span className="mdn-sr-only" role="status">
          {query ? (results.length === 0 ? emptyLabel : `${results.length} ${results.length === 1 ? 'command' : 'commands'}`) : ''}
        </span>
        <div className="mdn-palette__footer" aria-hidden="true">
          <span>↑↓ Navigate</span>
          <span>↵ Run</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );

  return createPortal(node, document.body);
}
