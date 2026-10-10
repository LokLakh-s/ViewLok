// What nothing caught, in the native app: React Native's global handler (an error thrown anywhere; fatal ones
// stop the app - the report leaves first, 3 s at most) and, in a release build, Hermes's unhandled rejections.

import { reportProblem } from '.';
import { worthReporting } from './filter';

type Handler = (error: unknown, isFatal?: boolean) => void;
const g = globalThis as unknown as {
  ErrorUtils?: { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void };
  HermesInternal?: { enablePromiseRejectionTracker?(o: { allRejections: boolean; onUnhandled(id: number, rejection: unknown): void }): void };
};

let installed = false;

export function installGlobalReporting(): void {
  const utils = g.ErrorUtils;
  if (installed || !utils) return;
  installed = true;
  const previous = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    const sent = reportProblem(isFatal ? 'crash' : 'error', error, { fatal: isFatal === true });
    if (!isFatal) {
      previous(error, isFatal);
      return;
    }
    void Promise.race([sent, new Promise((resolve) => setTimeout(resolve, 3000))]).then(() => previous(error, isFatal));
  });
  // In development React Native tracks them itself (its warnings): only the release builds.
  if (!__DEV__) {
    g.HermesInternal?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (_id, rejection) => {
        if (worthReporting(rejection)) void reportProblem('error', rejection, { unhandled: 'promise' });
      },
    });
  }
}
