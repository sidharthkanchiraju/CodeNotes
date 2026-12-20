// Square, icon-only button with an accessible name and a tooltip that shows
// the keyboard shortcut.

import React, { forwardRef } from 'react';
import { Icon } from './Icon.js';
import { formatShortcut, toAriaKeyShortcuts } from './platform.js';

export const cx = (...names) => names.filter(Boolean).join(' ');

/** Tooltip text with the platform's shortcut, e.g. "Bold  ⌘B". */
export const tooltipText = (label, shortcut) => (shortcut ? `${label}  ${formatShortcut(shortcut)}` : label);

/**
 * Props:
 *   icon       Lucide component
 *   label      accessible name, also the tooltip
 *   shortcut   portable shortcut such as "Mod+B" (shown in the tooltip)
 *   pressed    for toggle buttons (sets aria-pressed)
 *   size       'sm' (24px) | 'md' (26px) | 'lg' (32px)
 *   tooltipPlacement 'bottom' | 'top' | 'right' | 'left'
 *   keepFocus  when true, clicking does not take focus from the editor
 */
export const IconButton = forwardRef(function IconButton(
  {
    icon,
    label,
    shortcut,
    pressed,
    size = 'md',
    iconSize,
    tooltip = true,
    tooltipPlacement = 'bottom',
    keepFocus = false,
    className,
    onMouseDown,
    children,
    ...rest
  },
  ref
) {
  const defaultIconSize = size === 'sm' ? 14 : size === 'lg' ? 17 : 16;
  return (
    <button
      ref={ref}
      type="button"
      className={cx('mdn-icon-button', `mdn-icon-button--${size}`, className)}
      aria-label={label}
      aria-pressed={pressed === undefined ? undefined : !!pressed}
      aria-keyshortcuts={toAriaKeyShortcuts(shortcut)}
      data-tip={tooltip ? tooltipText(label, shortcut) : undefined}
      data-tip-placement={tooltip ? tooltipPlacement : undefined}
      onMouseDown={(event) => {
        if (keepFocus) event.preventDefault();
        if (onMouseDown) onMouseDown(event);
      }}
      {...rest}
    >
      <Icon icon={icon} size={iconSize || defaultIconSize} />
      {children}
    </button>
  );
});
