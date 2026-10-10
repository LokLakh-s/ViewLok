import type { Shape } from '..';
import type fr from '../fr/homeLayout';

const en: Shape<typeof fr> = {
  title: 'Customize Home',
  intro: 'Choose what Home shows and in which order. Saved at once, on your account: the same Home on all your devices.',
  open: 'Customize Home',
  list: 'Home sections',
  up: 'Move “{name}” up',
  down: 'Move “{name}” down',
  show: 'Show “{name}” on Home',
  moved: '“{name}”: position {position} of {count}.',
  shownNow: '“{name}” is shown on Home.',
  hiddenNow: '“{name}” is hidden.',
  reset: 'Back to the original Home',
  resetDone: 'The original Home is back.',
  catalogue: 'Catalogue',
  catalogueDown: 'The catalogue is not answering right now: the row will come back with it.',
  excluded: 'Hidden in your Jellyfin settings (“Latest media”).',
  saveFailed: 'Not saved on your account yet (the server did not answer): Home stays like this on this device.',
  retry: 'Try again',
  /** The home in edit mode (the pencil, 26/10/2026). */
  edit: {
    pencil: 'Edit Home',
    title: 'Edit Home',
    intro: 'Drag a section by its handle to move it; the eye hides it. Saved at once.',
    done: 'Done',
    add: 'Add a section',
    hide: 'Hide “{name}”',
    more: 'More Home settings',
  },
  hints: {
    resume: 'Films and episodes you started, where you left them',
    nextUp: 'The next episode of the series you are watching',
    latest: 'The newest titles in this library',
    libraries: 'A shortcut to each of your libraries',
    friends: 'What your friends watched these last 30 days, if they show it (Settings › Friends)',
    liked: 'The films and series you gave a heart',
    watchlist: 'The catalogue titles you follow',
    trending: 'Films and series of the moment, in the catalogue',
    popular: 'What members request the most',
    forYou: 'Ideas based on your likes, your requests and your watchlist',
    myRequests: 'What you requested that is not here yet',
    releases: 'Films and episodes coming out this week',
  },
  rows: {
    myRequests: 'My requests not here yet',
    releases: 'Out this week',
    seeAll: 'See all',
    seeAllOf: 'See all: {title}',
    loading: 'Loading “{title}”',
  },
  empty: {
    title: 'Your Home is empty',
    body: 'All its sections are hidden. Choose the ones to show.',
    action: 'Customize Home',
  },
};

export default en;
