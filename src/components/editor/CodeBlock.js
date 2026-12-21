// A code block cell: language, Run, Copy, line numbers, highlighting and
// collapsible output.
//
// The text stays in Slate (so editing, undo and selection work as before).
// Highlighting is drawn in a layer behind the transparent editable text, so it
// works without a `decorate` prop on <Editable>.

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Node } from 'slate';
import { useReadOnly, useSlateStatic } from 'slate-react';
import { Check, ChevronDown, CircleAlert, Copy, LoaderCircle, Play, Square } from 'lucide-react';
import { Icon } from '../Icon.js';
import { IconButton, cx } from '../IconButton.js';
import { CodeOutput } from '../CodeOutput.js';
import { RUN_STATUS, useCodeRunner } from './CodeRunner.js';
import { LANGUAGES, getLanguageLabel, normalizeLanguage } from './languages.js';
import { createLineHighlighter } from './syntax.js';
import { setCodeLanguage } from './commands.js';

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext !== false) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    // Fall back below.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (error) {
    ok = false;
  }
  area.remove();
  return ok;
}

const HighlightedLine = memo(function HighlightedLine({ tokens }) {
  return (
    <div className="mdn-code__line">
      {tokens.length === 0
        ? '\u200b'
        : tokens.map((t, i) =>
            t.type === 'plain' ? (
              <React.Fragment key={i}>{t.text}</React.Fragment>
            ) : (
              <span key={i} className={`mdn-tok-${t.type}`}>
                {t.text}
              </span>
            )
          )}
    </div>
  );
});

/** Line numbers as one text node: a long block needs no element per line. */
const Gutter = memo(function Gutter({ count }) {
  return (
    <div className="mdn-code__gutter" contentEditable={false} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => i + 1).join('\n')}
    </div>
  );
});

export function CodeBlock({ attributes, children, element }) {
  const editor = useSlateStatic();
  const readOnly = useReadOnly();
  const runner = useCodeRunner();
  const code = Node.string(element);
  const language = normalizeLanguage(element.language);
  const [highlight] = useState(createLineHighlighter);
  const lines = useMemo(() => highlight(code, language), [highlight, code, language]);
  const canRun = !!runner && typeof runner.run === 'function' && (!runner.supports || runner.supports(language));

  const [result, setResult] = useState(null);
  const [outputOpen, setOutputOpen] = useState(true);
  const [copyState, setCopyState] = useState(null); // 'copied' | 'failed'
  const [announcement, setAnnouncement] = useState('');
  const controller = useRef(null);
  const mounted = useRef(true);
  const copyTimer = useRef(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(copyTimer.current);
      if (controller.current) controller.current.abort();
    };
  }, []);

  const running = result && result.status === RUN_STATUS.RUNNING;

  const run = useCallback(async () => {
    if (!canRun || running) return;
    const abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    controller.current = abort;
    setOutputOpen(true);
    setResult({ status: RUN_STATUS.RUNNING, stdout: '', stderr: '' });
    let next;
    try {
      next = await runner.run(code, { language, signal: abort ? abort.signal : undefined });
    } catch (error) {
      next = { status: RUN_STATUS.ERROR, stdout: '', stderr: '', error: error && error.message ? error.message : String(error) };
    }
    if (!mounted.current || controller.current !== abort) return;
    controller.current = null;
    setResult({ stdout: '', stderr: '', ...next, status: next && next.status ? next.status : RUN_STATUS.ERROR });
  }, [canRun, running, runner, code, language]);

  const stop = useCallback(() => {
    if (controller.current) controller.current.abort();
  }, []);

  const copy = useCallback(async () => {
    const ok = await copyText(code);
    if (!mounted.current) return;
    setCopyState(ok ? 'copied' : 'failed');
    setAnnouncement(ok ? 'Code copied' : 'Could not copy the code');
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => {
      if (!mounted.current) return;
      setCopyState(null);
      setAnnouncement('');
    }, 1600);
  }, [code]);

  const languageLabel = getLanguageLabel(language);
  const showStop = running && runner.canCancel;
  let runLabel = 'Run';
  if (running) runLabel = showStop ? 'Stop' : 'Running…';
  const runAria = showStop ? `Stop running ${languageLabel} code` : running ? `Running ${languageLabel} code` : `Run ${languageLabel} code`;

  return (
    <pre {...attributes} className="mdn-code" data-language={language} spellCheck={false}>
      <div className="mdn-code__header" contentEditable={false}>
        {canRun && (
          <button
            type="button"
            className={cx('mdn-code__run', running && 'is-running')}
            aria-label={runAria}
            aria-disabled={running && !showStop ? true : undefined}
            data-tip={showStop ? 'Stop' : running ? 'Running' : `Run ${languageLabel}`}
            data-tip-placement="top"
            // Keep the caret in the editor; run only on a real click or key press.
            onMouseDown={(event) => event.preventDefault()}
            onClick={showStop ? stop : run}
          >
            {running && !showStop && <Icon icon={LoaderCircle} size={13} className="mdn-spin" />}
            {running && showStop && <Icon icon={Square} size={11} filled />}
            {!running && <Icon icon={Play} size={12} filled />}
            <span>{runLabel}</span>
          </button>
        )}
        <label className="mdn-code__language">
          <span className="mdn-sr-only">Code language</span>
          {/* The select is sized by its longest option, so the visible text is separate. */}
          <span className="mdn-code__language-value" aria-hidden="true">
            {languageLabel}
          </span>
          <select
            value={language}
            disabled={readOnly}
            onChange={(event) => setCodeLanguage(editor, element, event.target.value)}
          >
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
          <Icon icon={ChevronDown} size={12} />
        </label>
        <span className="mdn-code__spacer" />
        <IconButton
          icon={copyState === 'copied' ? Check : copyState === 'failed' ? CircleAlert : Copy}
          iconSize={14}
          label={copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Could not copy' : 'Copy code'}
          tooltipPlacement="top"
          keepFocus
          className={copyState ? `is-${copyState}` : undefined}
          onClick={copy}
        />
        <span className="mdn-sr-only" role="status">
          {announcement}
        </span>
      </div>
      <div className="mdn-code__body">
        <Gutter count={lines.length} />
        <div className="mdn-code__scroller">
          <div className="mdn-code__surface">
            <div className="mdn-code__highlight" contentEditable={false} aria-hidden="true">
              {lines.map((line) => (
                <HighlightedLine key={line.key} tokens={line.tokens} />
              ))}
            </div>
            <code className="mdn-code__text">{children}</code>
          </div>
        </div>
      </div>
      {result && (
        <div contentEditable={false}>
          <CodeOutput
            {...result}
            open={outputOpen}
            onToggle={() => setOutputOpen((open) => !open)}
            onClear={() => setResult(null)}
          />
        </div>
      )}
    </pre>
  );
}
