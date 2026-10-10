// The last "Stopped" report on its way: Jellyfin saves where the member stopped when it
// handles it (it took 1.5 s to answer in the real test). A page shown again after the
// player waits for it before loading, so "Reprendre à …" says the right time.

let pending: Promise<unknown> = Promise.resolve();

export function trackStop(report: Promise<unknown>): void {
  pending = report;
}

/** Once the last Stopped is answered (or failed), or after `maxMs` anyway. */
export function afterLastStop(maxMs = 3000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => { timer = setTimeout(resolve, maxMs); });
  return Promise.race([pending.then(() => undefined, () => undefined), late]).finally(() => clearTimeout(timer));
}
