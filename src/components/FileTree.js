// File explorer tree with full keyboard support (WAI-ARIA tree pattern).
//
// The tree never touches the filesystem. The host passes items and loads
// folder contents when onToggle reports a folder opening.

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ChevronRight, LoaderCircle } from 'lucide-react';
import { Icon } from './Icon.js';
import { cx } from './IconButton.js';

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
  const dirty = useMemo(() => new Set(dirtyIds || []), [dirtyIds]);
  const rows = useMemo(() => flatten(items, expanded), [items, expanded]);
  const [focusId, setFocusId] = useState(null);
  const treeRef = useRef(null);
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
    else if (onOpen) onOpen(row.item);
  };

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
          const match = ordered.find((r) => r.item.name.toLowerCase().startsWith(state.text));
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

  return (
    <ul className="mdn-tree" role="tree" aria-label={label} ref={treeRef} onKeyDown={onKeyDown}>
      {rows.map((row) => {
        const { item, level, isFolder, open } = row;
        const [base, ext] = splitName(item.name, isFolder);
        const active = item.id === activeId;
        return (
          <li
            key={item.id}
            role="treeitem"
            data-id={item.id}
            aria-level={level}
            aria-setsize={row.setSize}
            aria-posinset={row.posInSet}
            aria-expanded={isFolder ? open : undefined}
            aria-selected={active}
            aria-current={active ? 'page' : undefined}
            aria-busy={item.loading || undefined}
            tabIndex={item.id === tabStopId ? 0 : -1}
            className={cx('mdn-tree__row', active && 'is-active', isFolder && 'is-folder')}
            style={{ '--level': level - 1 }}
            title={item.name}
            onFocus={() => setFocusId(item.id)}
            onClick={() => activate(row)}
          >
            {Array.from({ length: level - 1 }, (_, i) => (
              <span key={i} className="mdn-tree__guide" style={{ '--guide': i }} aria-hidden="true" />
            ))}
            {isFolder ? (
              <Icon
                icon={item.loading ? LoaderCircle : ChevronRight}
                size={13}
                className={cx('mdn-tree__chevron', item.loading && 'mdn-spin')}
              />
            ) : (
              <span className="mdn-tree__spacer" aria-hidden="true" />
            )}
            <span className="mdn-tree__name">
              {base}
              {ext && <span className="mdn-tree__ext">{ext}</span>}
            </span>
            {dirty.has(item.id) && (
              <span className="mdn-tree__dirty" role="img" aria-label="Unsaved changes" />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Collapse every folder: pass the result to expandedIds. */
export const collapseAll = () => new Set();
