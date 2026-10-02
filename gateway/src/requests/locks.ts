// One-at-a-time sections keyed by a string, in one process:
//   - per member: RequestCreationGate (JC/Services/RequestCreationGate.cs:12-32): checking what a
//     member already has and recording the new request are one step (lesson 16);
//   - per title: TitleOperationLock (JC/Services/TitleOperationLock.cs:9-42), "movie:603" or
//     "tv:1399": dispatch, retry, cancel, purge and stalled-download recovery of one title run one
//     at a time (lesson 15). "A request cancelled while its dispatch is still adding the series
//     to Sonarr would otherwise be cleaned up first and monitored again by the dispatch finishing
//     after it" (:11-13).
// Waiters are served in arrival order; an idle key is forgotten.

export class KeyedLock {
  private readonly tails = new Map<string, Promise<void>>();

  /** Runs `work` once every earlier holder of `key` is done; resolves with its result. */
  async run<T>(key: string, work: () => Promise<T> | T): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => mine);
    this.tails.set(key, tail);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }

  /** Whether some work holds or waits for the key. */
  busy(key: string): boolean {
    return this.tails.has(key);
  }
}

export const titleKey = (mediaType: string, tmdbId: number) => `${mediaType}:${tmdbId}`;
