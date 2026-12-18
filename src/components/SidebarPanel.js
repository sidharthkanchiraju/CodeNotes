// A sidebar panel: small uppercase title, icon actions, scrolling body.

import React from 'react';
import { IconButton } from './IconButton.js';

/**
 * Props:
 *   title     e.g. the workspace folder name
 *   actions   [{ id, label, icon, shortcut?, onClick, pressed? }]; omit actions that do not work yet
 *   children  panel body
 */
export function SidebarPanel({ title, actions = [], children }) {
  return (
    <div className="mdn-panel">
      <div className="mdn-panel__header">
        <h2 className="mdn-panel__title" title={title}>
          {title}
        </h2>
        {actions.length > 0 && (
          <div className="mdn-panel__actions">
            {actions.map((action) => (
              <IconButton
                key={action.id}
                icon={action.icon}
                label={action.label}
                shortcut={action.shortcut}
                size="sm"
                iconSize={15}
                pressed={action.pressed}
                tooltipPlacement={action.tooltipPlacement || 'bottom'}
                onClick={action.onClick}
              />
            ))}
          </div>
        )}
      </div>
      <div className="mdn-panel__body">{children}</div>
    </div>
  );
}
