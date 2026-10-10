import type { Shape } from '..';
import type fr from '../fr/browse';

const en: Shape<typeof fr> = {
  home: {
    resume: 'Continue watching',
    nextUp: 'Next up',
    latestIn: 'Recently added in {name}',
    libraries: 'Libraries',
    friends: 'Your friends are watching',
    friendsWho: 'Watched by {names}',
    liked: 'Liked',
    empty: 'Nothing to show yet: the libraries are empty or still being scanned.',
    hide: 'Remove from Continue watching and Next up',
    hidden: '“{title}” removed. It comes back as soon as you play it.',
    undo: 'Undo',
    hideFailed: 'Could not update Continue watching and Next up.',
    dismiss: 'Close the message',
  },
  row: {
    scrollBack: 'Scroll “{title}” left',
    scrollForward: 'Scroll “{title}” right',
  },
  card: {
    more: 'More actions for “{title}”',
    watched: 'Watched',
    progress: '{percent}% watched',
    unwatched: { one: '{count} unwatched episode', other: '{count} unwatched episodes' },
  },
  library: {
    sortBy: 'Sort by',
    sorts: {
      title: 'Title',
      dateAdded: 'Date added',
      year: 'Year',
      rating: 'Rating',
    },
    count: { one: '{count} title', other: '{count} titles' },
    empty: 'This library is empty.',
  },
  liked: {
    intro: 'The films, series and episodes you gave a heart, on {brand} or in the catalogue. They inspire “For you”.',
    episodes: 'Episodes',
    notHere: 'Not on {brand} yet',
    list: 'Films and series I like',
    empty: 'Nothing yet: tap the heart of a film, a series or an episode, on {brand} or in the catalogue, to find it here.',
    emptyTitles: 'No film or series yet: tap the heart of one to find it here.',
    emptyOnViewLok: 'None of the films and series you like is on {brand} yet.',
  },
  search: {
    title: 'Search',
    label: 'Search for a film, a series, an episode',
    placeholder: 'A film, a series, an episode…',
    hint: 'Type at least two letters.',
    none: 'No results for “{query}”.',
    movies: 'Films',
    series: 'Series',
    episodes: 'Episodes',
  },
  item: {
    // An item heard, not watched (a brick's: bricks/types.ts, ItemNature.audio).
    listen: 'Listen',
    resumeListeningAt: 'Resume listening at {time}',
    play: 'Play',
    resumeAt: 'Resume at {time}',
    fromStart: 'From the start',
    playNext: 'Play {label}',
    resumeNext: 'Resume {label}',
    playEpisode: 'Play {name}',
    episodeDetails: 'Details of {name}',
    seasons: 'Seasons',
    episodes: { one: '{count} episode', other: '{count} episodes' },
    noEpisodes: 'No episodes in this season.',
    toSeries: 'See the series {name}',
    notFound: 'This title no longer exists, or isn’t in your libraries.',
    communityRating: 'Audience rating: {rating} out of 10',
    officialRating: 'Rated {rating}',
  },
  format: {
    minutes: '{m} min',
    hours: '{h} h',
    hoursMinutes: '{h} h {m} min',
    episodeLabel: 'S{season} · E{episode}',
    yearRange: '{start} – {end}',
    yearOngoing: 'since {start}',
  },
};

export default en;
