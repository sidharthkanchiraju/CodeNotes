// The workspace frame: title bar with tabs, icon rail, resizable sidebar,
// main area and status bar. It holds layout state only; everything it shows
// comes in through props.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanelLeft } from 'lucide-react';
import { IconButton, cx } from './IconButton.js';
import { SidebarContext } from './SidebarContext.js';
import { isMac, matchesShortcut } from './platform.js';

export const SIDEBAR_DEFAULT_WIDTH = 260;
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 480;
const NARROW_BREAKPOINT = 960;
const clamp = (value) => Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.round(value)));

/** Controlled when `value` is given, otherwise keeps its own state. */
function useControllable(value, onChange, initial) {
  const [own, setOwn] = useState(initial);
  const controlled = value !== undefined;
  const current = controlled ? value : own;
  const set = useCallback(
    (next) => {
      const resolved = typeof next === 'function' ? next(current) : next;
      if (!controlled) setOwn(resolved);
      if (onChange) onChange(resolved);
    },
    [controlled, current, onChange]
  );
  return [current, set];
}

function useNarrow(ref) {
  const [narrow, setNarrow] = useState(false);
  // Before the first paint, so a small window never shows the wide layout.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    setNarrow(el.clientWidth <= NARROW_BREAKPOINT);
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width <= NARROW_BREAKPOINT));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return narrow;
}

function SidebarResizer({ width, onChange, onReset }) {
  const start = useRef(null);

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    start.current = { x: event.clientX, width };
    event.currentTarget.setPointerCapture(event.pointerId);
    document.documentElement.classList.add('mdn-is-resizing');
  };
  const onPointerMove = (event) => {
    if (!start.current) return;
    onChange(clamp(start.current.width + event.clientX - start.current.x));
  };
  const onPointerUp = (event) => {
    if (!start.current) return;
    start.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    document.documentElement.classList.remove('mdn-is-resizing');
  };
  const onKeyDown = (event) => {
    const step = event.shiftKey ? 40 : 10;
    if (event.key === 'ArrowLeft') onChange(clamp(width - step));
    else if (event.key === 'ArrowRight') onChange(clamp(width + step));
    else if (event.key === 'Home') onChange(SIDEBAR_MIN_WIDTH);
    else if (event.key === 'End') onChange(SIDEBAR_MAX_WIDTH);
    else if (event.key === 'Enter') onReset();
    else return;
    event.preventDefault();
  };

  return (
    <div
      className="mdn-sidebar__resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_MIN_WIDTH}
      aria-valuemax={SIDEBAR_MAX_WIDTH}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}

/**
 * Props:
 *   rail            <IconRail /> (optional)
 *   sidebar         sidebar content, e.g. <SidebarPanel><FileTree /></SidebarPanel>
 *   sidebarLabel    accessible name for the sidebar region (default "Sidebar")
 *   sidebarOpen / onSidebarOpenChange     controlled or uncontrolled
 *   sidebarWidth / onSidebarWidthChange   controlled or uncontrolled
 *   tabs            <DocumentTabs /> for the title bar
 *   titleBarInset   leave room for macOS traffic lights (use with titleBarStyle 'hiddenInset')
 *   header          bar above the canvas, e.g. <DocumentHeader />
 *   statusBar       <StatusBar />
 *   overlay         floating layers such as <CommandPalette />
 *   children        the canvas (editor or empty state)
 */
export function AppShell({
  className,
  rail,
  sidebar,
  sidebarLabel = 'Sidebar',
  sidebarOpen: sidebarOpenProp,
  onSidebarOpenChange,
  defaultSidebarOpen = true,
  sidebarWidth: sidebarWidthProp,
  onSidebarWidthChange,
  tabs,
  titleBarInset = false,
  header,
  statusBar,
  overlay,
  children,
}) {
  const root = useRef(null);
  const narrow = useNarrow(root);
  const [open, setOpen] = useControllable(sidebarOpenProp, onSidebarOpenChange, defaultSidebarOpen);
  const [width, setWidth] = useControllable(sidebarWidthProp, onSidebarWidthChange, SIDEBAR_DEFAULT_WIDTH);
  const hasSidebar = !!sidebar;
  const overlayMode = narrow && open && hasSidebar;

  const toggleRef = useRef(null);
  const focusInSidebar = () => {
    const panel = root.current && root.current.querySelector('.mdn-sidebar');
    return !!panel && panel.contains(document.activeElement);
  };
  // Closing the sidebar hides it; if focus was inside, move it
  // to the toggle button rather than letting it fall back to the body.
  const closeSidebar = useCallback(() => {
    const refocus = focusInSidebar();
    setOpen(false);
    if (refocus && toggleRef.current) toggleRef.current.focus();
  }, [setOpen]);

  // A narrow window has no room for both: the sidebar would open on top of the
  // note. Close it when the window becomes narrow and bring it back afterwards.
  const closedForSpace = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  useLayoutEffect(() => {
    if (narrow && openRef.current) {
      closedForSpace.current = true;
      closeSidebar();
    } else if (!narrow && closedForSpace.current) {
      closedForSpace.current = false;
      setOpen(true);
    }
    // Only when the layout changes, not when the user toggles the sidebar.
  }, [narrow]);

  const sidebarContext = useMemo(() => ({ onNavigate: () => overlayMode && closeSidebar() }), [overlayMode, closeSidebar]);

  // Mod+\ toggles the sidebar, like Obsidian and VS Code.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (hasSidebar && matchesShortcut(event, 'Mod+\\')) {
        event.preventDefault();
        if (open) closeSidebar();
        else setOpen(true);
      } else if (event.key === 'Escape' && overlayMode && !event.defaultPrevented) {
        closeSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasSidebar, open, setOpen, closeSidebar, overlayMode]);

  return (
    <div
      ref={root}
      className={cx('mdn-app', narrow && 'is-narrow', className)}
      style={{ '--sidebar-width': `${clamp(width)}px` }}
    >
      <header className={cx('mdn-titlebar', titleBarInset && isMac && 'has-inset')}>
        <div className="mdn-titlebar__lead">
          {hasSidebar && (
            <IconButton
              ref={toggleRef}
              icon={PanelLeft}
              label={open ? 'Hide sidebar' : 'Show sidebar'}
              shortcut={'Mod+\\'}
              tooltipPlacement="bottom-start"
              aria-expanded={open}
              onClick={() => (open ? closeSidebar() : setOpen(true))}
            />
          )}
        </div>
        <div className="mdn-titlebar__tabs">{tabs}</div>
      </header>

      <div className="mdn-app__body">
        {rail}
        {/* Hidden rather than removed: the explorer keeps its open folders and scroll position. */}
        {hasSidebar && (
          <aside className="mdn-sidebar" aria-label={sidebarLabel} hidden={!open}>
            <SidebarContext.Provider value={sidebarContext}>{sidebar}</SidebarContext.Provider>
            {!narrow && <SidebarResizer width={clamp(width)} onChange={setWidth} onReset={() => setWidth(SIDEBAR_DEFAULT_WIDTH)} />}
          </aside>
        )}
        {overlayMode && <div className="mdn-app__scrim" aria-hidden="true" onMouseDown={closeSidebar} />}
        <main className="mdn-main">
          {header}
          <div className="mdn-main__canvas">{children}</div>
        </main>
      </div>

      {statusBar}
      {overlay}
    </div>
  );
}
