// The app's entry. On the web, jellyfin-web's old addresses (the server's address/web/#/…, sent to / by nginx) become
// ViewLok's page of the same thing before expo-router reads the address (src/lib/jellyfinWebAddress.ts); then
// expo-router's own entry. `require`, not `import`: imports would run before this line.
if (typeof document !== 'undefined') require('./src/lib/jellyfinWebAddress').takeJellyfinWebAddress(require('./src/bricks/jellyfinWebPages').brickJellyfinWebPages);
require('expo-router/entry');
