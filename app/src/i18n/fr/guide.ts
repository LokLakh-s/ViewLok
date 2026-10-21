// The members' guide (21/10/2026, lib/guide.ts): its tabs, its sections (s.<id>: a title, a text, the legend of its
// picture's numbered marks m1…, p1… for the phone's picture, a tip), the player's keys and the requests' statuses.
// For beginners: short, "tu", the words the screens use, nothing about the administration.

export default {
  title: 'Guide',
  off: 'Le guide n’est pas proposé sur ce serveur.',
  intro: 'Tout {brand} en images, une partie par onglet.',
  tabsLabel: 'Parties du guide',
  tabs: {
    start: 'Bienvenue',
    watch: 'Regarder',
    request: 'Demander',
    mine: 'Mes médias',
    settings: 'Réglages',
    account: 'Mon compte',
    faq: 'Questions',
  },
  intros: {
    start: '{brand} réunit les films et séries de ton serveur, et ce qui manque se demande en un geste.',
    watch: 'Trouver un titre, le lancer, et régler le lecteur à ton goût.',
    request: 'Un film ou une série manque ? Demande-le : il est récupéré pour toi, et tu es prévenu quand il est prêt.',
    mine: 'Ce qui est à toi, ce que tu aimes, ce que tu gardes pour plus tard.',
    settings: 'Tout ce qui se règle est dans Réglages, dans le menu. Ce qui vaut pour ton compte te suit sur tous tes appareils.',
    account: 'Ta photo et le menu de ton compte.',
    faq: 'Les questions qu’on se pose le plus souvent.',
  },
  hints: {
    start: 'L’accueil, le menu, la cloche',
    watch: 'Fiches, lecteur, sous-titres',
    request: 'Découvrir, demander, suivre',
    mine: 'Mes médias, J’aime, À voir',
    settings: 'Thème, lecture, notifications',
    account: 'Photo, menu, signalements',
    faq: 'Les réponses rapides',
  },
  goTo: 'Y aller',
  next: 'Ensuite : {tab}',
  zoom: 'Agrandir la capture « {title} »',
  zoomClose: 'Fermer la capture',
  legend: 'Ce que montre la capture',
  example: 'Les captures montrent des titres d’exemple.',
  banner: {
    text: 'Nouveau dans {brand}, ou envie d’en savoir plus ? Le guide te montre tout, en images.',
    open: 'Ouvrir le guide',
    close: 'Ne plus afficher',
  },
  settingsCard: {
    title: 'Le guide de {brand}',
    hint: 'Tout ce que tu peux faire, en images',
  },
  keys: {
    label: 'Touches du clavier dans le lecteur',
    names: { space: 'Espace', shiftN: 'Maj + N', shiftP: 'Maj + P' },
    play: 'Lecture ou pause',
    jump: 'Reculer ou avancer',
    volume: 'Monter ou baisser le son (la molette aussi)',
    fullscreen: 'Plein écran',
    mute: 'Couper le son',
    percent: 'Aller au début, à 10 %… à 90 %',
    episodes: 'Épisode suivant ou précédent',
    subtitles: 'Sous-titres plus tôt ou plus tard',
  },
  statuses: {
    label: 'Les états d’une demande',
    pending: { label: 'En attente', text: 'elle attend l’accord d’un administrateur.' },
    held: { label: 'En attente (quota)', text: 'ton quota est plein : elle repart toute seule dès que de la place se libère.' },
    heldSpace: { label: 'En attente (place)', text: 'le serveur manque de place pour le moment : elle repart toute seule dès qu’il y en a.' },
    approved: { label: 'Approuvée', text: 'acceptée : la récupération est lancée.' },
    scheduled: { label: 'Planifié pour le…', text: 'pas encore sorti : récupéré à sa sortie, sans compter dans ton quota d’ici là.' },
    downloading: { label: 'Téléchargement', text: 'en cours, avec le temps restant quand il est connu.' },
    missing: { label: 'Introuvable pour l’instant', text: 'pas encore trouvé : on réessaie régulièrement.' },
    blocked: { label: 'Bloqué', text: 'la récupération n’a pas pu être lancée ; signale-le si ça dure.' },
    denied: { label: 'Refusée', text: 'la demande n’a pas été acceptée.' },
    available: { label: 'Disponible', text: 'c’est prêt : à regarder.' },
  },
  s: {
    // Bienvenue
    tour: {
      title: 'Par où commencer ?',
      text: 'Choisis une partie. Chaque section montre l’écran dont elle parle, et « Y aller » t’y emmène.',
    },
    home: {
      title: 'L’accueil et le menu',
      text: 'L’accueil reprend là où tu t’étais arrêté et montre les derniers ajouts. Clique sur une affiche pour ouvrir sa fiche.',
      m1: 'Le menu : Accueil, Recherche, Découvrir, tes bibliothèques (Films, Séries…), puis tes pages et Réglages.',
      m2: '« Reprendre » et « À suivre » : là où tu en étais.',
      m3: 'Ton stockage : la place que prennent tes médias.',
      m4: 'Ton compte : clique sur ton nom pour ouvrir son menu.',
      m5: 'La cloche : tes notifications.',
      p1: 'Ton compte : touche ta photo pour ouvrir son menu.',
      p2: 'La cloche : tes notifications.',
      p3: 'Les onglets : Accueil, Recherche, Mes médias, Découvrir.',
      p4: '≡ : le menu sur le côté, avec tes bibliothèques, tes pages, Réglages et ton compte.',
    },
    bell: {
      title: 'La cloche',
      text: 'Elle te prévient de tout : un titre demandé est prêt, une réponse à une demande ou à un signalement, la recommandation d’un ami. Clique sur une notification pour ouvrir ce dont elle parle.',
    },
    everywhere: {
      title: 'Sur tous tes écrans',
      text: 'Le site, l’appli PC (Windows, Mac, Linux) et l’appli Android ont les mêmes écrans et suivent ton compte. Installe-les depuis Réglages › Appli PC et téléphone ; pour une TV, vois Réglages › Connecter une TV.',
    },
    // Regarder
    library: {
      title: 'Parcourir une bibliothèque',
      text: 'Films, Séries, Documentaires… Chaque bibliothèque se filtre (Non vus, Vus, J’aime, un genre) et retient son tri pour toi.',
      m1: 'Trier : par titre, date d’ajout, année ou note.',
      m2: 'Filtres : genre, année, note, langue…',
      m3: 'Sélectionner : coche plusieurs titres pour les lire ou les marquer vus d’un coup.',
    },
    search: {
      title: 'Chercher',
      text: 'Recherche trouve un film, une série, un acteur ou une réalisatrice.',
      m1: '« Sur {brand} » : ce qui est déjà là. « Tout le catalogue » : tous les films et séries, même ceux à demander.',
      m2: 'Tape un titre ou un nom.',
      m3: 'Filtres : genres, années, note, langue, pays, plateformes.',
      m4: 'Garder : tes filtres restent choisis la prochaine fois, sur tous tes appareils.',
    },
    title: {
      title: 'La fiche d’un titre',
      text: 'Tout part de la fiche : le résumé, la distribution, les avis, et une rangée de boutons.',
      m1: 'Lire, ou Reprendre là où tu t’es arrêté.',
      m2: 'Depuis le début, et Marquer vu.',
      m3: 'J’aime : le titre rejoint tes « J’aime ».',
      m4: 'Ajouter à mes médias : le titre est à toi et compte dans ton quota.',
      m5: 'Ensemble : regarder en même temps qu’un ami. Recommander : le lui conseiller.',
      m6: 'Télécharger : garder le fichier (si ton compte le permet).',
      m7: 'Plus : informations du fichier, rechercher des sous-titres, signaler un problème…',
    },
    series: {
      title: 'Les séries',
      text: 'Choisis la saison, puis l’épisode. À la fin, le suivant démarre tout seul, et « Passer l’intro » apparaît quand il y en a une.',
      m1: 'Les saisons.',
      m2: 'Lire cet épisode.',
      m3: 'Son résumé et ses détails.',
    },
    offline: {
      title: 'Sans réseau, sur Android',
      text: 'Dans l’appli Android, « Télécharger » garde un film ou un épisode sur ton téléphone, avec ses sous-titres : tu le regardes ensuite sans réseau, et là où tu t’es arrêté revient sur ton compte au retour du réseau. Chacun reste 30 jours ; tu les retrouves dans Téléchargements.',
      tip: 'Pour une série : « Télécharger la saison » dans le menu de la saison, ou « Les 3 prochains épisodes » : ils arrivent seuls en Wi-Fi, et ceux que tu as finis s’effacent.',
    },
    player: {
      title: 'Le lecteur',
      text: 'Bouge la souris, ou touche l’écran, pour faire apparaître les commandes. Survole la barre : l’image de ce moment s’affiche.',
      m1: 'Reculer de 10 s, avancer de 30 s (réglable dans Réglages › Lecture).',
      m2: 'Sous-titres.',
      m3: 'Audio : la langue et la piste son.',
      m4: 'Réglages : qualité, vitesse, format de l’image.',
      m5: 'Plein écran.',
    },
    playerSubtitles: {
      title: 'Les sous-titres pendant la vidéo',
      text: 'Le bouton Sous-titres du lecteur règle tout sans quitter la vidéo.',
      m1: 'Choisis la piste.',
      m2: 'Il en manque ? Recherches-en et ajoute-les, ou fais-les traduire en français (auto) si ton serveur le propose.',
      m3: 'Apparence : taille, couleur, fond.',
      m4: 'Décalage : s’ils arrivent trop tôt ou trop tard.',
    },
    keys: {
      title: 'Au clavier',
      text: 'Sur un ordinateur, le lecteur se pilote aussi au clavier.',
    },
    // Demander
    discover: {
      title: 'Découvrir',
      text: 'Des rangées de films et de séries : tendances, nouveautés par plateforme, les plus demandés ici, et « Pour toi » d’après ce que tu aimes. Sous chaque affiche, son état ; « Demandé » dit où en est ta demande.',
      m1: 'Disponible : déjà là, à regarder.',
      m2: 'À demander : pas encore là.',
    },
    request: {
      title: 'Demander',
      text: 'Sur la fiche d’un titre qui n’est pas encore là, clique sur Demander. Pour une série, choisis ce que tu veux.',
      m1: 'Date souhaitée : laisse aujourd’hui pour maintenant.',
      m2: 'Toute la série…',
      m3: '… une saison…',
      m4: '… ou quelques épisodes.',
    },
    requests: {
      title: 'Suivre tes demandes',
      text: 'Dans Mes médias, « Pas encore arrivées » montre où en est chacune. Tout se met à jour seul, avec un peu de retard : un titre peut déjà se regarder avant d’arriver dans ta bibliothèque.',
    },
    quota: {
      title: 'Ton quota',
      text: 'Chaque membre a une place de stockage. La barre montre ce que prennent tes médias ; clique dessus pour les voir.',
      tip: 'Quota plein : tes nouvelles demandes attendent, et repartent seules dès que de la place se libère. Un titre pas encore sorti ne compte qu’à son arrivée.',
    },
    version: {
      title: 'Ta version, et la saison suivante',
      text: 'Dans Réglages › Visionnage : VO, VF ou VOSTFR pour tes demandes, les sous-titres à ajouter, et la saison suivante demandée pour toi quand tu approches de la fin.',
    },
    // Mes médias
    myMedia: {
      title: 'Mes médias',
      text: 'Ta bibliothèque d’abord : tes demandes arrivées et les titres que tu as ajoutés, avec leur taille ; puis tes demandes pas encore arrivées. Chaque partie se replie. Un média non conservé te quitte au bout d’un temps ; le fichier reste pour les autres.',
      m1: 'L’onglet J’aime.',
      m2: 'Réglages : combien de temps garder tes médias, et la saison suivante demandée pour toi.',
      m3: 'Au bout de chaque ligne : ↻ pour la conserver plus longtemps, la corbeille pour la supprimer et libérer ton quota.',
    },
    liked: {
      title: 'J’aime',
      text: 'Le cœur d’une fiche ou d’une affiche range le titre ici, même s’il n’est pas encore sur {brand}. Tes « J’aime » inspirent « Pour toi » dans Découvrir.',
    },
    watchlist: {
      title: 'À voir',
      text: 'Pas encore décidé ? « À voir » met un titre de côté sans le demander. Les épisodes à venir de tes séries arrivent dans le Calendrier.',
    },
    calendar: {
      title: 'Calendrier',
      text: 'Les films qui sortent, et les épisodes des séries que tu as demandées ou mises de côté. Un liseré bleu : quelqu’un l’a déjà demandé.',
    },
    activity: {
      title: 'Mon activité',
      text: 'Ce que tu as regardé et combien de temps, tes films les plus vus, et ton historique, à fouiller ou à effacer ligne par ligne.',
    },
    // Réglages
    overview: {
      title: 'Vue d’ensemble',
      text: 'Chaque ligne mène à sa page.',
      m1: 'Ton nom et ta photo.',
      m2: 'Apparence : thème, langue, accueil, taille.',
      m3: 'Lecture : son, sous-titres, qualité, versions.',
      m4: 'Compte : notifications, TV, amis.',
      m5: 'Applis : installer {brand} et ses mises à jour.',
    },
    theme: {
      title: 'Thème',
      text: 'Tes couleurs : un thème prêt, ou ta couleur sur fond sombre ou clair, avec les coins et la police qui vont avec.',
    },
    language: {
      title: 'Langue',
      text: 'Français, anglais, ou celle de l’appareil. Ton choix suit ton compte.',
    },
    homeLayout: {
      title: 'Accueil',
      text: 'Choisis les rangées de ton accueil et leur ordre. Ton choix suit ton compte.',
    },
    display: {
      title: 'Taille de l’interface',
      text: 'Agrandis ou réduis tout {brand} : texte, boutons, images. Un réglage par genre d’appareil (téléphone, ordinateur, TV).',
    },
    playback: {
      title: 'Lecture',
      text: 'Ta langue audio, l’épisode suivant automatique, « Tu regardes toujours ? » et la durée des sauts.',
    },
    subtitles: {
      title: 'Sous-titres',
      text: 'Quand les sous-titres s’affichent, et leur style (taille, couleur, fond, police, place) avec un aperçu. « Mon style partout » l’impose aussi aux sous-titres qui ont le leur, souvent ceux des animés.',
    },
    devicePlayback: {
      title: 'Lecture sur cet appareil',
      text: 'La qualité maximale à la maison et en dehors, et la résolution, pour cet appareil seulement. Une vidéo qui saccade ? Baisse la qualité ici.',
    },
    viewing: {
      title: 'Visionnage',
      text: 'La version de tes demandes (VO, VF, VOSTFR), les langues de sous-titres à ajouter, la saison suivante demandée pour toi, et ce que tu as retiré de « Reprendre ».',
    },
    notifications: {
      title: 'Notifications',
      text: 'La cloche te dit toujours tout. Ici, tu choisis ce qui t’arrive aussi par e-mail ou par ntfy.',
    },
    quickConnect: {
      title: 'Connecter une TV',
      text: 'Sur la TV, ouvre l’appli Jellyfin et choisis « Connexion rapide » : un code à 6 chiffres s’affiche. Tape-le ici, puis « Autoriser » : la TV se connecte à ton compte.',
    },
    friends: {
      title: 'Amis',
      text: 'Donne ton code ou ton lien : vous devenez amis. Choisis ce qu’ils voient de toi (ce que tu aimes, ce que tu regardes) ; personne ne voit rien par défaut.',
    },
    news: {
      title: 'Nouveautés',
      text: 'Ce qui change à chaque version, en quelques mots. Un point s’allume sur Réglages quand il y a du neuf.',
    },
    // Mon compte
    photo: {
      title: 'Ta photo',
      text: 'Clique sur ta photo dans Réglages, ou sur « Changer ma photo » dans le menu de ton compte. Sans photo, l’initiale de ton nom s’affiche. Sur l’appli Android, change-la depuis le site.',
    },
    menu: {
      title: 'Le menu de ton compte',
      text: 'Clique sur ton nom en bas à gauche (sur téléphone : ta photo, en haut à droite).',
      m1: 'Changer ma photo.',
      m2: 'Ce guide.',
      m3: 'Signaler un problème.',
      m4: 'Se déconnecter de {brand}.',
    },
    report: {
      title: 'Signaler un problème',
      text: 'Un souci de lecture, de sous-titres, de langue ou de compte ? Choisis le type et décris-le : la réponse arrive dans ta cloche. Sur une fiche, « Plus › Signaler un problème » le rattache au titre.',
    },
    devices: {
      title: 'Tes appareils',
      text: 'Ton compte s’ouvre sur un nombre limité d’appareils à la fois. Quand c’est le maximum, la page de connexion liste tes appareils : « Fermer » sur celui que tu n’utilises plus, et {brand} s’ouvre.',
    },
    email: {
      title: 'Ton e-mail',
      text: 'Sans e-mail sur ton compte, un bandeau te propose d’en ajouter un : c’est là qu’arrivent tes notifications.',
    },
    kids: {
      title: 'Tes enfants',
      text: 'Le menu de ton compte propose « Profil de … » : {brand} passe sur son profil, et ton code parent à 4 chiffres protège le retour. « Mes enfants » montre ses envies (à demander pour lui), ses demandes et son stockage.',
    },
    // Questions
    qReady: {
      title: 'Comment je sais que ma demande est prête ?',
      text: 'Elle passe de « Pas encore arrivées » à ta bibliothèque, dans Mes médias, et la cloche te prévient (par e-mail aussi, si tu l’as choisi).',
    },
    qSeason: {
      title: 'Puis-je demander une seule saison, ou un épisode ?',
      text: 'Oui : Demander, puis choisis la saison, ou ouvre ses épisodes.',
    },
    qWaiting: {
      title: 'Ma demande n’avance pas, c’est normal ?',
      text: 'Un titre pas encore sorti est « Planifié » et arrivera seul. « Introuvable pour l’instant » : on réessaie régulièrement. « En attente (quota) » : libère de la place dans Mes médias.',
    },
    qStutter: {
      title: 'La vidéo saccade ou s’arrête ?',
      text: 'Baisse la qualité dans le lecteur (Réglages › Qualité), ou dans Réglages › Lecture sur cet appareil. Si ça continue, signale-le.',
    },
    qSubtitles: {
      title: 'Les sous-titres sont décalés, ou il en manque ?',
      text: 'Dans le lecteur, Sous-titres › Décalage les avance ou les retarde (touches G et H) ; « Rechercher des sous-titres » en ajoute.',
    },
    qTv: {
      title: 'Je peux regarder sur ma TV ?',
      text: 'Oui, avec l’appli Jellyfin de ta TV : connecte-la avec Réglages › Connecter une TV.',
    },
    qDevices: {
      title: 'La connexion dit que mon compte est ouvert sur trop d’appareils ?',
      text: 'La page de connexion liste tes appareils connectés : « Fermer » sur celui que tu n’utilises plus (un onglet oublié, un vieux téléphone), et {brand} s’ouvre. Il faudra s’y reconnecter.',
    },
    qExpire: {
      title: 'Pourquoi un de mes médias expire ?',
      text: 'Un média non conservé te quitte après le temps choisi dans Mes médias › Réglages (« Garder mes films », « Garder mes séries »). « Conserver (renouveler) » le garde ; le fichier, lui, reste pour les autres.',
    },
    qJellyfin: {
      title: 'Je peux encore utiliser Jellyfin ?',
      text: 'Oui : les applis Jellyfin marchent toujours avec ton serveur.',
    },
    qProblem: {
      title: 'Une fiche a une erreur, ou j’ai un autre souci ?',
      text: 'Signale-le : « Plus › Signaler un problème » sur la fiche, ou dans le menu de ton compte. La réponse arrive dans ta cloche.',
    },
  },
};
