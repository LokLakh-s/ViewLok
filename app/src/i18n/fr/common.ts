export default {
  loading: 'Chargement…',
  retry: 'Réessayer',
  back: 'Retour',
  noDate: 'Aucune date',
  clearDate: 'Effacer la date : {label}',
  uploadOnWeb: 'Envoyer un fichier se fait depuis le site, sur un ordinateur.',
  networkError: 'Le serveur ne répond pas : vérifie la connexion, puis réessaie.',
  serverError: 'Le serveur vidéo a répondu par une erreur ({status}). Réessaie dans un moment.',
  // A time from now, where the engine cannot say it (lib/jellyfin/server/dashboard.ts, relativeTime); a no-break space
  // before the unit, as Intl's.
  relative: {
    now: 'maintenant',
    ago: 'il y a {when}',
    in: 'dans {when}',
    second: '{count}\u00a0s',
    minute: '{count}\u00a0min',
    hour: '{count}\u00a0h',
    day: { one: '{count}\u00a0j', other: '{count}\u00a0j' },
    month: '{count}\u00a0mois',
    year: { one: '{count}\u00a0an', other: '{count}\u00a0ans' },
  },
  screenError: {
    title: 'Cet écran a rencontré un problème',
    body: 'L’erreur a été signalée pour être corrigée. Tu peux réessayer ou revenir à l’accueil.',
  },
  notFound: {
    title: 'Page introuvable',
    body: 'Cette adresse ne mène nulle part sur {brand}.',
    home: 'Retour à l’accueil',
  },
};
