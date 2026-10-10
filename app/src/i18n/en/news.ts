// Réglages › What's new (ui/NewsScreen.tsx).
import type fr from '../fr/news';
import type { Shape } from '..';

const news: Shape<typeof fr> = {
  news: {
    title: 'What’s new',
    intro: 'You have version {version}. What changed, newest first.',
    version: 'Version {version}',
    yours: 'Your version',
    details: 'Details',
    hideDetails: 'Hide details',
    detailsOf: 'Details of {name}',
    hideDetailsOf: 'Hide the details of {name}',
    older: { one: 'Earlier version ({count})', other: 'Earlier versions ({count})' },
    more: { one: 'Show the last one', other: 'Show more ({count} left)' },
    kind: { new: 'New', better: 'Improved', fixed: 'Fixed' },
    hint: 'What changed in {brand}, version by version',
    group: '{brand}',
    unread: 'news to read',
    failed: 'The news does not load. Try again later.',
  },
};

export default news;
