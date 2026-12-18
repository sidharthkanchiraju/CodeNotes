// One place to size and weight Lucide icons so they look the same everywhere.

import React from 'react';

/**
 * <Icon icon={Bold} size={15} /> renders a decorative Lucide icon.
 * Give the surrounding control the accessible name, not the icon.
 */
export function Icon({ icon: Glyph, size = 16, strokeWidth, className, style, filled = false }) {
  if (!Glyph) return null;
  const width = strokeWidth || (size >= 16 ? 1.75 : 2);
  return (
    <Glyph
      size={size}
      strokeWidth={width}
      absoluteStrokeWidth={false}
      aria-hidden="true"
      focusable="false"
      className={className ? `mdn-icon ${className}` : 'mdn-icon'}
      fill={filled ? 'currentColor' : 'none'}
      style={style}
    />
  );
}
