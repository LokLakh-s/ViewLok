// Where the apps to install and their updates come from: this server's answer (GET /apps: the project's releases,
// gateway/src/releases.ts), or a brick that publishes them elsewhere (bricks/types.ts, AppsSource).

import { brickApps } from '@/bricks/installed';
import type { AppFile, AppsSource } from '@/bricks/types';
import { parseApps } from './apps';
import { gatewayUrl } from './config';

const serverApps: AppsSource = {
  async published(signal) {
    const res = await fetch(`${gatewayUrl()}/apps`, { signal, headers: { accept: 'application/json' } });
    return res.ok ? parseApps(await res.json()) : {};
  },
};

export const appsSource = (): AppsSource => brickApps() ?? serverApps;

/** The Android app published now; null when it cannot be told. */
export async function publishedAndroid(): Promise<AppFile | null> {
  try {
    return (await appsSource().published()).android ?? null;
  } catch {
    return null;
  }
}
