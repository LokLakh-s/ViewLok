// What JellyCrowd 1.5.0.0 shows that ViewLok 0.5.0 lacked (zone B of the inventory,
// docs/inventaire-jellycrowd/): the reason of a blocked request and the line of a scheduled
// one in "Mes demandes", the reserved footprint of the quota, the
// admin's links of the navigation, and the admin lists' TMDB links.

export default {
  requests: {
    blockedReason: 'Raison donnée par le serveur : {reason}',
    release: 'Sortie : {date}',
    nextAttempt: 'Prochaine tentative : {date}',
  },
  quota: {
    /** Shown to an administrator only (the server gives members 0): an upper bound, never a median. */
    reserved: 'Réservé : jusqu’à {size}',
    reservedShort: '+ jusqu’à {size} réservés',
    reservedHint: 'Estimation haute de ce que tes demandes en cours prendront : chaque épisode attendu est compté au pire.',
    reservedMeter: 'Stockage utilisé : {percent} %, et jusqu’à {size} réservés par les demandes en cours',
    reservedSentence: 'jusqu’à {size} réservés par les demandes en cours (estimation haute)',
  },
  drawer: {
    label: 'Liens',
  },
  admin: {
    tmdb: '{title} sur TMDB (nouvel onglet)',
  },
};
