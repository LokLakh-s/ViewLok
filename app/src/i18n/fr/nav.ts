export default {
  home: 'Accueil',
  search: 'Recherche',
  liked: 'J’aime',
  homeLink: '{brand}, retour à l’accueil',
  account: 'Ton compte ({name})',
  accountMenu: 'Menu du compte',
  /** The sidebar's links, and the phone's tab bar. */
  main: 'Navigation principale',
  libraries: 'Bibliothèques',
  /** The phone's header on a library, until its name is known. */
  library: 'Bibliothèque',
  /** The phone's last tab, and the sheet it opens. */
  more: 'Menu',
  /** The drag handle on the sidebar's edge (arrow keys too). */
  sidebarWidth: 'Largeur de la barre latérale',
  /** The desktop and Android apps' updates (ui/nav/DesktopUpdateBanner.tsx), and the site's own (lib/webUpdate.ts). */
  update: {
    label: 'Mise à jour de l’appli',
    text: '{brand} {version} est disponible.',
    manualText: '{brand} {version} est disponible pour Mac : télécharge-la, puis installe-la comme la première fois.',
    androidText: '{brand} {version} est disponible : télécharge-la, puis ouvre le fichier pour l’installer.',
    /** Windows' 0.88.0, which cannot install its updates (lib/desktopUpdate.ts). */
    reinstallText: '{brand} {version} est disponible. Cette fois, télécharge-la et lance le fichier : les suivantes s’installeront de nouveau d’ici.',
    restart: 'Installer',
    download: 'Télécharger',
    later: 'Plus tard',
    installing: 'Installation de la mise à jour…',
    done: '{brand} est à jour ({version}).',
    dismiss: 'Fermer',
  },
  /** The server's message (ui/ServerMessageCard.tsx): what the server's dashboard announces, an administrator's word. */
  serverMessage: {
    label: 'Message du serveur',
    close: 'Fermer le message',
  },
};
