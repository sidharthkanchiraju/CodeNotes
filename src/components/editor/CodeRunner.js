// How code blocks run code.
//
// A runner is { run, supports, canCancel, runtimeLabel }:
//   run(code, { language, signal }) -> Promise<RunResult>
//   supports(language) -> boolean        hides Run for other languages
//   canCancel: boolean                   shows Stop while running; abort `signal`
//   runtimeLabel: string | undefined     e.g. "Python 3", shown in the status bar
//
// RunResult = {
//   status: 'success' | 'error' | 'cancelled' | 'timeout',
//   stdout: string, stderr: string,
//   exitCode?: number, durationMs?: number, error?: string
// }
//
// The default runner keeps the app's current behaviour (window.api.saveFile
// then window.api.runCommand with python3). Codex can replace it by wrapping
// the editor in <CodeRunnerProvider runner={...}>.

import React, { createContext, useContext } from 'react';
import { normalizeLanguage } from './languages.js';

export const RUN_STATUS = {
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
  CANCELLED: 'cancelled',
  TIMEOUT: 'timeout',
};

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// The legacy runner writes one shared script file, so runs must not overlap.
let queue = Promise.resolve();
const serialize = (task) => {
  const next = queue.then(task, task);
  queue = next.catch(() => {});
  return next;
};

export const legacyPythonRunner = {
  runtimeLabel: undefined,
  canCancel: false,
  supports: (language) => normalizeLanguage(language) === 'python',
  run(code) {
    return serialize(async () => {
      const api = typeof window !== 'undefined' ? window.api : undefined;
      if (!api || typeof api.saveFile !== 'function' || typeof api.runCommand !== 'function') {
        return {
          status: RUN_STATUS.ERROR,
          stdout: '',
          stderr: '',
          error: 'Running code is only available in the desktop app.',
        };
      }
      const started = now();
      try {
        const saved = await api.saveFile('script.py', code);
        if (!saved || !saved.success) {
          return {
            status: RUN_STATUS.ERROR,
            stdout: '',
            stderr: '',
            error: `Could not save the script${saved && saved.error ? `: ${saved.error}` : '.'}`,
            durationMs: now() - started,
          };
        }
        const result = await api.runCommand(`python3 "${saved.path}"`);
        return {
          status: result && result.success ? RUN_STATUS.SUCCESS : RUN_STATUS.ERROR,
          stdout: (result && result.stdout) || '',
          stderr: (result && result.stderr) || '',
          exitCode: result && typeof result.exitCode === 'number' ? result.exitCode : undefined,
          durationMs: now() - started,
        };
      } catch (error) {
        return {
          status: RUN_STATUS.ERROR,
          stdout: '',
          stderr: '',
          error: error && error.message ? error.message : String(error),
          durationMs: now() - started,
        };
      }
    });
  },
};

export const CodeRunnerContext = createContext(legacyPythonRunner);

export function CodeRunnerProvider({ runner, children }) {
  return <CodeRunnerContext.Provider value={runner || legacyPythonRunner}>{children}</CodeRunnerContext.Provider>;
}

export const useCodeRunner = () => useContext(CodeRunnerContext);
