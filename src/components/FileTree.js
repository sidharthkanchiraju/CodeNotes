// File explorer tree with full keyboard support (WAI-ARIA tree pattern).
//
// The tree never touches the filesystem. The host passes items and loads
// folder contents when onToggle reports a folder opening.

import React, { memo, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, LoaderCircle } from 'lucide-react';
import { Icon } from './Icon.js';
import { cx } from './IconButton.js';
import { SidebarContext } from './SidebarContext.js';

/**
 * item: { id, name, type: 'file' | 'folder', children?: item[], loading?: boolean }
 * `id` is usually the absolute path.
 */
const splitName = (name, isFolder) => {
  if (isFolder) return [name, ''];
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
};

function flatten(items, expanded, level = 1, parentId = null, out = []) {
  items.forEach((item, index) => {
    const isFolder = item.type === 'folder';
    const open = isFolder && expanded.has(item.id);
    out.push({ item, level, parentId, isFolder, open, setSize: items.length, posInSet: index + 1 });
    if (open && Array.isArray(item.children)) flatten(item.children, expanded, level + 1, item.id, out);
  });
  return out;
}

/**
 * One row. Memoized: App.js re-renders the tree on every edit to the note, and
 * a workspace can have thousands of files. `actions` never changes identity.
 */
const TreeRow = memo(function TreeRow({ row, active, dirty, pending, tabStop, actions }) {
  const { item, level, isFolder, open } = row;
  const [base, ext] = splitName(item.name, isFolder);
  const isEmpty = open && Array.isArray(item.children) && item.children.length === 0;
  return (
    <>
      <li
        role="treeitem"
        data-id={item.id}
        aria-level={level}
        aria-setsize={row.setSize}
        aria-posinset={row.posInSet}
        aria-expanded={isFolder ? open : undefined}
        aria-selected={active}
        aria-current={active ? 'page' : undefined}
        aria-busy={pending || undefined}
        tabIndex={tabStop ? 0 : -1}
        className={cx('mdn-tree__row', active && 'is-active', isFolder && 'is-folder')}
        style={{ '--level': level - 1 }}
        title={item.name}
        onFocus={() => actions.focused(item.id)}
        onClick={() => actions.activate(row)}
      >
        {Array.from({ length: level - 1 }, (_, i) => (
          <span key={i} className="mdn-tree__guide" style={{ '--guide': i }} aria-hidden="true" />
        ))}
        {isFolder ? (
          <Icon icon={pending ? LoaderCircle : ChevronRight} size={13} className={pending ? 'mdn-tree__pending mdn-spin' : 'mdn-tree__chevron'} />
        ) : (
          <span className="mdn-tree__spacer" aria-hidden="true" />
        )}
        <span className="mdn-tree__name">
          {base}
          {ext && <span className="mdn-tree__ext">{ext}</span>}
        </span>
        {isEmpty && <span className="mdn-sr-only">, empty folder</span>}
        {dirty && <span className="mdn-tree__dirty" role="img" aria-label="Unsaved changes" />}
      </li>
      {isEmpty && (
        <li role="none" aria-hidden="true" className="mdn-tree__hint" style={{ '--level': level }}>
          Empty
        </li>
      )}
    </>
  );
});

/**
 * Props:
 *   items               root items
 *   activeId            the open note (highlighted, aria-current)
 *   dirtyIds            ids with unsaved changes (Set or array)
 *   expandedIds / onExpandedChange(Set)   controlled, or defaultExpandedIds
 *   onToggle(item, open) a folder opened or closed (load children here)
 *   onOpen(item)        a file was chosen
 *   label               accessible name, default "Files"
 *   loading, error, onRetry, emptyState   alternate states
 */
export function FileTree({
  items = [],
  activeId,
  dirtyIds,
  expandedIds,
  defaultExpandedIds,
  onExpandedChange,
  onToggle,
  onOpen,
  label = 'Files',
  loading = false,
  error,
  onRetry,
  emptyState,
}) {
  const [ownExpanded, setOwnExpanded] = useState(() => new Set(defaultExpandedIds || []));
  const expanded = useMemo(() => (expandedIds ? new Set(expandedIds) : ownExpanded), [expandedIds, ownExpanded]);
  // Hosts often pass a new array each time; compare the contents instead.
  const dirtyKey = Array.from(dirtyIds || []).join('\n');
  const dirty = useMemo(() => new Set(dirtyKey ? dirtyKey.split('\n') : []), [dirtyKey]);
  const rows = useMemo(() => flatten(items, expanded), [items, expanded]);
  const [focusId, setFocusId] = useState(null);
  const treeRef = useRef(null);
  const sidebar = useContext(SidebarContext);
  const typeahead = useRef({ text: '', time: 0 });

  const tabStopId =
    (focusId && rows.some((r) => r.item.id === focusId) && focusId) ||
    (activeId && rows.some((r) => r.item.id === activeId) && activeId) ||
    (rows[0] && rows[0].item.id);

  const setExpanded = useCallback(
    (item, open) => {
      const next = new Set(expanded);
      if (open) next.add(item.id);
      else next.delete(item.id);
      if (!expandedIds) setOwnExpanded(next);
      if (onExpandedChange) onExpandedChange(next);
      if (onToggle) onToggle(item, open);
    },
    [expanded, expandedIds, onExpandedChange, onToggle]
  );

  const focusRow = (id) => {
    setFocusId(id);
    const el = treeRef.current && treeRef.current.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (el) el.focus();
  };

  const activate = (row) => {
    if (row.isFolder) setExpanded(row.item, !row.open);
    else {
      if (onOpen) onOpen(row.item);
      // In a narrow window the sidebar covers the note that was just opened.
      if (sidebar) sidebar.onNavigate();
    }
  };

  // Rows get one stable object that always calls the latest handlers.
  const latest = useRef(null);
  useLayoutEffect(() => {
    latest.current = { activate, focused: setFocusId };
  });
  const [actions] = useState(() => ({
    activate: (row) => latest.current.activate(row),
    focused: (id) => latest.current.focused(id),
  }));

  const onKeyDown = (event) => {
    const index = rows.findIndex((r) => r.item.id === (document.activeElement && document.activeElement.dataset.id));
    if (index === -1) return;
    const row = rows[index];
    let handled = true;
    switch (event.key) {
      case 'ArrowDown':
        if (index < rows.length - 1) focusRow(rows[index + 1].item.id);
        break;
      case 'ArrowUp':
        if (index > 0) focusRow(rows[index - 1].item.id);
        break;
      case 'ArrowRight':
        if (row.isFolder && !row.open) setExpanded(row.item, true);
        else if (row.isFolder && row.open && rows[index + 1] && rows[index + 1].parentId === row.item.id) focusRow(rows[index + 1].item.id);
        break;
      case 'ArrowLeft':
        if (row.isFolder && row.open) setExpanded(row.item, false);
        else if (row.parentId) focusRow(row.parentId);
        break;
      case 'Home':
        focusRow(rows[0].item.id);
        break;
      case 'End':
        focusRow(rows[rows.length - 1].item.id);
        break;
      case 'Enter':
      case ' ':
        activate(row);
        break;
      default:
        handled = false;
        // Type a name to jump to it.
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          const now = Date.now();
          const state = typeahead.current;
          state.text = now - state.time > 600 ? event.key.toLowerCase() : state.text + event.key.toLowerCase();
          state.time = now;
          const ordered = [...rows.slice(index + 1), ...rows.slice(0, index + 1)];
          const starting = (text) => ordered.find((r) => r.item.name.toLowerCase().startsWith(text));
          // Pressing one letter repeatedly steps through the names that start with it.
          const repeated = /^(.)\1+$/.test(state.text) ? state.text[0] : null;
          const match = starting(state.text) || (repeated && starting(repeated));
          if (match) {
            focusRow(match.item.id);
            handled = true;
          }
        }
    }
    if (handled) event.preventDefault();
  };

  if (error) {
    return (
      <div className="mdn-tree__message" role="alert">
        <p>{error}</p>
        {onRetry && (
          <button type="button" className="mdn-button" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    );
  }
  if (loading && items.length === 0) {
    return (
      <div className="mdn-tree__message" role="status">
        <Icon icon={LoaderCircle} size={14} className="mdn-spin" />
        <span>Loading notes…</span>
      </div>
    );
  }
  if (items.length === 0) return emptyState || null;

  const depth = rows.reduce((max, row) => Math.max(max, row.level), 1);
  return (
    <ul className="mdn-tree" role="tree" aria-label={label} ref={treeRef} onKeyDown={onKeyDown} style={{ '--depth': depth - 1 }}>
      {rows.map((row) => (
        <TreeRow
          key={row.item.id}
          row={row}
          active={row.item.id === activeId}
          dirty={dirty.has(row.item.id)}
          // The host reads folders on demand: an open folder without children is still loading.
          pending={!!row.item.loading || (loading && row.open && !Array.isArray(row.item.children))}
          tabStop={row.item.id === tabStopId}
          actions={actions}
        />
      ))}
    </ul>
  );
}

/** Collapse every folder: pass the result to expandedIds. */
export const collapseAll = () => new Set();
