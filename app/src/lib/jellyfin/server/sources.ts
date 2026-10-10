// The configurations ViewLok's settings pages edit, each read and written whole (lib/jellyfin/server/form.ts):
// the server's (GET/POST /System/Configuration) and its named parts (/System/Configuration/{key}). One object per
// source, so a page's load does not start over at each render.

import { jellyfin } from '../index';
import { serverApi } from './api';
import type { ConfigSource } from './form';

export const systemSource: ConfigSource = {
  load: (signal) => serverApi.config(jellyfin, signal),
  save: (config) => serverApi.saveConfig(jellyfin, config),
};

const named = new Map<string, ConfigSource>();

/** "branding", "encoding", "network", "metadata", "xbmcmetadata"… */
export function namedSource(key: string): ConfigSource {
  let source = named.get(key);
  if (!source) {
    source = { load: (signal) => serverApi.named(jellyfin, key, signal), save: (config) => serverApi.saveNamed(jellyfin, key, config) };
    named.set(key, source);
  }
  return source;
}
