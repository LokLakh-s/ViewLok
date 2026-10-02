// A member's downloads together at most at the speed the administrator set (asked 20/10/2026): each piece of a
// download reserves its time on the member's line, so two downloads at once share the speed instead of doubling it.

import { Transform } from 'node:stream';

export class SpeedLimiter {
  /** When each member's line is free again (ms, `now`'s clock). */
  private readonly freeAt = new Map<string, number>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** How long to hold `bytes` of the member's downloads (ms) so that, together, they go at `rate` bytes a second. */
  reserve(key: string, bytes: number, rate: number): number {
    const now = this.now();
    const start = Math.max(now, this.freeAt.get(key) ?? now);
    this.freeAt.set(key, start + (bytes / rate) * 1000);
    if (this.freeAt.size > 1000) for (const [k, t] of this.freeAt) if (t < now) this.freeAt.delete(k);
    return start - now;
  }
}

/** The bytes passed on at the member's speed; `rate` (bytes a second) read for each piece, 0: as they come. */
export function throttled(limiter: SpeedLimiter, key: string, rate: () => number): Transform {
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      const r = rate();
      const wait = r > 0 ? limiter.reserve(key, chunk.length, r) : 0;
      if (wait < 1) done(null, chunk);
      else setTimeout(() => done(null, chunk), wait);
    },
  });
}
