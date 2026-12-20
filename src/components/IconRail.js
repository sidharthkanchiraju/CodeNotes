// Narrow vertical bar that switches sidebar panels.
//
// List only panels that work. Search, for example, should be added once the
// backend can search notes.

import React from 'react';
import { IconButton } from './IconButton.js';

/**
 * Props:
 *   items        [{ id, label, icon, shortcut? }]
 *   activeId     id of the panel shown in the sidebar (null when collapsed)
 *   onSelect(id) clicking the active item usually collapses the sidebar
 *   footer       controls pinned to the bottom, e.g. <ThemeToggle />
 */
export function IconRail({ items = [], activeId, onSelect, footer, label = 'Sidebar panels' }) {
  return (
    <nav className="mdn-rail" aria-label={label}>
      <div className="mdn-rail__items">
        {items.map((item) => (
          <IconButton
            key={item.id}
            icon={item.icon}
            label={item.label}
            shortcut={item.shortcut}
            size="lg"
            iconSize={18}
            pressed={item.id === activeId}
            tooltipPlacement="right"
            className="mdn-rail__item"
            onClick={() => onSelect && onSelect(item.id)}
          />
        ))}
      </div>
      {footer && <div className="mdn-rail__footer">{footer}</div>}
    </nav>
  );
}
