// What nothing caught, on the web: the page's errors and its promises rejected without a handler.

import { reportProblem } from '.';
import { worthReporting } from './filter';

// The browser's own noise, not the app's: a layout loop warning, a script of another origin without details.
const NOISE = /ResizeObserver loop|^Script error\.?$/;

let installed = false;

export function installGlobalReporting(): void {
  if (installed || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  installed = true;
  window.addEventListener('error', (e) => {
    // A resource that did not load (an image) is not an ErrorEvent, and does not bubble here anyway.
    if (typeof ErrorEvent !== 'undefined' && !(e instanceof ErrorEvent)) return;
    if (NOISE.test(e.message ?? '')) return;
    void reportProblem('crash', e.error ?? e.message, { source: e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : null });
  });
  window.addEventListener('unhandledrejection', (e) => {
    if (worthReporting(e.reason)) void reportProblem('error', e.reason, { unhandled: 'promise' });
  });
}
