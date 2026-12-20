// Centered message for empty or error states.

import React from 'react';
import { Icon } from './Icon.js';
import { formatShortcut } from './platform.js';

/**
 * Props:
 *   icon         Lucide component
 *   title        short heading
 *   description  one sentence
 *   actions      [{ id, label, shortcut?, onClick, primary? }]
 *   compact      smaller variant for the sidebar
 */
export function EmptyState({ icon, title, description, actions = [], compact = false, role }) {
  return (
    <div className={compact ? 'mdn-empty mdn-empty--compact' : 'mdn-empty'} role={role}>
      <div className="mdn-empty__inner">
        {icon && <Icon icon={icon} size={compact ? 20 : 28} className="mdn-empty__icon" />}
        {title && <h2 className="mdn-empty__title">{title}</h2>}
        {description && <p className="mdn-empty__text">{description}</p>}
        {actions.length > 0 && (
          <div className="mdn-empty__actions">
            {actions.map((action) => (
              <button
                key={action.id}
                type="button"
                className={action.primary ? 'mdn-button mdn-button--primary' : 'mdn-button'}
                onClick={action.onClick}
              >
                {action.label}
                {action.shortcut && <span className="mdn-button__hint">{formatShortcut(action.shortcut)}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
