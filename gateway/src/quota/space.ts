// The storage guard (decided 09/12/2026): the members' quotas may add up to more than the disk the media are on (its size
// and free space, or a share's as its server tells them, read on the STORAGE_PATH folder), which is fine while they do not
// all fill them at once. When what is free, less what the downloads on their way will take, falls under
// StorageGuardFreePercent of that size, new requests (and what the bricks download) wait ("En attente (place)");
// they go on by themselves once media lapse. Administrators go through, warned. On by default (StorageGuardEnabled).
// The administrators are told when it starts holding (and when it stops), once each time.
// Unreadable space (no folder set, the disk away) holds nothing: the quotas still apply.

import { statfsSync } from 'node:fs';
import type { FastifyBaseLogger } from 'fastify';
import type { SettingsStore } from '../settings.js';

export interface SpaceReading {
  totalBytes: number;
  freeBytes: number;
}

export interface SpaceState {
  Enabled: boolean;
  /** Whether the space could be read. */
  Readable: boolean;
  TotalBytes: number;
  FreeBytes: number;
  /** What the downloads on their way will take. */
  ReservedBytes: number;
  FreePercent: number;
  /** The free space kept: FreePercent of the total. */
  ThresholdBytes: number;
  /** Whether new requests wait now. */
  Holding: boolean;
}

/** The size and free space of the disk that folder is on, or null. */
export function readSpace(path: string): SpaceReading | null {
  try {
    const s = statfsSync(path);
    const total = Number(s.blocks) * Number(s.bsize);
    if (!Number.isFinite(total) || total <= 0) return null;
    return { totalBytes: total, freeBytes: Number(s.bavail) * Number(s.bsize) };
  } catch {
    return null;
  }
}

export interface SpaceGuardOptions {
  settings: SettingsStore;
  /** A folder on the media's disk; null: none (the guard holds nothing). */
  path: string | null;
  /** What the downloads on their way will take (quota/service.ts reservedTotalBytes). */
  reserved(): number;
  read?: (path: string) => SpaceReading | null;
  /** Tells the administrators that the guard starts (true) or stops (false) holding. */
  tell?(holding: boolean, state: SpaceState): Promise<void>;
  log: FastifyBaseLogger;
  now?: () => number;
}

/** A reading is kept this long: the gates read it at every request. */
const READ_EVERY_MS = 60_000;

export class SpaceGuard {
  private reading: { at: number; value: SpaceReading | null } | null = null;
  private told: boolean | null = null;

  constructor(private readonly o: SpaceGuardOptions) {}

  private space(): SpaceReading | null {
    const now = (this.o.now ?? Date.now)();
    if (!this.o.path) return null;
    if (!this.reading || now - this.reading.at >= READ_EVERY_MS) {
      this.reading = { at: now, value: (this.o.read ?? readSpace)(this.o.path) };
    }
    return this.reading.value;
  }

  state(): SpaceState {
    const enabled = this.o.settings.get('StorageGuardEnabled') === true;
    const percent = this.o.settings.get('StorageGuardFreePercent') as number;
    const space = this.space();
    const reserved = space ? this.o.reserved() : 0;
    const threshold = space ? Math.round((space.totalBytes * percent) / 100) : 0;
    return {
      Enabled: enabled, Readable: space !== null, TotalBytes: space?.totalBytes ?? 0, FreeBytes: space?.freeBytes ?? 0, ReservedBytes: reserved,
      FreePercent: percent, ThresholdBytes: threshold, Holding: enabled && space !== null && space.freeBytes - reserved < threshold,
    };
  }

  /** Whether that much more may start downloading now (always, the guard off or the space unreadable). */
  allows(extraBytes = 0): boolean {
    if (this.o.settings.get('StorageGuardEnabled') !== true) return true;
    const s = this.state();
    if (!s.Readable) return true;
    return s.FreeBytes - s.ReservedBytes - Math.max(0, extraBytes) >= s.ThresholdBytes;
  }

  /** Tells the administrators when the guard starts or stops holding (the first look tells only a holding guard). Never throws. */
  async watch(): Promise<void> {
    try {
      const s = this.state();
      if (!s.Readable) return;
      if (this.told === s.Holding || (this.told === null && !s.Holding)) {
        this.told = s.Holding;
        return;
      }
      this.told = s.Holding;
      this.o.log.info({ holding: s.Holding, freeBytes: s.FreeBytes, reservedBytes: s.ReservedBytes, thresholdBytes: s.ThresholdBytes }, 'storage guard');
      await this.o.tell?.(s.Holding, s);
    } catch (err) {
      this.o.log.warn({ err: (err as Error).message }, 'storage guard: could not tell the administrators');
    }
  }
}
