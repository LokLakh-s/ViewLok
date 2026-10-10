// Each controller's player number and battery, in the desktop app on Linux (a Steam Deck; a member's ticket, 12/12/2026,
// the administrator's choice of 28/12/2026). Shown by ui/PadBadge.tsx: the one in hand at the foot of the sidebar and
// with the player's controls (TV mode), all of them in Réglages › Manette.
//
// The number: the lowest free one when a controller comes; it keeps it while it is there, and takes it again when it
// comes back (its battery changed) if no other has it.
// The battery: the desktop app reads it (desktop/pads.js: the Gamepad API has none), by maker and product. Several
// controllers of one model: the first connected is the first given. Not as many batteries as controllers of that model
// (one on a cable), or Steam Input's pad without a word on what it stands for: none is shown, never another's.

import { useSyncExternalStore } from 'react';
import { isSteamInputPad, padMaker, type PadState, type SortedPad } from './gamepad';

/** What the desktop app says of the controllers (desktop/pads.js). */
export interface ControllersInfo {
  batteries: readonly { vendor: string; product: string; level: number; exact: boolean; charging: boolean }[];
  /** What each of Steam Input's pads stands for, by its slot (« … pad 0 »). */
  steam: readonly { slot: number; vendor: string; product: string; name: string }[];
}

export interface PadStatus {
  key: string;
  number: number;
  /** The controller's own name, behind Steam Input's pad too. */
  name: string;
  /** Null: not known. */
  battery: { level: number; exact: boolean; charging: boolean } | null;
  inHand: boolean;
}

/** Numbers the pads read, call after call; gives them in the order they came. */
export function createPadNumbers() {
  let here: { key: string; id: string; number: number }[] = [];
  /** The number each controller gone had, by its id: the last gone first. */
  const gone: { id: string; number: number }[] = [];
  return (pads: readonly { key: string; id: string }[]): readonly { key: string; number: number }[] => {
    for (const p of here) if (!pads.some((q) => q.key === p.key)) gone.unshift({ id: p.id, number: p.number });
    gone.splice(16);
    here = here.filter((p) => pads.some((q) => q.key === p.key));
    for (const { key, id } of pads) {
      if (here.some((p) => p.key === key)) continue;
      const free = (n: number) => !here.some((p) => p.number === n);
      const back = gone.findIndex((g) => g.id === id && free(g.number));
      let number = back >= 0 ? gone.splice(back, 1)[0]!.number : 1;
      while (!free(number)) number++;
      here.push({ key, id, number });
    }
    return here;
  };
}

/** The controller itself: what Steam Input's pad stands for, or the pad's own maker, product and name. */
function controllerOf(pad: PadState, info: ControllersInfo | null): { model: string | null; name: string } {
  const own = padMaker(pad.id);
  if (!isSteamInputPad(pad)) return { model: own.vendor && own.product ? `${own.vendor}:${own.product}` : null, name: own.name };
  const slot = /\bpad (\d+)/i.exec(pad.id ?? '')?.[1];
  const real = slot === undefined ? undefined : info?.steam.find((s) => s.slot === Number(slot));
  return real ? { model: `${real.vendor}:${real.product}`, name: real.name || own.name } : { model: null, name: own.name };
}

/** Every pad read, in the order they came: its number, its name, its battery, whether it is in hand. */
export function padStatuses(
  pads: readonly SortedPad[], numbers: readonly { key: string; number: number }[], info: ControllersInfo | null, inHand: string | null,
): PadStatus[] {
  const found = numbers.flatMap(({ key, number }) => {
    const p = pads.find((q) => q.key === key);
    return p ? [{ key, number, ...controllerOf(p.pad, info) }] : [];
  });
  return found.map(({ key, number, model, name }) => {
    const same = found.filter((p) => model && p.model === model);
    const batteries = info?.batteries.filter((b) => `${b.vendor}:${b.product}` === model) ?? [];
    const b = same.length === batteries.length ? batteries[same.findIndex((p) => p.key === key)] : undefined;
    return { key, number, name, battery: b ? { level: b.level, exact: b.exact, charging: b.charging } : null, inHand: key === inHand };
  });
}

/** The one to show where only one fits: in hand (else the first); none when there is nothing to say of it. */
export function shownPad(statuses: readonly PadStatus[]): PadStatus | null {
  const p = statuses.find((s) => s.inHand) ?? statuses[0] ?? null;
  return p && (p.battery || statuses.length > 1) ? p : null;
}

/** Asked again: every minute; every 2 s for a while after a controller came (Linux gives its battery a moment later). */
const EVERY_MS = 60_000;
const SOON_MS = 2000;
const SOON_FOR_MS = 9000;

type Asked = () => Promise<ControllersInfo | null>;

/** What the pads' readers feed at each frame (`note`), and what shows them reads. */
export function createPadStatus(ask: Asked | null, now: () => number) {
  const number = createPadNumbers();
  const listeners = new Set<() => void>();
  let statuses: readonly PadStatus[] = [];
  let info: ControllersInfo | null = null;
  let used: readonly SortedPad[] = [];
  let seen = '';
  let changedAt = -Infinity;
  let askedAt = -Infinity;
  let asking = false;
  let hand: string | null = null;

  function publish() {
    const next = padStatuses(used, number(used.map((p) => ({ key: p.key, id: p.pad.id ?? '' }))), info, hand);
    if (JSON.stringify(next) === JSON.stringify(statuses)) return;
    statuses = next;
    for (const l of listeners) l();
  }

  return {
    /** The pads as read now, and the key of the one in hand. Nothing without the desktop app's answer (another system). */
    note(pads: readonly SortedPad[], inHand: string | null): void {
      if (!ask) return;
      const t = now();
      const read = pads.filter((p) => p.use === 'used');
      const keys = read.map((p) => p.key).join('\n');
      if (keys !== seen || inHand !== hand) {
        if (keys !== seen) changedAt = t;
        seen = keys;
        used = read;
        hand = inHand;
        publish();
      }
      if (!read.length || asking || t - askedAt < (t - changedAt < SOON_FOR_MS ? SOON_MS : EVERY_MS)) return;
      askedAt = t;
      asking = true;
      ask().then((answer) => { info = answer; publish(); }, () => {}).finally(() => { asking = false; });
    },
    get: () => statuses,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
  };
}

const bridge = (globalThis as { lokviewDesktop?: { controllers?: Asked } }).lokviewDesktop;
/** This page's. */
export const padStatus = createPadStatus(typeof bridge?.controllers === 'function' ? bridge.controllers : null, () => performance.now());

export const usePadStatuses = (): readonly PadStatus[] => useSyncExternalStore(padStatus.subscribe, padStatus.get, padStatus.get);
