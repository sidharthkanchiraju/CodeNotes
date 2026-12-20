// The collapsible output panel under a code block.

import React, { useId } from 'react';
import { ChevronRight, CircleCheck, CircleX, Eraser, LoaderCircle, Square, Clock } from 'lucide-react';
import { Icon } from './Icon.js';
import { IconButton } from './IconButton.js';

export function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.max(1, Math.round(ms))} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.round((ms % 60000) / 1000);
  return `${minutes} min ${seconds} s`;
}

const STATUS = {
  running: { icon: LoaderCircle, label: 'Running…', tone: 'muted', spin: true },
  success: { icon: CircleCheck, label: 'Completed', tone: 'success' },
  error: { icon: CircleX, label: 'Failed', tone: 'danger' },
  cancelled: { icon: Square, label: 'Stopped', tone: 'muted' },
  timeout: { icon: Clock, label: 'Timed out', tone: 'danger' },
};

/**
 * Props:
 *   status: 'running' | 'success' | 'error' | 'cancelled' | 'timeout'
 *   stdout, stderr, error: strings
 *   exitCode, durationMs: numbers (optional)
 *   open: boolean, onToggle(), onClear()
 */
export function CodeOutput({ status, stdout = '', stderr = '', error, exitCode, durationMs, open = true, onToggle, onClear }) {
  const bodyId = useId();
  const info = STATUS[status] || STATUS.success;
  let label = info.label;
  if (status === 'error' && typeof exitCode === 'number') label = `Exited with code ${exitCode}`;
  const duration = status !== 'running' ? formatDuration(durationMs) : '';
  const hasText = !!(stdout || stderr || error);

  return (
    <div className="mdn-output" data-status={status}>
      <div className="mdn-output__bar">
        <button
          type="button"
          className="mdn-output__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onToggle}
        >
          <Icon icon={ChevronRight} size={13} className="mdn-output__chevron" />
          Output
        </button>
        <span className="mdn-output__status" data-tone={info.tone} role="status">
          <Icon icon={info.icon} size={13} className={info.spin ? 'mdn-spin' : undefined} />
          <span>{label}</span>
        </span>
        {duration && <span className="mdn-output__meta">{duration}</span>}
        <span className="mdn-output__spacer" />
        {onClear && status !== 'running' && (
          <IconButton icon={Eraser} iconSize={13} size="sm" label="Clear output" tooltipPlacement="top" keepFocus onClick={onClear} />
        )}
      </div>
      <div className="mdn-output__body" id={bodyId} hidden={!open}>
        {!hasText && status === 'running' && <div className="mdn-output__empty">Waiting for output…</div>}
        {!hasText && status !== 'running' && <div className="mdn-output__empty">No output</div>}
        {stdout && <div className="mdn-output__stream">{stdout.replace(/\n$/, '')}</div>}
        {stderr && <div className="mdn-output__stream mdn-output__stream--error">{stderr.replace(/\n$/, '')}</div>}
        {error && <div className="mdn-output__stream mdn-output__stream--error">{error}</div>}
      </div>
    </div>
  );
}
