// The catalogue's access for the open session, shared by every screen (the navigation, the
// account menu, Recherche, the catalogue pages): asked once per session token, again on
// "Réessayer" (Settings/Visibility comes from the session's shared answer,
// admin/visibility.ts, asked again only if it failed). Until it is known, entry points
// stay out (no flash of a link that a hidden catalogue would take back). The same two
// answers give the member's settings (settings.ts): reviews, retry, guide, announcement,
// the player's "skip the credits".

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useSession } from '../session';
import { resolveAccess, type CatalogAccess, type Settled } from './access';
import { forgetVisibility, loadVisibility } from './admin/visibility';
import { adminLinks, type AdminLinks } from '../accountLinks';
import { communityLinks, type CommunityLinks } from './links';
import { declareLanguage } from './memberLanguage';
import { memberSettings, type MemberSettings } from './settings';
import type { LanguageSettingDto, VisibilitySettingDto } from './types';
import { jellycrowd, jellycrowdApi } from '.';

interface Snapshot {
  token: string | null;
  access: CatalogAccess;
  /** The two answers, when they came (null: not yet, or failed). */
  language: LanguageSettingDto | null;
  visibility: VisibilitySettingDto | null;
}

const LOADING: CatalogAccess = { kind: 'loading' };
let snapshot: Snapshot = { token: null, access: LOADING, language: null, visibility: null };
let inFlight: AbortController | null = null;
const listeners = new Set<() => void>();

function publish(next: Snapshot): void {
  snapshot = next;
  listeners.forEach((fn) => fn());
}

const settle = <T,>(p: Promise<T>): Promise<Settled<T>> =>
  p.then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }));

async function load(token: string): Promise<void> {
  inFlight?.abort();
  const controller = new AbortController();
  inFlight = controller;
  publish({ token, access: LOADING, language: null, visibility: null });
  void declareLanguage(token);
  const [language, visibility] = await Promise.all([
    settle(jellycrowdApi.language(jellycrowd, controller.signal)),
    // Shared with the admin entry: one call per session (not aborted here, others may wait on it).
    settle(loadVisibility()),
  ]);
  if (controller.signal.aborted) return;
  publish({
    token,
    access: resolveAccess(language, visibility),
    language: language.ok ? language.value ?? null : null,
    visibility: visibility.ok ? visibility.value ?? null : null,
  });
}

/**
 * Asks Settings/Visibility again for the open session and publishes the answer at once,
 * without going back through "loading" (nothing flickers): after an administrator saved the
 * announcement, the navigation's announcement follows, as JellyCrowd's header updates its
 * banner after a save (Web/header.js, openAnnouncementEditor). A failure keeps what was there.
 */
export async function refreshVisibility(): Promise<void> {
  const token = snapshot.token;
  if (!token) return;
  forgetVisibility();
  const visibility = await settle(loadVisibility());
  if (snapshot.token !== token || !visibility.ok) return;
  const language = snapshot.language;
  publish({
    ...snapshot,
    access: language ? resolveAccess({ ok: true, value: language }, visibility) : snapshot.access,
    visibility: visibility.value ?? null,
  });
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};
const read = () => snapshot;

/** The shared snapshot for this session's token, asked if it is not yet. */
function useSnapshot(): { current: Snapshot; token: string | null } {
  const { session } = useSession();
  const token = session?.accessToken ?? null;
  const current = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (token && snapshot.token !== token) void load(token);
  }, [token]);
  return { current, token };
}

export function useCatalogAccess(): { access: CatalogAccess; retry(): void } {
  const { current, token } = useSnapshot();
  const retry = useCallback(() => { if (token) void load(token); }, [token]);
  return { access: current.token === token ? current.access : LOADING, retry };
}

/**
 * The member's settings, once Settings/Language answered (null before, or when JellyCrowd
 * does not answer). Independent of the catalogue's visibility: the player's "skip the
 * credits" works for every member, as JellyCrowd installs it in jellyfin-web.
 */
export function useJellyCrowdSettings(): MemberSettings | null {
  const { current, token } = useSnapshot();
  const fresh = current.token === token;
  const language = fresh ? current.language : null;
  const visibility = fresh ? current.visibility : null;
  return useMemo(() => (language ? memberSettings(language, visibility) : null), [language, visibility]);
}

/**
 * The instance's Discord and support links (links.ts), while JellyCrowd is shown to this
 * member, as its header shows them (Web/header.js: insertHeaderLinks, behind pluginVisible).
 */
export function useCommunityLinks(): CommunityLinks {
  const { current, token } = useSnapshot();
  const language = current.token === token && current.access.kind === 'visible' ? current.language : null;
  return useMemo(() => communityLinks(language), [language]);
}

/** Whether the catalogue's entry points show: visible, or out of order (they then say so). */
export const showsEntryPoints = (a: CatalogAccess) => a.kind === 'visible' || a.kind === 'unavailable';

/**
 * The administrator's « Donner mon avis » and « Soutenir » (lib/accountLinks.ts), whatever the catalogue's visibility:
 * the account menu has them for every member (27/10/2026). None until Settings/Language answered.
 */
export function useAdminAccountLinks(): AdminLinks {
  const { current, token } = useSnapshot();
  const language = current.token === token ? current.language : null;
  return useMemo(() => adminLinks(language), [language]);
}
