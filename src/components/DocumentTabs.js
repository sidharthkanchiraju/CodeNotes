// Open-note tabs in the title bar.

import React, { useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { Icon } from './Icon.js';
import { IconButton, cx } from './IconButton.js';
import { formatShortcut } from './platform.js';

/**
 * Props:
 *   tabs       [{ id, title, dirty? }]
 *   activeId
 *   onSelect(id), onClose(id)
 *   onNew()    shows a New note button after the tabs (optional)
 *   label      accessible name, default "Open notes"
 */
export function DocumentTabs({ tabs = [], activeId, onSelect, onClose, onNew, label = 'Open notes' }) {
  const listRef = useRef(null);

  const focusTab = (index) => {
    const buttons = listRef.current ? listRef.current.querySelectorAll('[role="tab"]') : [];
    const target = buttons[(index + buttons.length) % buttons.length];
    if (target) target.focus();
  };

  const onKeyDown = (event, index, tab) => {
    if (event.key === 'ArrowRight') focusTab(index + 1);
    else if (event.key === 'ArrowLeft') focusTab(index - 1);
    else if (event.key === 'Home') focusTab(0);
    else if (event.key === 'End') focusTab(tabs.length - 1);
    else if ((event.key === 'Delete' || event.key === 'Backspace') && onClose) onClose(tab.id);
    else return;
    event.preventDefault();
  };

  return (
    <div className="mdn-tabs">
      <div className="mdn-tabs__list" role="tablist" aria-label={label} ref={listRef}>
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          return (
            <div key={tab.id} role="presentation" className={cx('mdn-tab', active && 'is-active', tab.dirty && 'is-dirty')}>
              <button
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active || (!activeId && index === 0) ? 0 : -1}
                className="mdn-tab__label"
                title={tab.title}
                onClick={() => onSelect && onSelect(tab.id)}
                onAuxClick={(event) => {
                  if (event.button === 1 && onClose) onClose(tab.id);
                }}
                onKeyDown={(event) => onKeyDown(event, index, tab)}
              >
                <span className="mdn-tab__title">{tab.title}</span>
                {tab.dirty && <span className="mdn-sr-only">, unsaved changes</span>}
              </button>
              {/* Without a close button there is nothing else to carry the unsaved mark. */}
              {!onClose && tab.dirty && <span className="mdn-tab__dot mdn-tab__dot--static" aria-hidden="true" />}
              {onClose && (
                <button
                  type="button"
                  className="mdn-tab__close"
                  tabIndex={-1}
                  aria-label={`Close ${tab.title}`}
                  data-tip={`Close  ${formatShortcut('Mod+W')}`}
                  onClick={() => onClose(tab.id)}
                >
                  <span className="mdn-tab__dot" aria-hidden="true" />
                  <Icon icon={X} size={13} className="mdn-tab__x" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {onNew && <IconButton icon={Plus} label="New note" shortcut="Mod+N" size="sm" iconSize={15} className="mdn-tabs__new" onClick={onNew} />}
    </div>
  );
}
