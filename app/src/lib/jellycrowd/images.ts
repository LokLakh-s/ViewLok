// TMDB pictures. JellyCrowd hands out TMDB's relative paths ("/abc.jpg"); the files come
// straight from TMDB's image CDN (as on JellyCrowd's own pages), sized to how they show:
// the CSP must allow https://image.tmdb.org in img-src.

export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

/** The widths TMDB serves for posters and backdrops ("original" aside). */
const POSTER_SIZES = [92, 154, 185, 342, 500, 780] as const;
const BACKDROP_SIZES = [300, 780, 1280] as const;

/** The smallest size at least `px` wide, else the largest. */
function pick(sizes: readonly number[], px: number): number {
  return sizes.find((s) => s >= px) ?? sizes[sizes.length - 1]!;
}

export function posterUrl(path: string | null | undefined, px: number): string | null {
  return path ? `${TMDB_IMAGE_BASE}/w${pick(POSTER_SIZES, px)}${path}` : null;
}

export function backdropUrl(path: string | null | undefined, px: number): string | null {
  return path ? `${TMDB_IMAGE_BASE}/w${pick(BACKDROP_SIZES, px)}${path}` : null;
}

/** The widths TMDB serves for logos (a platform's) and people's photos (w185 is plenty for a face). */
const LOGO_SIZES = [45, 92, 154, 185, 300, 500] as const;
const PROFILE_SIZES = [45, 185] as const;

export function logoUrl(path: string | null | undefined, px: number): string | null {
  return path ? `${TMDB_IMAGE_BASE}/w${pick(LOGO_SIZES, px)}${path}` : null;
}

export function profileUrl(path: string | null | undefined, px: number): string | null {
  return path ? `${TMDB_IMAGE_BASE}/w${pick(PROFILE_SIZES, px)}${path}` : null;
}
