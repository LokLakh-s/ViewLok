// The members' guide (21/10/2026, lib/guide.ts).

import type { Shape } from '..';
import type fr from '../fr/guide';

const guide: Shape<typeof fr> = {
  title: 'Guide',
  off: 'The guide is not offered on this server.',
  intro: 'All of {brand} in pictures, one part per tab.',
  tabsLabel: 'Parts of the guide',
  tabs: {
    start: 'Welcome',
    watch: 'Watching',
    request: 'Requesting',
    mine: 'My media',
    settings: 'Settings',
    account: 'My account',
    faq: 'Questions',
  },
  intros: {
    start: '{brand} brings together your server’s films and series, and whatever is missing is requested in one go.',
    watch: 'Find a title, start it, and set the player the way you like.',
    request: 'A film or a series is missing? Request it: it is fetched for you, and you are told when it is ready.',
    mine: 'What is yours, what you like, what you keep for later.',
    settings: 'Everything that can be set is in Settings, in the menu. What belongs to your account follows you on all your devices.',
    account: 'Your photo and your account’s menu.',
    faq: 'The questions people ask most.',
  },
  hints: {
    start: 'Home, the menu, the bell',
    watch: 'Title pages, player, subtitles',
    request: 'Discover, request, follow',
    mine: 'My media, Liked, To watch',
    settings: 'Theme, playback, notifications',
    account: 'Photo, menu, reports',
    faq: 'Quick answers',
  },
  goTo: 'Go there',
  next: 'Next: {tab}',
  zoom: 'Enlarge the screenshot “{title}”',
  zoomClose: 'Close the screenshot',
  legend: 'What the screenshot shows',
  example: 'The screenshots show sample titles.',
  banner: {
    text: 'New to {brand}, or curious? The guide shows you everything, in pictures.',
    open: 'Open the guide',
    close: 'Don’t show again',
  },
  settingsCard: {
    title: 'The {brand} guide',
    hint: 'Everything you can do, in pictures',
  },
  keys: {
    label: 'Keyboard keys in the player',
    names: { space: 'Space', shiftN: 'Shift + N', shiftP: 'Shift + P' },
    play: 'Play or pause',
    jump: 'Back or forward',
    volume: 'Volume up or down (the wheel too)',
    fullscreen: 'Full screen',
    mute: 'Mute',
    percent: 'Go to the start, to 10 %… to 90 %',
    episodes: 'Next or previous episode',
    subtitles: 'Subtitles earlier or later',
  },
  statuses: {
    label: 'A request’s states',
    pending: { label: 'Pending', text: 'it waits for an administrator’s approval.' },
    held: { label: 'Pending (quota)', text: 'your quota is full: it starts again by itself as soon as space frees up.' },
    heldSpace: { label: 'Pending (room)', text: 'the server is short of room right now: it starts again by itself as soon as there is some.' },
    approved: { label: 'Approved', text: 'accepted: fetching has started.' },
    scheduled: { label: 'Scheduled for…', text: 'not out yet: fetched when it comes out, without counting against your quota until then.' },
    downloading: { label: 'Downloading', text: 'under way, with the time left when it is known.' },
    missing: { label: 'Not found yet', text: 'not found yet: it is tried again regularly.' },
    blocked: { label: 'Blocked', text: 'fetching could not start; report it if it lasts.' },
    denied: { label: 'Denied', text: 'the request was not accepted.' },
    available: { label: 'Available', text: 'it is ready: watch it.' },
  },
  s: {
    tour: {
      title: 'Where to start?',
      text: 'Pick a part. Each section shows the screen it talks about, and “Go there” takes you to it.',
    },
    home: {
      title: 'Home and the menu',
      text: 'Home picks up where you left off and shows what was added last. Click a poster to open its page.',
      m1: 'The menu: Home, Search, Discover, your libraries (Films, Series…), then your pages and Settings.',
      m2: '“Continue watching” and “Next up”: where you were.',
      m3: 'Your storage: the space your media take.',
      m4: 'Your account: click your name to open its menu.',
      m5: 'The bell: your notifications.',
      p1: 'Your account: tap your photo to open its menu.',
      p2: 'The bell: your notifications.',
      p3: 'The tabs: Home, Search, My media, Discover.',
      p4: '≡: the side menu, with your libraries, your pages, Settings and your account.',
    },
    bell: {
      title: 'The bell',
      text: 'It tells you everything: a requested title is ready, an answer to a request or a report, a friend’s recommendation. Click a notification to open what it is about.',
    },
    everywhere: {
      title: 'On all your screens',
      text: 'The website, the PC app (Windows, Mac, Linux) and the Android app have the same screens and follow your account. Install them from Settings › PC app and phone; for a TV, see Settings › Connect a TV.',
    },
    library: {
      title: 'Browsing a library',
      text: 'Films, Series, Documentaries… Each library can be filtered (Unwatched, Watched, Liked, a genre) and keeps its order for you.',
      m1: 'Sort: by title, date added, year or rating.',
      m2: 'Filters: genre, year, rating, language…',
      m3: 'Select: tick several titles to play them or mark them watched at once.',
    },
    search: {
      title: 'Searching',
      text: 'Search finds a film, a series, an actor or a director.',
      m1: '“On {brand}”: what is already here. “Whole catalogue”: every film and series, even those to request.',
      m2: 'Type a title or a name.',
      m3: 'Filters: genres, years, rating, language, country, platforms.',
      m4: 'Keep: your filters stay chosen next time, on all your devices.',
    },
    title: {
      title: 'A title’s page',
      text: 'Everything starts from the page: the summary, the cast, the reviews, and a row of buttons.',
      m1: 'Play, or Resume where you stopped.',
      m2: 'From the start, and Mark watched.',
      m3: 'Like: the title joins your “Liked”.',
      m4: 'Add to my media: the title is yours and counts against your quota.',
      m5: 'Together: watch at the same time as a friend. Recommend: suggest it to them.',
      m6: 'Download: keep the file (if your account allows it).',
      m7: 'More: the file’s information, search for subtitles, report a problem…',
    },
    series: {
      title: 'Series',
      text: 'Pick the season, then the episode. At the end, the next one starts by itself, and “Skip intro” shows when there is one.',
      m1: 'The seasons.',
      m2: 'Play this episode.',
      m3: 'Its summary and details.',
    },
    offline: {
      title: 'Without the network, on Android',
      text: 'In the Android app, “Download” keeps a film or an episode on your phone, with its subtitles: you then watch it without the network, and where you stopped goes back to your account once the network is back. Each one stays 30 days; find them in Downloads.',
      tip: 'For a series: “Download the season” in the season’s menu, or “The next 3 episodes”: they arrive by themselves on Wi-Fi, and those you finished are erased.',
    },
    player: {
      title: 'The player',
      text: 'Move the mouse, or touch the screen, to show the controls. Hover the bar: the picture of that moment shows.',
      m1: 'Back 10 s, forward 30 s (set in Settings › Playback).',
      m2: 'Subtitles.',
      m3: 'Audio: the language and the sound track.',
      m4: 'Settings: quality, speed, picture format.',
      m5: 'Full screen.',
    },
    playerSubtitles: {
      title: 'Subtitles during the video',
      text: 'The player’s Subtitles button sets everything without leaving the video.',
      m1: 'Pick the track.',
      m2: 'Some missing? Search for them and add them, or have them translated into French (auto) if your server offers it.',
      m3: 'Appearance: size, colour, background.',
      m4: 'Offset: if they come too early or too late.',
    },
    keys: {
      title: 'With the keyboard',
      text: 'On a computer, the player also works with the keyboard.',
    },
    discover: {
      title: 'Discover',
      text: 'Rows of films and series: trending, new on each platform, the most requested here, and “For you” from what you like. Under each poster, its state; “Requested” tells how far your request is.',
      m1: 'Available: already here, to watch.',
      m2: 'Requestable: not here yet.',
    },
    request: {
      title: 'Requesting',
      text: 'On the page of a title that is not here yet, click Request. For a series, choose what you want.',
      m1: 'Desired date: leave today for now.',
      m2: 'The whole series…',
      m3: '… a season…',
      m4: '… or a few episodes.',
    },
    requests: {
      title: 'Following your requests',
      text: 'In My media, “Not here yet” shows how far each one is. It updates by itself, a little late: a title can already be watched before it reaches your library.',
    },
    quota: {
      title: 'Your quota',
      text: 'Each member has some storage space. The bar shows what your media take; click it to see them.',
      tip: 'Quota full: your new requests wait, and start again by themselves as soon as space frees up. A title not out yet only counts once it arrives.',
    },
    version: {
      title: 'Your version, and the next season',
      text: 'In Settings › Viewing: original, dubbed or subtitled for your requests, the subtitles to add, and the next season requested for you as you near the end.',
    },
    myMedia: {
      title: 'My media',
      text: 'Your library first: your requests that arrived and the titles you added, with their size; then your requests not here yet. Each part folds. A media you do not keep leaves you after a while; the file stays for the others.',
      m1: 'The Liked tab.',
      m2: 'Settings: how long to keep your media, and the next season requested for you.',
      m3: 'At the end of each row: ↻ to keep it longer, the bin to delete it and free your quota.',
    },
    liked: {
      title: 'Liked',
      text: 'The heart on a page or a poster puts the title here, even if it is not on {brand} yet. What you like inspires “For you” in Discover.',
    },
    watchlist: {
      title: 'To watch',
      text: 'Not decided yet? “To watch” sets a title aside without requesting it. Your series’ coming episodes show in the Calendar.',
    },
    calendar: {
      title: 'Calendar',
      text: 'The films coming out, and the episodes of the series you requested or set aside. A blue edge: someone already requested it.',
    },
    activity: {
      title: 'My activity',
      text: 'What you watched and for how long, your most watched films, and your history, to search or to clear line by line.',
    },
    overview: {
      title: 'At a glance',
      text: 'Each line leads to its page.',
      m1: 'Your name and photo.',
      m2: 'Appearance: theme, language, home, size.',
      m3: 'Watching: sound, subtitles, quality, versions.',
      m4: 'Account: notifications, TV, friends.',
      m5: 'Apps: install {brand} and its updates.',
    },
    theme: {
      title: 'Theme',
      text: 'Your colours: a ready-made theme, or your colour on a dark or light background, with the corners and the font that go with it.',
    },
    language: {
      title: 'Language',
      text: 'French, English, or the device’s. Your choice follows your account.',
    },
    homeLayout: {
      title: 'Home',
      text: 'Choose your home’s rows and their order. Your choice follows your account.',
    },
    display: {
      title: 'Interface size',
      text: 'Make all of {brand} bigger or smaller: text, buttons, pictures. One setting per kind of device (phone, computer, TV).',
    },
    playback: {
      title: 'Playback',
      text: 'Your audio language, the next episode playing by itself, “Still watching?” and how long a jump is.',
    },
    subtitles: {
      title: 'Subtitles',
      text: 'When subtitles show, and their style (size, colour, background, font, place) with a preview. “My style everywhere” also applies it to subtitles that have their own, often anime’s.',
    },
    devicePlayback: {
      title: 'Playback on this device',
      text: 'The highest quality at home and away, and the resolution, for this device only. A video that stutters? Lower the quality here.',
    },
    viewing: {
      title: 'Viewing',
      text: 'Your requests’ version (original, dubbed, subtitled), the subtitle languages to add, the next season requested for you, and what you removed from “Continue watching”.',
    },
    notifications: {
      title: 'Notifications',
      text: 'The bell always tells you everything. Here, you choose what also reaches you by e-mail or by ntfy.',
    },
    quickConnect: {
      title: 'Connect a TV',
      text: 'On the TV, open the Jellyfin app and choose “Quick Connect”: a 6-digit code shows. Type it here, then “Authorize”: the TV is signed in to your account.',
    },
    friends: {
      title: 'Friends',
      text: 'Give your code or your link: you become friends. Choose what they see of you (what you like, what you watch); nobody sees anything by default.',
    },
    news: {
      title: 'What’s new',
      text: 'What changes in each version, in a few words. A dot lights up on Settings when there is something new.',
    },
    photo: {
      title: 'Your photo',
      text: 'Click your photo in Settings, or “Change my photo” in your account’s menu. Without one, the first letter of your name shows. In the Android app, change it from the website.',
    },
    menu: {
      title: 'Your account’s menu',
      text: 'Click your name at the bottom left (on a phone: your photo, top right).',
      m1: 'Change my photo.',
      m2: 'This guide.',
      m3: 'Report a problem.',
      m4: 'Sign out of {brand}.',
    },
    report: {
      title: 'Reporting a problem',
      text: 'Trouble with playback, subtitles, language or your account? Pick the kind and describe it: the answer comes to your bell. On a title’s page, “More › Report a problem” ties it to the title.',
    },
    devices: {
      title: 'Your devices',
      text: 'Your account opens on a limited number of devices at once. When it is at the most, the sign-in page lists your devices: “Close” the one you no longer use, and {brand} opens.',
    },
    email: {
      title: 'Your e-mail',
      text: 'Without an e-mail on your account, a banner offers to add one: that is where your notifications go.',
    },
    kids: {
      title: 'Your children',
      text: 'Your account’s menu offers “Profile of …”: {brand} switches to their profile, and your 4-digit parent code guards the way back. “My children” shows their wishes (to request for them), their requests and their storage.',
    },
    qReady: {
      title: 'How do I know my request is ready?',
      text: 'It moves from “Not here yet” to your library, in My media, and the bell tells you (by e-mail too, if you chose it).',
    },
    qSeason: {
      title: 'Can I request just one season, or one episode?',
      text: 'Yes: Request, then pick the season, or open its episodes.',
    },
    qWaiting: {
      title: 'My request does not move, is that normal?',
      text: 'A title not out yet is “Scheduled” and will come by itself. “Not found yet”: it is tried again regularly. “Pending (quota)”: free some space in My media.',
    },
    qStutter: {
      title: 'The video stutters or stops?',
      text: 'Lower the quality in the player (Settings › Quality), or in Settings › Playback on this device. If it goes on, report it.',
    },
    qSubtitles: {
      title: 'The subtitles are out of sync, or missing?',
      text: 'In the player, Subtitles › Offset moves them earlier or later (keys G and H); “Search for subtitles” adds some.',
    },
    qTv: {
      title: 'Can I watch on my TV?',
      text: 'Yes, with your TV’s Jellyfin app: connect it with Settings › Connect a TV.',
    },
    qDevices: {
      title: 'Signing in says my account is open on too many devices?',
      text: 'The sign-in page lists your signed-in devices: “Close” the one you no longer use (a forgotten tab, an old phone), and {brand} opens. You will have to sign in there again.',
    },
    qExpire: {
      title: 'Why does one of my media expire?',
      text: 'A media you do not keep leaves you after the time chosen in My media › Settings (“Keep my films”, “Keep my series”). “Keep (renew)” keeps it; the file itself stays for the others.',
    },
    qJellyfin: {
      title: 'Can I still use Jellyfin?',
      text: 'Yes: the Jellyfin apps still work with your server.',
    },
    qProblem: {
      title: 'A page has a mistake, or I have another problem?',
      text: 'Report it: “More › Report a problem” on the page, or in your account’s menu. The answer comes to your bell.',
    },
  },
};

export default guide;
