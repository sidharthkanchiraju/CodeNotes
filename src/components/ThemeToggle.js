// Switches between the dark and light themes.

import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { IconButton } from './IconButton.js';
import { useTheme } from './preferences.js';

export function ThemeToggle({ size = 'lg', tooltipPlacement = 'right' }) {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <IconButton
      icon={theme === 'dark' ? Sun : Moon}
      iconSize={17}
      size={size}
      label={`Switch to ${next} theme`}
      tooltipPlacement={tooltipPlacement}
      onClick={toggle}
    />
  );
}
