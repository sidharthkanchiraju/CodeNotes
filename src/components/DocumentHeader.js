// The bar above the note (breadcrumbs and note actions) and the note's
// editable title.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight, MoveHorizontal } from 'lucide-react';
import { Icon } from './Icon.js';
import { IconButton, cx } from './IconButton.js';
import { useEditorWidth } from './preferences.js';

/**
 * Props:
 *   items  [{ id, label, onSelect? }]; the last item is the current note
 */
export function Breadcrumbs({ items = [], label = 'Breadcrumb' }) {
  if (items.length === 0) return null;
  return (
    <nav className="mdn-breadcrumbs" aria-label={label}>
      <ol>
        {items.map((item, index) => {
          const current = index === items.length - 1;
          return (
            <li key={item.id || index} className={cx('mdn-breadcrumbs__item', current && 'is-current')}>
              {index > 0 && <Icon icon={ChevronRight} size={12} className="mdn-breadcrumbs__sep" />}
              {item.onSelect && !current ? (
                <button type="button" className="mdn-breadcrumbs__link" title={item.label} onClick={item.onSelect}>
                  {item.label}
                </button>
              ) : (
                <span className="mdn-breadcrumbs__text" title={item.label} aria-current={current ? 'page' : undefined}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Props:
 *   breadcrumbs   items for <Breadcrumbs>
 *   actions       extra controls at the right (only ones that work)
 *   showWidthToggle  show the full-width editing toggle (default true)
 */
export function DocumentHeader({ breadcrumbs = [], actions, showWidthToggle = true }) {
  const { isFull, toggle } = useEditorWidth();
  return (
    <div className="mdn-doc-header">
      <Breadcrumbs items={breadcrumbs} />
      <div className="mdn-doc-header__actions">
        {actions}
        {showWidthToggle && (
          <IconButton
            icon={MoveHorizontal}
            iconSize={15}
            label="Full-width editing"
            pressed={isFull}
            tooltipPlacement="bottom-end"
            onClick={toggle}
          />
        )}
      </div>
    </div>
  );
}

/**
 * The note title, edited in place.
 * Props:
 *   value        current title (usually the file name without extension)
 *   onRename(next)  called with the trimmed title on Enter or blur; may return
 *                a promise that rejects (or resolves false) to revert.
 *                Without it the title is a heading, not a text field.
 *   placeholder  default "Untitled"
 *   onEnter()    move focus into the editor after Enter
 */
export function DocumentTitle({ value = '', onRename, placeholder = 'Untitled', onEnter, label = 'Note title' }) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState('');
  const editing = useRef(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);

  const commit = async () => {
    editing.current = false;
    const next = draft.trim();
    if (!next || next === value) {
      setDraft(value);
      return;
    }
    try {
      const ok = await onRename(next);
      if (ok === false) setDraft(value);
      setError('');
    } catch (err) {
      setDraft(value);
      setError(err && err.message ? err.message : 'Could not rename the note.');
    }
  };

  if (!onRename) {
    return <h1 className="mdn-title mdn-title__text">{value || placeholder}</h1>;
  }

  return (
    <div className="mdn-title">
      <input
        ref={inputRef}
        className="mdn-title__input"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'mdn-title-error' : undefined}
        value={draft}
        placeholder={placeholder}
        spellCheck={false}
        onFocus={() => {
          editing.current = true;
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          setError('');
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            inputRef.current.blur();
            if (onEnter) onEnter();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            editing.current = false;
            setDraft(value);
            inputRef.current.blur();
          }
        }}
      />
      {error && (
        <p className="mdn-title__error" id="mdn-title-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Centered, readable-width page for the title and editor. The host mounts a new
 * one for each note, but the scrolling area around it stays, so start at the top.
 */
export function EditorCanvas({ title, children, className }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (ref.current.parentElement) ref.current.parentElement.scrollTop = 0;
  }, []);
  return (
    <article ref={ref} className={cx('mdn-page', className)}>
      {title}
      {children}
    </article>
  );
}
