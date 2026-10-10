import type { Shape } from '..';
import type fr from '../fr/nav';

const en: Shape<typeof fr> = {
  home: 'Home',
  search: 'Search',
  liked: 'Liked',
  homeLink: '{brand}, back to home',
  account: 'Your account ({name})',
  accountMenu: 'Account menu',
  main: 'Main navigation',
  libraries: 'Libraries',
  library: 'Library',
  more: 'Menu',
  sidebarWidth: 'Sidebar width',
  update: {
    label: 'App update',
    text: '{brand} {version} is available.',
    manualText: '{brand} {version} is available for Mac: download it, then install it as the first time.',
    androidText: '{brand} {version} is available: download it, then open the file to install it.',
    reinstallText: '{brand} {version} is available. This time, download it and run the file: the next ones will install from here again.',
    restart: 'Install',
    download: 'Download',
    later: 'Later',
    installing: 'Installing the update…',
    done: '{brand} is up to date ({version}).',
    dismiss: 'Close',
  },
  /** The server's message (ui/ServerMessageCard.tsx): what the server's dashboard announces, an administrator's word. */
  serverMessage: {
    label: 'Message from the server',
    close: 'Close the message',
  },
};

export default en;
