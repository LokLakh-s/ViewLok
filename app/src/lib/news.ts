// What changed in ViewLok, version by version (Réglages › Nouveautés; asked on
// 17/10/2026). The whole history is public/nouveautes.json: published as it is at /nouveautes.json, and loaded by the app when
// the screen opens (a chunk of its own on the web). Only the newest version's number stays in the app, for
// the dot on the unread news.

import { useEffect, useState } from 'react';
import { persistentStore } from './storage';

export type NewsKind = 'new' | 'better' | 'fixed';
export type NewsText = { fr: string; en: string };
export interface NewsItem { kind: NewsKind; text: NewsText; detail?: NewsText; admin?: boolean }
export interface NewsRelease { version: string; date: string; title?: NewsText; items: NewsItem[] }

/** The newest entry's version: test/news.test.ts checks it is public/nouveautes.json's first. */
export const NEWS_LATEST = '0.101.2';

export const loadNews = async (): Promise<NewsRelease[]> => (await import('../../public/nouveautes.json')).default as NewsRelease[];

/** What a member is shown: the administrators' lines to administrators only; versions left empty dropped. */
export function newsFor(all: readonly NewsRelease[], admin: boolean): NewsRelease[] {
  return all.map((r) => ({ ...r, items: r.items.filter((i) => admin || !i.admin) })).filter((r) => r.items.length);
}

const SEEN = 'lokview.newsSeen';
const listeners = new Set<() => void>();

/** Whether the newest news is unread on this device. */
export const newsUnread = () => persistentStore.get(SEEN) !== NEWS_LATEST;

/** The screen was opened: read, and the dots go. */
export function markNewsRead(): void {
  if (!newsUnread()) return;
  persistentStore.set(SEEN, NEWS_LATEST);
  listeners.forEach((l) => l());
}

/** The dot's state, redrawn when the news is read. */
export function useNewsUnread(): boolean {
  const [unread, setUnread] = useState(newsUnread);
  useEffect(() => {
    const l = () => setUnread(newsUnread());
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return unread;
}
