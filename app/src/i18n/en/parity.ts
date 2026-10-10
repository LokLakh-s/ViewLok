import type { Shape } from '..';
import type fr from '../fr/parity';

const parity: Shape<typeof fr> = {
  requests: {
    blockedReason: 'Reason given by the server: {reason}',
    release: 'Release: {date}',
    nextAttempt: 'Next attempt: {date}',
  },
  quota: {
    reserved: 'Reserved: up to {size}',
    reservedShort: '+ up to {size} reserved',
    reservedHint: 'An upper estimate of what your requests in flight will take: each expected episode is counted at its largest.',
    reservedMeter: 'Storage used: {percent}%, and up to {size} reserved by requests in flight',
    reservedSentence: 'up to {size} reserved by requests in flight (upper estimate)',
  },
  drawer: {
    label: 'Links',
  },
  admin: {
    tmdb: '{title} on TMDB (new tab)',
  },
};

export default parity;
