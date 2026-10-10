// The controller in the TV mode (lib/tvMode.ts): Chromium's Gamepad API, read at each frame by ui/TvRemote.tsx (and by
// Réglages › Manette, ui/prefs/ControllerScreen.tsx), made into the inputs pressed; lib/padSettings.ts turns them into
// the member's actions. Pure: the pads' state and a clock in.
//
// Which pads count (a Steam Deck's first test, 06/12/2026: the cross "inverted", the stick's downs taken as sides): only
// the pads Chromium maps to the "standard" layout (https://w3c.github.io/gamepad/#remapping), whose buttons have known
// places; a pad without it reads its buttons in any order. And when Steam Input's own pad is there (Valve's virtual
// gamepad, 28de:11ff, the layout chosen in Steam applied), it alone: the Deck's built-in controls can show too
// (28de:1205, read raw, without that layout), and the two together pressed what the member never asked.
//
// Pads connected beside the Deck (the same member, 12/12/2026: a Wii U Pro Controller over Bluetooth no longer read):
//   - one Chromium has no layout for but whose order is known (KNOWN_LAYOUTS) is put in the standard one;
//   - with Steam Input's pad there, another one is left aside only if Steam relays it: its press comes on Steam's pad too
//     (ECHO_MS). Pressed alone, it is one Steam does not handle, and it is read as well, until Steam echoes it.
// Every pad read acts, several at once; one connected or woken later is read from its first press.
//
// The sticks (the same test): a direction is taken only well inside its quarter (not near a diagonal), past 55 %; it
// stays until the stick comes back under 30 % (no drift to a side as it moves); let go, the stick's spring overshooting
// the other way is not a press. Held, a move repeats as a remote's key does (after 400 ms, then every 120 ms), and so do
// the triggers (seeking) and the right stick (the volume).

export type Input =
  | 'a' | 'b' | 'x' | 'y' | 'l1' | 'r1' | 'l2' | 'r2' | 'view' | 'menu' | 'l3' | 'r3'
  | 'dpadUp' | 'dpadDown' | 'dpadLeft' | 'dpadRight'
  | 'lsUp' | 'lsDown' | 'lsLeft' | 'lsRight'
  | 'rsUp' | 'rsDown' | 'rsLeft' | 'rsRight';

export type Direction = 'Up' | 'Down' | 'Left' | 'Right';

/** Every input, in the order a controller is drawn (Réglages › Manette). */
export const INPUTS: readonly Input[] = [
  'a', 'b', 'x', 'y', 'dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight', 'lsUp', 'lsDown', 'lsLeft', 'lsRight',
  'rsUp', 'rsDown', 'rsLeft', 'rsRight', 'l1', 'r1', 'l2', 'r2', 'l3', 'r3', 'view', 'menu',
];

/** Each button's place in the standard layout. */
const BUTTONS: Partial<Record<Input, number>> = {
  a: 0, b: 1, x: 2, y: 3, l1: 4, r1: 5, l2: 6, r2: 7, view: 8, menu: 9, l3: 10, r3: 11,
  dpadUp: 12, dpadDown: 13, dpadLeft: 14, dpadRight: 15,
};
const TRIGGERS: ReadonlySet<Input> = new Set(['l2', 'r2']);
const REPEATED: ReadonlySet<Input> = new Set([
  'dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight', 'lsUp', 'lsDown', 'lsLeft', 'lsRight', 'rsUp', 'rsDown', 'rsLeft', 'rsRight', 'l2', 'r2',
]);
const REPEAT_AFTER_MS = 400;
const REPEAT_EVERY_MS = 120;
/** How far the triggers must be pulled. */
const TRIGGER = 0.5;
/** How far a stick must lean to press, and under what it lets go. */
const STICK_PRESS = 0.55;
const STICK_RELEASE = 0.3;
/** How far off its axis a lean may be (the other axis against this one): about 35°, never a diagonal. */
const STICK_CONE = 0.7;
/** How long after a stick is let go the other way is not a press (its spring). */
const STICK_REBOUND_MS = 200;

/** A pad as the Gamepad API gives it (only what is read). */
export interface PadState {
  id?: string;
  mapping?: string;
  buttons: readonly { pressed: boolean; value: number }[];
  axes: readonly number[];
}

/** What a pad's id says (Chromium on Linux: « Name (STANDARD GAMEPAD Vendor: 28de Product: 11ff) »). */
export function padMaker(id: string | undefined): { vendor: string | null; product: string | null; name: string } {
  const text = String(id ?? '');
  const vendor = /Vendor:\s*([0-9a-f]{4})/i.exec(text)?.[1]?.toLowerCase() ?? null;
  const product = /Product:\s*([0-9a-f]{4})/i.exec(text)?.[1]?.toLowerCase() ?? null;
  const name = text.replace(/\s*\((?:STANDARD GAMEPAD\s*)?Vendor:[^)]*\)\s*$/i, '').trim() || text;
  return { vendor, product, name };
}

/** Steam Input's pad: the layout chosen in Steam applied. */
export function isSteamInputPad(pad: PadState): boolean {
  const { vendor, product } = padMaker(pad.id);
  return (vendor === '28de' && product === '11ff') || /steam virtual gamepad/i.test(pad.id ?? '');
}

/** Why a pad is read or not (Réglages › Manette shows it). */
export type PadUse = 'used' | 'notStandard' | 'steamInputInstead';
export interface SortedPad { pad: PadState; use: PadUse; key: string }

/**
 * Pads without a standard layout in Chromium whose buttons' order is known, by maker and product: for each button of the
 * standard layout, the pad's own.
 *   057e:0330, the Wii U Pro Controller: Linux's driver (hid-wiimote-modules.c, wiimod_pro_map), its buttons in the order
 *   of their codes, as SDL's table has them; its sticks are in the standard order already.
 */
const KNOWN_LAYOUTS: Readonly<Record<string, readonly number[]>> = {
  '057e:0330': [0, 1, 3, 2, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 10],
};

/** The pad in the standard layout: as it is, or put in it when its order is known; null when it is not. */
export function inStandardLayout(pad: PadState): PadState | null {
  if (pad.mapping === undefined || pad.mapping === 'standard') return pad;
  const { vendor, product } = padMaker(pad.id);
  const order = KNOWN_LAYOUTS[`${vendor}:${product}`];
  if (!order) return null;
  return { id: pad.id, mapping: 'standard', axes: pad.axes, buttons: order.map((i) => pad.buttons[i] ?? { pressed: false, value: 0 }) };
}

/**
 * The pads, in the standard layout, which are read, and why the others are not. `alone`: those (by key) that Steam Input
 * was seen not to relay (createPadReader), read beside its own.
 */
export function sortPads(pads: readonly (PadState | null | undefined)[], alone: ReadonlySet<string> = new Set()): SortedPad[] {
  const present = pads.flatMap((p, i) => (p ? [{ raw: p, pad: inStandardLayout(p), key: `${i}|${p.id ?? ''}` }] : []));
  const steam = present.some((p) => p.pad && isSteamInputPad(p.pad));
  return present.map(({ raw, pad, key }) => {
    if (!pad) return { pad: raw, use: 'notStandard', key };
    const aside = steam && !isSteamInputPad(pad) && !alone.has(key);
    return { pad, use: aside ? 'steamInputInstead' : 'used', key };
  });
}

/** The buttons and triggers held on a pad now (the sticks: stickLean). */
export function heldButtons(pad: PadState): Set<Input> {
  const out = new Set<Input>();
  for (const [input, index] of Object.entries(BUTTONS) as [Input, number][]) {
    const b = pad.buttons[index];
    if (!b) continue;
    if (TRIGGERS.has(input) ? b.pressed || b.value > TRIGGER : b.pressed) out.add(input);
  }
  return out;
}

/**
 * A stick's direction now, from its axes and the one it had: kept until the stick comes back near the middle; a new
 * one only past STICK_PRESS and inside its cone.
 */
export function stickLean(x: number, y: number, was: Direction | null): Direction | null {
  const size = Math.hypot(x, y);
  if (was && size >= STICK_RELEASE) return was;
  if (size < STICK_PRESS) return null;
  if (Math.abs(x) > Math.abs(y)) return Math.abs(y) <= Math.abs(x) * STICK_CONE ? (x < 0 ? 'Left' : 'Right') : null;
  return Math.abs(x) <= Math.abs(y) * STICK_CONE ? (y < 0 ? 'Up' : 'Down') : null;
}

/** Whether anything is pressed or leant on a pad. */
const isPressed = (pad: PadState) => heldButtons(pad).size > 0
  || [0, 2].some((ax) => Math.hypot(pad.axes[ax] ?? 0, pad.axes[ax + 1] ?? 0) >= STICK_PRESS);

/** How long after a pad's press the same comes on Steam Input's pad, when Steam relays it. */
const ECHO_MS = 100;
/** Seen before it at most by this (a frame or two: the pads are not all refreshed at once). */
const ECHO_EARLY_MS = 35;
/**
 * Presses in a row that change what was seen of a pad: one relayed, pressed alone (once or twice is a button Steam's
 * layout gives to nothing); one read beside Steam's, pressed together with it (once or twice is two people at once).
 */
const CHANGED_AFTER = 3;

/** Tells the pads Steam Input relays from those it leaves alone, frame after frame: the keys of the latter. */
function createRelayWatch() {
  const known = new Map<string, { was: boolean; asked: number | null; lone: number; echoed: number; relayed: boolean; alone: boolean }>();
  let steamHeld = new Set<string>();
  let steamAt = -Infinity;
  return (pads: readonly (PadState | null | undefined)[], t: number): ReadonlySet<string> => {
    const sorted = sortPads(pads);
    const steam = sorted.filter((p) => isSteamInputPad(p.pad));
    const steamNow = new Set(steam.filter((p) => isPressed(p.pad)).map((p) => p.key));
    if ([...steamNow].some((key) => !steamHeld.has(key))) steamAt = t;
    steamHeld = steamNow;
    for (const key of [...known.keys()]) if (!sorted.some((p) => p.key === key)) known.delete(key);
    const out = new Set<string>();
    if (!steam.length) return out;
    for (const { pad, use, key } of sorted) {
      // Valve's own controls are always Steam's to give.
      if (use !== 'steamInputInstead' || padMaker(pad.id).vendor === '28de') continue;
      const k = known.get(key) ?? { was: false, asked: null, lone: 0, echoed: 0, relayed: false, alone: false };
      known.set(key, k);
      const now = isPressed(pad);
      if (now && !k.was) k.asked = t;
      k.was = now;
      if (k.asked !== null) {
        if (steamAt >= k.asked - ECHO_EARLY_MS && steamAt <= k.asked + ECHO_MS) {
          k.asked = null;
          k.lone = 0;
          k.echoed++;
          if (!k.alone || k.echoed >= CHANGED_AFTER) { k.relayed = true; k.alone = false; }
        } else if (t - k.asked > ECHO_MS) {
          k.asked = null;
          k.echoed = 0;
          k.lone++;
          if (!k.relayed || k.lone >= CHANGED_AFTER) k.alone = true;
        }
      }
      if (k.alone) out.add(key);
    }
    return out;
  };
}

const OPPOSITE: Record<Direction, Direction> = { Up: 'Down', Down: 'Up', Left: 'Right', Right: 'Left' };

/**
 * Reads the pads at each frame: the inputs to act on now (a new one; a held move, trigger or right stick again, in
 * time). `prime` takes what is held as already pressed (a capture starting while its A is still down).
 */
export function createPadReader(now: () => number) {
  const down = new Map<Input, { since: number; last: number }>();
  const relay = createRelayWatch();
  let sorted: SortedPad[] = [];
  let acting: SortedPad | null = null;
  const sticks: Record<'ls' | 'rs', { dir: Direction | null; left: Direction | null; at: number }> = {
    ls: { dir: null, left: null, at: -Infinity },
    rs: { dir: null, left: null, at: -Infinity },
  };

  function holding(pads: readonly (PadState | null | undefined)[], t: number): Set<Input> {
    sorted = sortPads(pads, relay(pads, t));
    const read = sorted.filter((p) => p.use === 'used');
    const used = read.map((p) => p.pad);
    // The one in hand: the last pressed.
    acting = read.find((p) => isPressed(p.pad)) ?? read.find((p) => p.key === acting?.key) ?? null;
    const out = new Set<Input>();
    for (const pad of used) for (const i of heldButtons(pad)) out.add(i);
    for (const [stick, ax] of [['ls', 0], ['rs', 2]] as const) {
      const s = sticks[stick];
      // The pad leaning most (two pads used: either one).
      let x = 0;
      let y = 0;
      for (const pad of used) {
        const px = pad.axes[ax] ?? 0;
        const py = pad.axes[ax + 1] ?? 0;
        if (Math.hypot(px, py) > Math.hypot(x, y)) { x = px; y = py; }
      }
      let dir = stickLean(x, y, s.dir);
      // Let go: the spring's swing back is not a press.
      if (!dir && s.dir) { s.left = s.dir; s.at = t; }
      if (dir && !s.dir && s.left && dir === OPPOSITE[s.left] && t - s.at < STICK_REBOUND_MS) dir = null;
      s.dir = dir;
      if (dir) out.add(`${stick}${dir}` as Input);
    }
    return out;
  }

  function read(pads: readonly (PadState | null | undefined)[]): Input[] {
    const t = now();
    const held = holding(pads, t);
    const fire: Input[] = [];
    for (const p of held) {
      const d = down.get(p);
      if (!d) {
        down.set(p, { since: t, last: t });
        fire.push(p);
      } else if (REPEATED.has(p) && t - d.since >= REPEAT_AFTER_MS && t - d.last >= REPEAT_EVERY_MS) {
        d.last = t;
        fire.push(p);
      }
    }
    for (const p of [...down.keys()]) if (!held.has(p)) down.delete(p);
    return fire;
  }

  /** What is held now (Réglages › Manette lights it), as read last. */
  read.held = (): Input[] => [...down.keys()];
  /** The pads as sorted at the last read, those Steam Input does not relay among the ones read. */
  read.pads = (): readonly SortedPad[] => sorted;
  /** The pad in hand (the last pressed), if it is still there. */
  read.acting = (): SortedPad | null => acting;
  /** Takes what is held as pressed already: nothing fires until it is let go and pressed again. */
  read.prime = (pads: readonly (PadState | null | undefined)[]) => { read(pads); };
  return read;
}

/** The pads now (none outside a browser). */
export function currentPads(): (PadState | null)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  try {
    return Array.from(navigator.getGamepads()) as (PadState | null)[];
  } catch {
    return [];
  }
}
