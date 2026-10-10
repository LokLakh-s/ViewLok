// « Tu regardes toujours ? » (asked 19/10/2026, as Netflix; decided 20/10/2026): after a number of episodes played one
// after the other with no gesture (a key, a click, a touch, a remote's button; moving the mouse does not count), the
// next one does not start by itself: the player asks, and nothing plays until the member answers. The number is the
// member's (Réglages › Lecture: 2 to 5 episodes, or « Jamais »), 3 when they never chose, kept with jellyfin-web's
// settings of the account so that it follows them on every device; ViewLok's players only read it.
//
// The count outlives the player: the next episode replaces the player of the one before (a new mount). It lives in
// memory only; a player opened by the member (not by the end of the episode before) starts it again.

/** jellyfin-web's display preferences ("usersettings", client "emby") key ViewLok keeps the member's number under. */
export const STILL_WATCHING_PREF = 'lokviewStillWatching';
/** The member's choices: a number of episodes, or never asked. */
export const STILL_WATCHING_CHOICES = ['2', '3', '4', '5', 'never'] as const;
export const DEFAULT_STILL_WATCHING = 3;

/** The member's number of episodes, or null: never ask. */
export function stillWatchingFrom(customPrefs: Record<string, string | null | undefined> | null | undefined): number | null {
  const v = customPrefs?.[STILL_WATCHING_PREF];
  if (v === 'never') return null;
  const n = Number(v);
  return v && Number.isInteger(n) && n >= 1 ? n : DEFAULT_STILL_WATCHING;
}

export class StillWatching {
  /** Episodes that ended and led to the next one by themselves since the member's last gesture. */
  private unattended = 0;
  /** The next player is the end of an episode's doing, not the member's. */
  private chaining = false;

  /** A player opens: the member's own start begins the count again. */
  opened(): void {
    if (!this.chaining) this.unattended = 0;
    this.chaining = false;
  }

  /** The member did something. */
  gesture(): void {
    this.unattended = 0;
  }

  /** At an episode's end, before the next one starts by itself: whether to ask first (`limit` null: never). */
  mustAsk(limit: number | null): boolean {
    return limit !== null && this.unattended + 1 >= limit;
  }

  /** The next episode starts by itself. */
  chained(): void {
    this.unattended += 1;
    this.chaining = true;
  }
}

/** The app's one count (both players). */
export const stillWatching = new StillWatching();
