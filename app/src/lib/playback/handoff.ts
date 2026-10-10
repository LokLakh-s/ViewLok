// From one player to the next (the next episode): the tracks being played, so the next
// one picks alike (jellyfin-web's autoSetNextTracks). Taken once, by that item only.

import type { CarriedTracks } from './controller';

let pending: (CarriedTracks & { itemId: string }) | null = null;

export function handOff(itemId: string, tracks: CarriedTracks): void {
  pending = { itemId, ...tracks };
}

export function takeHandoff(itemId: string): CarriedTracks | null {
  const h = pending;
  pending = null;
  return h && h.itemId === itemId ? { streams: h.streams, audio: h.audio, subtitle: h.subtitle } : null;
}
