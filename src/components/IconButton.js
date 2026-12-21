// Square, icon-only button with an accessible name and a tooltip that shows
// the keyboard shortcut.

import React, { forwardRef, useLayoutEffect, useRef } from 'react';
import { Icon } from './Icon.js';
import { formatShortcut, toAriaKeyShortcuts } from './platform.js';

export const cx = (...names) => names.filter(Boolean).join(' ');

/** Tooltip text with the platform's shortcut, e.g. "Bold  ⌘B". */
export const tooltipText = (label, shortcut) => (shortcut ? `${label}  ${formatShortcut(shortcut)}` : label);

/**
 * A button that turns disabled loses focus to the page, so pressing Enter on
 * Save would send keyboard users back to the start. Give focus back once the
 * button is enabled again, unless they have moved on.
 */
function useKeepFocus(ref, disabled) {
  const lost = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    // The browser blurs the button while React is updating it, when React's own
    // onBlur is switched off, so listen directly.
    const onBlur = () => {
      lost.current = el.disabled;
    };
    el.addEventListener('blur', onBlur);
    return () => el.removeEventListener('blur', onBlur);
  }, [ref]);
  useLayoutEffect(() => {
    if (disabled || !lost.current) return;
    lost.current = false;
    if (!document.activeElement || document.activeElement === document.body) ref.current.focus();
  }, [ref, disabled]);
}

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
  const own = useRef(null);
  useKeepFocus(own, !!rest.disabled);
  const defaultIconSize = size === 'sm' ? 14 : size === 'lg' ? 17 : 16;
  return (
    <button
      ref={(el) => {
        own.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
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
