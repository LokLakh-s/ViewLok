// The controller's settings (Réglages › Manette, asked 08/12/2026 after a Steam Deck's first test): which input does
// what, and how the buttons are drawn (Xbox, PlayStation, Nintendo). This computer's (the desktop app), kept in the
// page's storage; read at each press, so a change applies at once.
//
// The actions are the TV mode's (ui/TvRemote.tsx; the administrator's choice of 01/12/2026, the right stick's volume
// and B's confirmation added 08/12/2026). Each input does one action at most; an action may have several inputs (the
// cross and the left stick both move). Giving an action a new input takes it from the action that had it, which gets
// the first input of the one changed in exchange: no action is ever left without one (A and B above all).

import { useSyncExternalStore } from 'react';
import { INPUTS, padMaker, type Input, type PadState } from './gamepad';
import { persistentStore, type KeyValueStore } from './storage';

export type PadAction =
  | 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'more' | 'search' | 'home'
  | 'rewind' | 'forward' | 'previous' | 'next' | 'volumeUp' | 'volumeDown' | 'mute';

/** The actions everywhere, then the player's (Réglages › Manette, in this order). */
export const PAD_ACTIONS_EVERYWHERE: readonly PadAction[] = ['up', 'down', 'left', 'right', 'ok', 'back', 'more', 'search', 'home'];
export const PAD_ACTIONS_PLAYER: readonly PadAction[] = ['rewind', 'forward', 'previous', 'next', 'volumeUp', 'volumeDown', 'mute'];
export const PAD_ACTIONS: readonly PadAction[] = [...PAD_ACTIONS_EVERYWHERE, ...PAD_ACTIONS_PLAYER];

export type PadBindings = Record<PadAction, Input[]>;

export const DEFAULT_BINDINGS: Readonly<PadBindings> = Object.freeze({
  up: ['dpadUp', 'lsUp'], down: ['dpadDown', 'lsDown'], left: ['dpadLeft', 'lsLeft'], right: ['dpadRight', 'lsRight'],
  ok: ['a'], back: ['b'], more: ['x'], search: ['y'], home: ['menu'],
  rewind: ['l2'], forward: ['r2'], previous: ['l1'], next: ['r1'],
  volumeUp: ['rsUp'], volumeDown: ['rsDown'], mute: ['r3'],
});

/** The action an input does (none: nothing). */
export function actionOf(input: Input, bindings: PadBindings): PadAction | null {
  for (const action of PAD_ACTIONS) if (bindings[action].includes(input)) return action;
  return null;
}

/**
 * `action` on `input` now, as its first input (the one Réglages › Manette changes): the action that had `input` loses
 * it, and gets the replaced input if it is left with none.
 */
export function assignInput(bindings: PadBindings, action: PadAction, input: Input): PadBindings {
  const out = Object.fromEntries(PAD_ACTIONS.map((a) => [a, [...bindings[a]]])) as PadBindings;
  const owner = actionOf(input, bindings);
  if (owner === action) {
    out[action] = [input, ...out[action].filter((i) => i !== input)];
    return out;
  }
  const replaced = out[action][0];
  out[action] = [input, ...out[action].slice(1)];
  if (owner) {
    out[owner] = out[owner].filter((i) => i !== input);
    if (!out[owner].length && replaced) out[owner] = [replaced];
  }
  return out;
}

/** Stored bindings, checked: an unknown input or action dropped, each input once, an action left empty as by default. */
export function parseBindings(raw: string | null): PadBindings {
  const out = Object.fromEntries(PAD_ACTIONS.map((a) => [a, [...DEFAULT_BINDINGS[a]]])) as PadBindings;
  if (!raw) return out;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return out; }
  if (!data || typeof data !== 'object') return out;
  const known = new Set<string>(INPUTS);
  const taken = new Set<string>();
  const stored = data as Record<string, unknown>;
  for (const action of PAD_ACTIONS) {
    const list = stored[action];
    if (!Array.isArray(list)) continue;
    const inputs = list.filter((i): i is Input => typeof i === 'string' && known.has(i) && !taken.has(i));
    for (const i of inputs) taken.add(i);
    out[action] = inputs;
  }
  // An action left empty (or whose default input another took): its default inputs still free, else nothing.
  for (const action of PAD_ACTIONS) {
    if (out[action].length) continue;
    out[action] = DEFAULT_BINDINGS[action].filter((i) => !taken.has(i));
    for (const i of out[action]) taken.add(i);
  }
  return out;
}

/** How the buttons are drawn: Automatique follows the controller (Sony's, Nintendo's; Xbox otherwise, a Steam Deck's). */
export type PadStyleChoice = 'auto' | 'xbox' | 'playstation' | 'nintendo';
export type PadStyle = Exclude<PadStyleChoice, 'auto'>;

/** A controller's style by its maker. */
export function styleOfPad(pad: PadState | null | undefined): PadStyle {
  const { vendor, name } = padMaker(pad?.id);
  if (vendor === '054c' || /dualsense|dualshock|playstation|sony/i.test(name)) return 'playstation';
  if (vendor === '057e' || /nintendo|switch|joy-con/i.test(name)) return 'nintendo';
  return 'xbox';
}

export const resolveStyle = (choice: PadStyleChoice, pad: PadState | null | undefined): PadStyle => (choice === 'auto' ? styleOfPad(pad) : choice);

// ---- this computer's

const BINDINGS_KEY = 'lokview.pad.bindings';
const STYLE_KEY = 'lokview.pad.style';

interface PadSettings {
  bindings: PadBindings;
  style: PadStyleChoice;
  /** The last pad used (its maker gives Automatique's style). */
  lastPad: PadState | null;
}

function load(store: KeyValueStore): PadSettings {
  const style = store.get(STYLE_KEY);
  return {
    bindings: parseBindings(store.get(BINDINGS_KEY)),
    style: style === 'xbox' || style === 'playstation' || style === 'nintendo' ? style : 'auto',
    lastPad: null,
  };
}

let current: PadSettings | null = null;
const listeners = new Set<() => void>();
const settings = (): PadSettings => (current ??= load(persistentStore));
function change(next: PadSettings) {
  current = next;
  for (const l of listeners) l();
}

export const padBindings = (): PadBindings => settings().bindings;

export function setPadBindings(bindings: PadBindings, store: KeyValueStore = persistentStore): void {
  const isDefault = PAD_ACTIONS.every((a) => bindings[a].join() === DEFAULT_BINDINGS[a].join());
  if (isDefault) store.remove(BINDINGS_KEY); else store.set(BINDINGS_KEY, JSON.stringify(bindings));
  change({ ...settings(), bindings });
}

export function setPadStyle(style: PadStyleChoice, store: KeyValueStore = persistentStore): void {
  if (style === 'auto') store.remove(STYLE_KEY); else store.set(STYLE_KEY, style);
  change({ ...settings(), style });
}

/** The pad last pressed (TvRemote, Réglages › Manette): Automatique's style follows it. */
export function notePadUsed(pad: PadState): void {
  const was = settings().lastPad;
  if (was && was.id === pad.id) return;
  change({ ...settings(), lastPad: { id: pad.id, mapping: pad.mapping, buttons: [], axes: [] } });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The settings, live (a change draws again). */
export function usePadSettings(): PadSettings & { styleShown: PadStyle } {
  const s = useSyncExternalStore(subscribe, settings, settings);
  return { ...s, styleShown: resolveStyle(s.style, s.lastPad) };
}

// ---- Réglages › Manette waiting for a button: the TV mode then does nothing with it.

let capturing = false;
export const padCapturing = () => capturing;
export function setPadCapturing(on: boolean): void { capturing = on; }
