// OMDb (omdbapi.com): a title's IMDb genres, by its IMDb id (GET /?i=tt…&apikey=…; free key, 1,000 calls a day).
// The key travels in the query string, as OMDb wants it: never in an error, never in the log.

const BASE_URL = 'https://www.omdbapi.com';
const TIMEOUT_MS = 15_000;

export class OmdbError extends Error {
  /** @param refused  OMDb answered and said no (a bad key, the day's calls spent): no use asking again today. */
  constructor(message: string, readonly refused: boolean) {
    super(message);
    this.name = 'OmdbError';
  }
}

export class OmdbClient {
  private readonly base: string;

  constructor(private readonly apiKey: string, baseUrl: string | null = null, private readonly timeoutMs = TIMEOUT_MS) {
    this.base = (baseUrl ?? BASE_URL).replace(/\/+$/, '');
  }

  /**
   * The title's genres as IMDb names them ("Sci-Fi", "Horror"…); null when OMDb does not know the id or gives
   * none. Throws an OmdbError when OMDb cannot be reached or refuses.
   */
  async genres(imdbId: string): Promise<string[] | null> {
    let response: Response;
    let body: unknown;
    try {
      response = await fetch(`${this.base}/?${new URLSearchParams({ i: imdbId, apikey: this.apiKey })}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      body = await response.json().catch(() => null);
    } catch (err) {
      const cause = (err as { cause?: { code?: string } }).cause?.code;
      throw new OmdbError(`OMDb: ${(err as Error).name === 'TimeoutError' ? `no answer within ${this.timeoutMs} ms` : (cause ?? 'network error')}`, false);
    }
    const answer = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
    const error = typeof answer.Error === 'string' ? answer.Error : '';
    if (answer.Response === 'True') {
      const genre = typeof answer.Genre === 'string' ? answer.Genre : '';
      const list = genre.split(',').map((g) => g.trim()).filter((g) => g && g !== 'N/A');
      return list.length ? list : null;
    }
    // A title OMDb does not know ("Incorrect IMDb ID.", "Error getting data."): nothing to say about it.
    if (response.ok && answer.Response === 'False' && !/api key|limit/i.test(error)) return null;
    throw new OmdbError(`OMDb: HTTP ${response.status}${error ? ` (${error})` : ''}`, response.status === 401 || /api key|limit/i.test(error));
  }
}
