import type { Shape } from '..';
import type fr from '../fr/common';

const en: Shape<typeof fr> = {
  loading: 'Loading…',
  retry: 'Try again',
  back: 'Back',
  noDate: 'No date',
  clearDate: 'Clear the date: {label}',
  uploadOnWeb: 'Sending a file is done from the website, on a computer.',
  networkError: 'The server isn’t answering: check the connection, then try again.',
  serverError: 'The video server answered with an error ({status}). Try again in a moment.',
  relative: {
    now: 'now',
    ago: '{when} ago',
    in: 'in {when}',
    second: '{count} sec.',
    minute: '{count} min.',
    hour: '{count} hr.',
    day: { one: '{count} day', other: '{count} days' },
    month: '{count} mo.',
    year: { one: '{count} yr.', other: '{count} yr.' },
  },
  screenError: {
    title: 'This screen ran into a problem',
    body: 'The error was reported so it can be fixed. You can try again or go back home.',
  },
  notFound: {
    title: 'Page not found',
    body: 'This address leads nowhere on {brand}.',
    home: 'Back to home',
  },
};

export default en;
