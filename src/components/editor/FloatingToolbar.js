// Formatting toolbar that appears above a text selection.
//
// It stays mounted (hidden) so its buttons keep a stable order in the DOM;
// it only becomes visible and reachable when there is a selection, or when
// Alt+F10 moves focus to it. Arrow keys move between buttons; Escape returns
// to the editor.

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Editor, Path, Range } from 'slate';
import { ReactEditor, useFocused, useSlate } from 'slate-react';
import {
  Bold,
  Code,
  CodeXml,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Strikethrough,
  TextQuote,
} from 'lucide-react';
import { Icon } from '../Icon.js';
import { cx, tooltipText } from '../IconButton.js';
import { matchesShortcut, toAriaKeyShortcuts } from '../platform.js';
import { BLOCK, MARK } from './schema.js';
import { getActiveMarks, getEnclosingCodeBlock, getSelectionBlockType, toggleBlock, toggleMark, trimHangingRange } from './commands.js';
import { SHORTCUTS } from './keyboard.js';
import { restoreEditorSelection } from './focus.js';

// The first seven buttons keep the order of the original toolbar
// (bold, italic, strikethrough, H1, H2, H3, code block).
export const TOOLBAR_GROUPS = [
  [
    { id: 'bold', label: 'Bold', icon: Bold, shortcut: SHORTCUTS.bold, mark: MARK.BOLD },
    { id: 'italic', label: 'Italic', icon: Italic, shortcut: SHORTCUTS.italic, mark: MARK.ITALIC },
    { id: 'strikethrough', label: 'Strikethrough', icon: Strikethrough, shortcut: SHORTCUTS.strikethrough, mark: MARK.STRIKETHROUGH },
  ],
  [
    { id: 'heading1', label: 'Heading 1', icon: Heading1, shortcut: SHORTCUTS.heading1, block: BLOCK.HEADING_1 },
    { id: 'heading2', label: 'Heading 2', icon: Heading2, shortcut: SHORTCUTS.heading2, block: BLOCK.HEADING_2 },
    { id: 'heading3', label: 'Heading 3', icon: Heading3, shortcut: SHORTCUTS.heading3, block: BLOCK.HEADING_3 },
  ],
  [
    { id: 'codeBlock', label: 'Code block', icon: CodeXml, shortcut: SHORTCUTS.codeBlock, block: BLOCK.CODE },
    { id: 'inlineCode', label: 'Inline code', icon: Code, shortcut: SHORTCUTS.inlineCode, mark: MARK.CODE },
  ],
  [
    { id: 'quote', label: 'Quote', icon: TextQuote, shortcut: SHORTCUTS.quote, block: BLOCK.QUOTE },
    { id: 'bulletedList', label: 'Bulleted list', icon: List, shortcut: SHORTCUTS.bulletedList, block: BLOCK.BULLETED_LIST },
    { id: 'numberedList', label: 'Numbered list', icon: ListOrdered, shortcut: SHORTCUTS.numberedList, block: BLOCK.NUMBERED_LIST },
  ],
];

const GROUP_LABELS = ['Text style', 'Headings', 'Code', 'Blocks'];
const ITEMS = TOOLBAR_GROUPS.flat();
const GAP = 8;
const EDGE = 8;

/** Client rects of a range, or of its block when the range has none (an empty line). */
function rectsOf(editor, range) {
  const rects = Array.from(ReactEditor.toDOMRange(editor, range).getClientRects());
  if (rects.length) return rects;
  return [ReactEditor.toDOMNode(editor, Editor.node(editor, Range.start(range).path)[0]).getBoundingClientRect()];
}

/**
 * The first and last line of the selection. Only the first and last block are
 * measured: asking for every rectangle of a long selection is slow.
 */
function selectionEdges(editor) {
  const range = trimHangingRange(editor, editor.selection);
  if (!range) return null;
  try {
    const [start, end] = Range.edges(range);
    if (Path.equals(start.path, end.path)) {
      const rects = rectsOf(editor, range);
      return { first: rects[0], last: rects[rects.length - 1] };
    }
    const first = rectsOf(editor, { anchor: start, focus: Editor.end(editor, start.path) });
    const last = rectsOf(editor, { anchor: Editor.start(editor, end.path), focus: end });
    return { first: first[0], last: last[last.length - 1] };
  } catch (error) {
    return null;
  }
}

/** The visible part of the note: the box of its nearest scrolling ancestor. */
function viewportOf(element) {
  for (let el = element.parentElement; el; el = el.parentElement) {
    if (/(auto|scroll)/.test(window.getComputedStyle(el).overflowY)) {
      const { top, bottom } = el.getBoundingClientRect();
      return { top, bottom };
    }
  }
  return { top: 0, bottom: window.innerHeight };
}

/**
 * Where to put the toolbar: above the selection, else below it, else at the
 * top of the visible area when the selection fills it. Null when the
 * selection is scrolled out of view.
 */
export function placeToolbar({ first, last }, height, view) {
  if (last.bottom <= view.top || first.top >= view.bottom) return null;
  const above = first.top - height - GAP;
  if (above >= view.top) return { top: above, placement: 'top' };
  const below = last.bottom + GAP;
  if (below + height <= view.bottom) return { top: below, placement: 'bottom' };
  return { top: view.top + EDGE, placement: 'bottom' };
}

export function FloatingToolbar({ enabled = true }) {
  const editor = useSlate();
  const focused = useFocused();
  const ref = useRef(null);
  const [pointerDown, setPointerDown] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState(null);
  const [tick, setTick] = useState(0);
  // Bumped by Alt+F10; the toolbar takes focus once it is visible.
  const [focusRequest, setFocusRequest] = useState(0);
  const focusHandled = useRef(0);

  const { selection } = editor;
  // The selection can briefly point at nodes that no longer exist (for example
  // while App.js swaps in another document), so read it defensively.
  const safe = (fn, fallback) => {
    try {
      return fn();
    } catch (error) {
      return fallback;
    }
  };
  const expanded = safe(() => {
    if (!selection || Range.isCollapsed(selection)) return false;
    // Reading the text only matters for a selection within one block (it may be
    // empty). Across blocks there is always something to format.
    return !Path.equals(selection.anchor.path, selection.focus.path) || Editor.string(editor, selection) !== '';
  }, false);
  const inCode = safe(() => !!selection && !!getEnclosingCodeBlock(editor), false);
  const visible = enabled && !!selection && !inCode && (hasFocus || pinned || (focused && expanded && !pointerDown));

  // Hide while the pointer is selecting; show after release.
  useEffect(() => {
    const down = (event) => {
      if (ref.current && ref.current.contains(event.target)) return;
      setPointerDown(true);
      setPinned(false);
    };
    const up = () => setPointerDown(false);
    document.addEventListener('mousedown', down, true);
    document.addEventListener('mouseup', up, true);
    return () => {
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('mouseup', up, true);
    };
  }, []);

  // Reposition on scroll and resize.
  useEffect(() => {
    if (!visible) return undefined;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTick((t) => t + 1));
    };
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [visible]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!visible || !el) {
      setPosition(null);
      return;
    }
    const edges = selectionEdges(editor);
    const root = safe(() => ReactEditor.toDOMNode(editor, editor), null);
    if (!edges || !root) {
      setPosition(null);
      return;
    }
    const { offsetWidth: width, offsetHeight: height } = el;
    const place = placeToolbar(edges, height, viewportOf(root));
    if (!place) {
      setPosition(null);
      return;
    }
    // Keep the toolbar over the editor column (not over the sidebar), unless
    // the column is narrower than the toolbar.
    let minLeft = EDGE;
    let maxLeft = window.innerWidth - width - EDGE;
    const bounds = root.getBoundingClientRect();
    if (bounds.width >= width) {
      minLeft = Math.max(minLeft, bounds.left);
      maxLeft = Math.min(maxLeft, bounds.right - width);
    }
    const center = edges.first.left + edges.first.width / 2;
    const left = Math.max(minLeft, Math.min(center - width / 2, maxLeft));
    setPosition({ top: Math.round(place.top), left: Math.round(left), placement: place.placement });
  }, [visible, editor, selection, tick]);

  // Alt+F10 moves focus to the toolbar; Escape goes back to the editor.
  useEffect(() => {
    if (!enabled) return undefined;
    const onKeyDown = (event) => {
      if (!matchesShortcut(event, SHORTCUTS.focusToolbar)) return;
      let inside = false;
      try {
        inside = ReactEditor.hasDOMNode(editor, event.target) || (ref.current && ref.current.contains(event.target));
      } catch (error) {
        inside = false;
      }
      if (!inside || !editor.selection || getEnclosingCodeBlock(editor)) return;
      event.preventDefault();
      setPinned(true);
      setFocusRequest((n) => n + 1);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [enabled, editor]);

  // Focus the active button once the toolbar is positioned and visible.
  const shown = visible && !!position;
  useLayoutEffect(() => {
    if (!shown || focusRequest === focusHandled.current || !ref.current) return;
    focusHandled.current = focusRequest;
    const buttons = ref.current.querySelectorAll('button');
    if (buttons[activeIndex]) buttons[activeIndex].focus();
  }, [shown, focusRequest, activeIndex]);

  const returnToEditor = useCallback(() => {
    setPinned(false);
    setHasFocus(false);
    restoreEditorSelection(editor);
  }, [editor]);

  const runItem = useCallback(
    (item) => {
      if (item.mark) toggleMark(editor, item.mark);
      else toggleBlock(editor, item.block);
    },
    [editor]
  );

  const onToolbarKeyDown = (event) => {
    const buttons = Array.from(ref.current.querySelectorAll('button'));
    const index = buttons.indexOf(document.activeElement);
    let next = null;
    if (event.key === 'ArrowRight') next = (index + 1) % buttons.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else if (event.key === 'Escape') {
      event.preventDefault();
      returnToEditor();
      return;
    }
    if (next !== null) {
      event.preventDefault();
      setActiveIndex(next);
      buttons[next].focus();
    }
  };

  const style = position
    ? { top: position.top, left: position.left }
    : { top: -9999, left: -9999 };

  // Button states cost a walk over the selection, so skip it while hidden.
  const marks = visible ? safe(() => getActiveMarks(editor), {}) : {};
  const blockType = visible ? safe(() => getSelectionBlockType(editor), null) : null;

  let index = -1;
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Format text"
      aria-orientation="horizontal"
      className={cx('mdn-floating-toolbar', visible && position && 'is-visible')}
      data-placement={position ? position.placement : undefined}
      style={style}
      onKeyDown={onToolbarKeyDown}
      onFocus={() => setHasFocus(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setHasFocus(false);
          setPinned(false);
        }
      }}
    >
      {TOOLBAR_GROUPS.map((group, g) => (
        <div key={g} className="mdn-floating-toolbar__group" role="group" aria-label={GROUP_LABELS[g]}>
          {group.map((item) => {
            index += 1;
            const i = index;
            const active = item.mark ? marks[item.mark] === true : blockType === item.block;
            return (
              <button
                key={item.id}
                type="button"
                className={cx('mdn-icon-button', 'mdn-icon-button--toolbar', active && 'is-active')}
                aria-label={item.label}
                aria-pressed={active}
                aria-keyshortcuts={toAriaKeyShortcuts(item.shortcut)}
                data-tip={tooltipText(item.label, item.shortcut)}
                data-tip-placement={position && position.placement === 'bottom' ? 'bottom' : 'top'}
                tabIndex={i === activeIndex ? 0 : -1}
                // Act on mouse down so the editor keeps its selection.
                onMouseDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  setActiveIndex(i);
                  runItem(item);
                }}
                // Keyboard activation (Enter or Space) arrives as a click with detail 0.
                onClick={(event) => {
                  if (event.detail === 0) runItem(item);
                }}
              >
                <Icon icon={item.icon} size={15} />
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export const FLOATING_TOOLBAR_ITEMS = ITEMS;
