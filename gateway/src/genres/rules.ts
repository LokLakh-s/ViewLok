// A series' genres as ViewLok wants them (asked 17/10/2026: "Science-Fiction & Fantastique" put science fiction and
// fantasy together). TMDB has 16 genres for series, three of them merged ("Science-Fiction & Fantastique",
// "Action & Adventure", "War & Politics") and none for horror, thrillers, romance or history; its films have them
// apart. IMDb's genres (OMDb, at most three a title) tell them apart, but alone they would leave Star Wars out of
// science fiction. So TMDB's genres stay, each merged one is cut by IMDb's, and IMDb adds what TMDB lacks:
//
//   Science-Fiction & Fantastique  IMDb's Sci-Fi, Fantasy, Horror → Science-Fiction, Fantastique, Horreur;
//                                  none of them → Science-Fiction
//   Action & Adventure             IMDb's Action, Adventure → Action, Aventure; none → both
//   War & Politics                 IMDb's War → Guerre; else left as it is
//   added from IMDb                Horror, Thriller, Romance, History → Horreur, Thriller, Romance, Histoire
//
// The names are those of TMDB's films in French (the server's metadata language), so that one "Science-Fiction"
// covers films and series.

/** TMDB's merged series genres as Jellyfin stores them, compared lowercased: the French library's (seen 17/10/2026)
 * and TMDB's English names. */
const SCI_FI_FANTASY = new Set(['science-fiction & fantastique', 'sci-fi & fantasy']);
const ACTION_ADVENTURE = new Set(['action & adventure', 'action & aventure']);
const WAR_POLITICS = new Set(['war & politics', 'guerre & politique']);

/** IMDb's genre → the film genre it stands for, for the merged genres' parts and the additions. */
const SCI_FI_PARTS: readonly [string, string][] = [['sci-fi', 'Science-Fiction'], ['fantasy', 'Fantastique'], ['horror', 'Horreur']];
const ACTION_PARTS: readonly [string, string][] = [['action', 'Action'], ['adventure', 'Aventure']];
const ADDED: Record<string, string> = { horror: 'Horreur', thriller: 'Thriller', romance: 'Romance', history: 'Histoire' };

const lower = (s: string) => s.trim().toLowerCase();

/** Whether a series still has one of TMDB's merged genres. */
export function hasMergedGenre(genres: readonly string[]): boolean {
  return genres.some((g) => {
    const k = lower(g);
    return SCI_FI_FANTASY.has(k) || ACTION_ADVENTURE.has(k) || WAR_POLITICS.has(k);
  });
}

/**
 * The series' genres: TMDB's (`tmdb`, as Jellyfin has them), the merged ones cut by IMDb's (`imdb`, OMDb's names;
 * null when IMDb has none or does not know the title), then what IMDb adds. In TMDB's order, each genre once.
 */
export function refineSeriesGenres(tmdb: readonly string[], imdb: readonly string[] | null): string[] {
  const said = new Set((imdb ?? []).map(lower));
  const parts = (table: readonly [string, string][]) => table.filter(([k]) => said.has(k)).map(([, name]) => name);
  const out: string[] = [];
  for (const genre of tmdb) {
    const k = lower(genre);
    if (SCI_FI_FANTASY.has(k)) {
      const p = parts(SCI_FI_PARTS);
      out.push(...(p.length ? p : ['Science-Fiction']));
    } else if (ACTION_ADVENTURE.has(k)) {
      const p = parts(ACTION_PARTS);
      out.push(...(p.length ? p : ['Action', 'Aventure']));
    } else if (WAR_POLITICS.has(k)) {
      out.push(said.has('war') ? 'Guerre' : genre);
    } else {
      out.push(genre);
    }
  }
  for (const g of imdb ?? []) {
    const name = ADDED[lower(g)];
    if (name) out.push(name);
  }
  const seen = new Set<string>();
  return out.filter((g) => {
    const k = lower(g);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
