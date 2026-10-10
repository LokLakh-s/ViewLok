// The pages of Jellyfin's web app the bricks' screens take over (lib/jellyfinWebAddress.ts): none, no brick installed.
// Apart from installed.ts, which loads the bricks and with them expo-router: it reads the page's address as it loads,
// so index.js changes the address first.

export const brickJellyfinWebPages: Readonly<Record<string, string>> = {};
